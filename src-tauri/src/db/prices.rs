//! 收盤價，以及隨收盤價更新的股票清單

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::error::Result;
use super::securities::{Market, SecurityType};
use super::text_enum::text_enum;
use super::{NOW, check, securities, settings};

text_enum!(PriceSource {
    Official = "official",
    Manual = "manual",
});

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LatestPrice {
    pub security_id: i64,
    pub date: String,
    pub close: String,
    pub source: PriceSource,
    pub previous_close: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualPriceInput {
    pub security_id: i64,
    pub date: String,
    pub close: String,
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketStatus {
    pub market: Market,
    pub data_date: Option<String>,
    pub error: Option<String>,
}

/// 一個市場某一天的全部股票
#[derive(Debug, PartialEq)]
pub struct Snapshot {
    pub date: String,
    pub quotes: Vec<Quote>,
}

#[derive(Debug, PartialEq)]
pub struct Quote {
    pub symbol: String,
    pub name: String,
    /// 沒有收盤價則為 `None`，仍會加入股票清單
    pub close: Option<String>,
}

/// `settings` 的鍵，值為 `MarketStatus` 陣列
const STATUS_KEY: &str = "market_status";

pub fn list_latest(conn: &Connection, security_ids: &[i64]) -> Result<Vec<LatestPrice>> {
    let mut statement = conn.prepare(
        "SELECT security_id, date, close, source, (
           SELECT close FROM daily_prices
           WHERE security_id = p.security_id AND date < p.date
           ORDER BY date DESC LIMIT 1
         ) AS previous_close
         FROM daily_prices p WHERE security_id = ?1 ORDER BY date DESC LIMIT 1",
    )?;
    let mut prices = vec![];
    for id in security_ids {
        let price = statement
            .query_row([id], |row| {
                Ok(LatestPrice {
                    security_id: row.get("security_id")?,
                    date: row.get("date")?,
                    close: row.get("close")?,
                    source: row.get("source")?,
                    previous_close: row.get("previous_close")?,
                })
            })
            .optional()?;
        prices.extend(price);
    }
    Ok(prices)
}

pub fn set_manual(conn: &Connection, input: &ManualPriceInput) -> Result<()> {
    check::date(&input.date, "date")?;
    check::positive(&input.close, "close")?;
    securities::get(conn, input.security_id)?;
    conn.execute(
        &format!(
            "INSERT INTO daily_prices (security_id, date, close, source, updated_at)
             VALUES (?1, ?2, ?3, 'manual', {NOW})
             ON CONFLICT (security_id, date) DO UPDATE
             SET close = excluded.close, source = excluded.source, updated_at = excluded.updated_at"
        ),
        params![input.security_id, input.date, input.close],
    )?;
    Ok(())
}

pub fn market_status(conn: &Connection) -> Result<Vec<MarketStatus>> {
    let saved = settings::get(conn, STATUS_KEY)?;
    Ok(saved.unwrap_or_else(|| {
        [Market::Twse, Market::Tpex]
            .map(|market| MarketStatus {
                market,
                data_date: None,
                error: None,
            })
            .into()
    }))
}

/// 寫入各市場的下載結果。單一市場失敗時保留舊價格與日期，只記錄原因
pub fn update_market(
    conn: &mut Connection,
    downloads: Vec<(Market, std::result::Result<Snapshot, String>)>,
) -> Result<Vec<MarketStatus>> {
    let mut statuses = market_status(conn)?;
    for (market, download) in downloads {
        let result = download.and_then(|snapshot| {
            save(conn, market, &snapshot).map_err(|e| format!("無法寫入收盤價：{e}"))?;
            Ok(snapshot.date)
        });
        for status in statuses.iter_mut().filter(|status| status.market == market) {
            match &result {
                Ok(date) => {
                    // 官方偶爾可能回傳較舊的資料
                    status.data_date = status.data_date.take().max(Some(date.clone()));
                    status.error = None;
                }
                Err(message) => status.error = Some(message.clone()),
            }
        }
    }
    settings::set(conn, STATUS_KEY, &statuses)?;
    Ok(statuses)
}

/// 全部寫入或全部不寫入
fn save(conn: &mut Connection, market: Market, snapshot: &Snapshot) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    {
        let known = known_securities(&tx)?;
        let mut insert = tx.prepare(&format!(
            "INSERT INTO securities (market, symbol, name, type, updated_at)
             VALUES (?1, ?2, ?3, ?4, {NOW})"
        ))?;
        // 類型可能由使用者修改過，不更新
        let mut update = tx.prepare(&format!(
            "UPDATE securities SET market = ?1, name = ?2, updated_at = {NOW}
             WHERE id = ?3 AND (market <> ?1 OR name <> ?2)"
        ))?;
        let mut has_newer = tx.prepare(
            "SELECT EXISTS (
               SELECT 1 FROM daily_prices
               WHERE security_id = ?1 AND date >= ?2 AND source = 'official'
             )",
        )?;
        let mut upsert = tx.prepare(&format!(
            "INSERT INTO daily_prices (security_id, date, close, source, updated_at)
             VALUES (?1, ?2, ?3, 'official', {NOW})
             ON CONFLICT (security_id, date) DO UPDATE
             SET close = excluded.close, updated_at = excluded.updated_at
             WHERE source = 'official' AND close <> excluded.close"
        ))?;

        for quote in &snapshot.quotes {
            let symbol = quote.symbol.to_ascii_uppercase();
            let same_market = known.get(&(market == Market::Twse, symbol.clone()));
            let id = match same_market {
                Some(id) => {
                    update.execute(params![market, quote.name, id])?;
                    *id
                }
                None => match known.get(&(market != Market::Twse, symbol)) {
                    Some(id) => {
                        // 上櫃轉上市時沿用同一筆。另一市場已有同日或更新的價格，代表這份是轉換前的資料
                        let is_outdated: bool =
                            has_newer.query_row(params![id, snapshot.date], |row| row.get(0))?;
                        if !is_outdated {
                            update.execute(params![market, quote.name, id])?;
                        }
                        *id
                    }
                    None => {
                        let kind = infer_kind(&quote.symbol);
                        insert.execute(params![market, quote.symbol, quote.name, kind])?;
                        tx.last_insert_rowid()
                    }
                },
            };
            if let Some(close) = &quote.close {
                upsert.execute(params![id, snapshot.date, close])?;
            }
        }
    }
    tx.commit()
}

/// 以（是否上市, 大寫代號）查詢 id
fn known_securities(conn: &Connection) -> rusqlite::Result<HashMap<(bool, String), i64>> {
    let mut statement = conn.prepare("SELECT market, symbol, id FROM securities")?;
    let rows = statement.query_map([], |row| {
        let market: Market = row.get(0)?;
        let symbol: String = row.get(1)?;
        Ok((
            (market == Market::Twse, symbol.to_ascii_uppercase()),
            row.get(2)?,
        ))
    })?;
    rows.collect()
}

/// 依證券編碼推測，規則見 docs/market-data.md
fn infer_kind(symbol: &str) -> SecurityType {
    if symbol.starts_with("00") && symbol.ends_with(['B', 'C', 'D']) {
        SecurityType::BondEtf
    } else if symbol.starts_with('0') {
        SecurityType::Etf
    } else {
        SecurityType::Stock
    }
}

#[cfg(test)]
mod tests {
    use super::super::error::ApiError;
    use super::super::securities::{Security, SecurityUpdate, search};
    use super::super::{open, test_dir::TestDir};
    use super::*;
    use serde_json::json;

    fn snapshot(date: &str, quotes: &[(&str, &str, Option<&str>)]) -> Snapshot {
        Snapshot {
            date: date.into(),
            quotes: quotes
                .iter()
                .map(|(symbol, name, close)| Quote {
                    symbol: (*symbol).into(),
                    name: (*name).into(),
                    close: close.map(Into::into),
                })
                .collect(),
        }
    }

    fn save_one(conn: &mut Connection, market: Market, date: &str, close: &str) {
        save(
            conn,
            market,
            &snapshot(date, &[("9999", "測試", Some(close))]),
        )
        .unwrap();
    }

    fn find(conn: &Connection, symbol: &str) -> Security {
        search(conn, symbol, None).unwrap().remove(0)
    }

    fn latest(conn: &Connection, id: i64) -> Option<(String, String)> {
        let mut prices = list_latest(conn, &[id]).unwrap();
        prices.pop().map(|price| (price.date, price.close))
    }

    fn count(conn: &Connection, table: &str) -> i64 {
        let sql = format!("SELECT count(*) FROM {table}");
        conn.query_row(&sql, [], |row| row.get(0)).unwrap()
    }

    fn manual(security_id: i64, date: &str, close: &str) -> ManualPriceInput {
        ManualPriceInput {
            security_id,
            date: date.into(),
            close: close.into(),
        }
    }

    #[test]
    fn 更新收盤價與股票清單() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        let first = snapshot(
            "2026-12-30",
            &[("9999", "測試", Some("50")), ("0099B", "測試債", None)],
        );
        save(&mut conn, Market::Twse, &first).unwrap();
        // 同一天重複更新，以最後一次為準
        save_one(&mut conn, Market::Twse, "2026-12-30", "50.5");
        assert_eq!(count(&conn, "daily_prices"), 1);
        save_one(&mut conn, Market::Twse, "2026-12-31", "52");

        let (stock, bond) = (find(&conn, "9999"), find(&conn, "0099B"));
        assert_eq!(stock.kind, SecurityType::Stock);
        assert_eq!(bond.kind, SecurityType::BondEtf);
        // 沒有收盤價的股票不會出現
        let prices = list_latest(&conn, &[bond.id, stock.id, 99]).unwrap();
        assert_eq!(
            serde_json::to_value(prices).unwrap(),
            json!([{
                "securityId": stock.id, "date": "2026-12-31", "close": "52",
                "source": "official", "previousClose": "50.5",
            }])
        );
    }

    #[test]
    fn 更新名稱但保留使用者改過的類型() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        save_one(&mut conn, Market::Twse, "2026-12-30", "50");
        let id = find(&conn, "9999").id;
        let change = SecurityUpdate {
            name: "自訂".into(),
            kind: SecurityType::Etf,
        };
        securities::update(&conn, id, &change).unwrap();
        save_one(&mut conn, Market::Twse, "2026-12-31", "50");
        let security = find(&conn, "9999");
        assert_eq!(
            (security.name.as_str(), security.kind),
            ("測試", SecurityType::Etf)
        );
    }

    #[test]
    fn 手動價格不被覆蓋() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        save_one(&mut conn, Market::Twse, "2026-12-30", "50");
        let id = find(&conn, "9999").id;
        set_manual(&conn, &manual(id, "2026-12-30", "49")).unwrap();
        set_manual(&conn, &manual(id, "2026-12-30", "48")).unwrap();
        save_one(&mut conn, Market::Twse, "2026-12-30", "50");
        let prices = list_latest(&conn, &[id]).unwrap();
        assert_eq!(prices[0].source, PriceSource::Manual);
        assert_eq!(latest(&conn, id).unwrap().1, "48");
        save_one(&mut conn, Market::Twse, "2026-12-31", "51");
        assert_eq!(latest(&conn, id).unwrap().1, "51");
    }

    #[test]
    fn 手動價格的格式檢查() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        save_one(&mut conn, Market::Twse, "2026-12-30", "50");
        let id = find(&conn, "9999").id;
        assert_eq!(
            set_manual(&conn, &manual(id, "2026-12-30", "0")),
            Err(ApiError::invalid("close", "必須大於 0"))
        );
        assert_eq!(
            set_manual(&conn, &manual(id, "2026-02-30", "1")),
            Err(ApiError::invalid("date", "日期不正確"))
        );
        assert_eq!(
            set_manual(&conn, &manual(99, "2026-12-30", "1")),
            Err(ApiError::not_found())
        );
    }

    #[test]
    fn 單一市場失敗時保留舊資料並更新另一個() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        let empty = market_status(&conn).unwrap();
        assert!(
            empty
                .iter()
                .all(|s| s.data_date.is_none() && s.error.is_none())
        );

        let day = |symbol, date| Ok(snapshot(date, &[(symbol, "測試", Some("50"))]));
        let both = vec![
            (Market::Twse, day("9998", "2026-12-30")),
            (Market::Tpex, day("9999", "2026-12-30")),
        ];
        update_market(&mut conn, both).unwrap();
        let partial = vec![
            (Market::Twse, Err("無法連線".into())),
            (Market::Tpex, day("9999", "2026-12-31")),
        ];
        let statuses = update_market(&mut conn, partial).unwrap();
        assert_eq!(
            serde_json::to_value(&statuses).unwrap(),
            json!([
                { "market": "TWSE", "dataDate": "2026-12-30", "error": "無法連線" },
                { "market": "TPEX", "dataDate": "2026-12-31", "error": null },
            ])
        );
        assert_eq!(market_status(&conn).unwrap(), statuses);
        let price = latest(&conn, find(&conn, "9998").id);
        assert_eq!(price, Some(("2026-12-30".into(), "50".into())));

        // 恢復後清除錯誤；收到較舊的資料時日期不倒退
        let recovered = vec![
            (Market::Twse, day("9998", "2026-12-31")),
            (Market::Tpex, day("9999", "2026-12-30")),
        ];
        let statuses = update_market(&mut conn, recovered).unwrap();
        for status in statuses {
            assert_eq!(status.data_date.as_deref(), Some("2026-12-31"));
            assert_eq!(status.error, None);
        }
    }

    #[test]
    fn 寫入失敗時整個市場復原() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        conn.execute_batch(
            "CREATE TRIGGER fail BEFORE INSERT ON securities WHEN NEW.symbol = '9999'
             BEGIN SELECT RAISE(ABORT, '測試'); END",
        )
        .unwrap();
        let quotes = [("9998", "測試", Some("50")), ("9999", "測試", Some("50"))];
        let downloads = vec![
            (Market::Twse, Ok(snapshot("2026-12-31", &quotes))),
            (Market::Tpex, Ok(snapshot("2026-12-31", &quotes[..1]))),
        ];
        let statuses = update_market(&mut conn, downloads).unwrap();
        assert_eq!(statuses[0].data_date, None);
        assert!(statuses[0].error.as_ref().unwrap().contains("測試"));
        assert_eq!(statuses[1].error, None);
        assert_eq!(count(&conn, "daily_prices"), 1);
        assert_eq!(find(&conn, "9998").market, Market::Tpex);
    }

    #[test]
    fn 上櫃轉上市沿用同一筆() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        save_one(&mut conn, Market::Tpex, "2026-12-30", "50");
        let id = find(&conn, "9999").id;
        save_one(&mut conn, Market::Twse, "2026-12-31", "51");
        // 上櫃仍是轉換前一天的資料
        save_one(&mut conn, Market::Tpex, "2026-12-30", "50");
        assert_eq!(count(&conn, "securities"), 1);
        assert_eq!(find(&conn, "9999").market, Market::Twse);
        assert_eq!(latest(&conn, id), Some(("2026-12-31".into(), "51".into())));
    }

    #[test]
    fn 手動新增的股票不重複建立() {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        let input = securities::SecurityInput {
            market: Market::Twse,
            symbol: "0099b".into(),
            name: "手動".into(),
            kind: SecurityType::BondEtf,
        };
        let id = securities::create(&conn, &input).unwrap().id;
        let quotes = [("0099B", "測試債", Some("30"))];
        save(&mut conn, Market::Twse, &snapshot("2026-12-31", &quotes)).unwrap();
        assert_eq!(count(&conn, "securities"), 1);
        assert_eq!(latest(&conn, id), Some(("2026-12-31".into(), "30".into())));
    }

    #[test]
    fn 由代號推測類型() {
        use SecurityType::{BondEtf, Etf, Stock};
        for (symbol, kind) in [
            ("9999", Stock),
            ("9999B", Stock),
            ("0099", Etf),
            ("00999", Etf),
            ("00999A", Etf),
            ("00999L", Etf),
            ("00999B", BondEtf),
            ("00999C", BondEtf),
            ("00999D", BondEtf),
            ("020999", Etf),
            ("01999T", Etf),
        ] {
            assert_eq!(infer_kind(symbol), kind, "{symbol}");
        }
    }
}
