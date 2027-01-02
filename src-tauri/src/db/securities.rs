//! 股票與 ETF 基本資料

use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};

use super::error::{ApiError, Result};
use super::text_enum::text_enum;
use super::{NOW, check};

text_enum!(Market {
    Twse = "TWSE",
    Tpex = "TPEX",
});

text_enum!(SecurityType {
    Stock = "stock",
    Etf = "etf",
    BondEtf = "bond_etf",
});

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Security {
    pub id: i64,
    pub market: Market,
    pub symbol: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: SecurityType,
    pub currency: String,
    pub is_active: bool,
}

#[derive(Debug, Deserialize)]
pub struct SecurityInput {
    pub market: Market,
    pub symbol: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: SecurityType,
}

#[derive(Debug, Deserialize)]
pub struct SecurityUpdate {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: SecurityType,
}

const SELECT: &str = "SELECT id, market, symbol, name, type, currency, is_active FROM securities";
const SEARCH_LIMIT: u32 = 20;

fn from_row(row: &Row) -> rusqlite::Result<Security> {
    Ok(Security {
        id: row.get("id")?,
        market: row.get("market")?,
        symbol: row.get("symbol")?,
        name: row.get("name")?,
        kind: row.get("type")?,
        currency: row.get("currency")?,
        is_active: row.get("is_active")?,
    })
}

/// 有交易、筆記或觀察的股票
pub fn list_mine(conn: &Connection) -> Result<Vec<Security>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} WHERE id IN (
           SELECT security_id FROM transactions
           UNION SELECT security_id FROM notes
           UNION SELECT security_id FROM watch_entries
         ) ORDER BY id"
    ))?;
    let rows = statement.query_map([], from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn get(conn: &Connection, id: i64) -> Result<Security> {
    super::found(conn.query_row(&format!("{SELECT} WHERE id = ?1"), [id], from_row))
}

/// 代號開頭或名稱包含關鍵字，代號完全相同的排最前面
pub fn search(conn: &Connection, query: &str, limit: Option<u32>) -> Result<Vec<Security>> {
    let keyword = query.trim().to_ascii_uppercase();
    if keyword.is_empty() {
        return Ok(vec![]);
    }
    // 不用 LIKE，關鍵字中的 % 與 _ 才會視為一般文字
    let mut statement = conn.prepare(&format!(
        "{SELECT}
         WHERE substr(upper(symbol), 1, length(?1)) = ?1 OR instr(upper(name), ?1) > 0
         ORDER BY upper(symbol) = ?1 DESC, symbol, id
         LIMIT ?2"
    ))?;
    let rows = statement.query_map(params![keyword, limit.unwrap_or(SEARCH_LIMIT)], from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn create(conn: &Connection, input: &SecurityInput) -> Result<Security> {
    check::required(&input.name, "name")?;
    check::required(&input.symbol, "symbol")?;
    let symbol = input.symbol.trim();
    let exists: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM securities WHERE market = ?1 AND symbol = ?2)",
        params![input.market, symbol],
        |row| row.get(0),
    )?;
    if exists {
        return Err(ApiError::duplicate("symbol", "這檔股票已存在"));
    }
    conn.execute(
        &format!(
            "INSERT INTO securities (market, symbol, name, type, updated_at)
             VALUES (?1, ?2, ?3, ?4, {NOW})"
        ),
        params![input.market, symbol, input.name.trim(), input.kind],
    )?;
    get(conn, conn.last_insert_rowid())
}

pub fn update(conn: &Connection, id: i64, input: &SecurityUpdate) -> Result<Security> {
    check::required(&input.name, "name")?;
    let changed = conn.execute(
        &format!("UPDATE securities SET name = ?1, type = ?2, updated_at = {NOW} WHERE id = ?3"),
        params![input.name.trim(), input.kind, id],
    )?;
    if changed == 0 {
        return Err(ApiError::not_found());
    }
    get(conn, id)
}

#[cfg(test)]
mod tests {
    use super::super::{open, test_dir::TestDir};
    use super::*;
    use serde_json::json;

    fn add(conn: &Connection, symbol: &str, name: &str) -> Result<Security> {
        create(
            conn,
            &SecurityInput {
                market: Market::Twse,
                symbol: symbol.into(),
                name: name.into(),
                kind: SecurityType::Stock,
            },
        )
    }

    fn symbols(rows: Result<Vec<Security>>) -> Vec<String> {
        rows.unwrap().into_iter().map(|row| row.symbol).collect()
    }

    #[test]
    fn 新增與修改() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        let created = add(&conn, " 0001 ", " 測試一 ").unwrap();
        assert_eq!(
            serde_json::to_value(&created).unwrap(),
            json!({
                "id": created.id, "market": "TWSE", "symbol": "0001", "name": "測試一",
                "type": "stock", "currency": "TWD", "isActive": true,
            })
        );
        assert_eq!(
            add(&conn, "0001", "重複"),
            Err(ApiError::duplicate("symbol", "這檔股票已存在"))
        );
        assert_eq!(
            add(&conn, " ", "沒有代號"),
            Err(ApiError::invalid("symbol", "此欄位必填"))
        );

        let change = SecurityUpdate {
            name: " 改名 ".into(),
            kind: SecurityType::BondEtf,
        };
        let updated = update(&conn, created.id, &change).unwrap();
        assert_eq!(
            (updated.name.as_str(), updated.kind),
            ("改名", SecurityType::BondEtf)
        );
        assert_eq!(update(&conn, 99, &change), Err(ApiError::not_found()));
    }

    #[test]
    fn 以代號開頭或名稱搜尋() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        for (symbol, name) in [
            ("0012", "測試乙"),
            ("001", "測試甲"),
            ("000", "含 0012 的名稱"),
            ("00B", "百分 100%"),
            ("9001", "Test"),
        ] {
            add(&conn, symbol, name).unwrap();
        }
        assert_eq!(
            symbols(search(&conn, "00", None)),
            ["000", "001", "0012", "00B"]
        );
        assert_eq!(symbols(search(&conn, "0012", None)), ["0012", "000"]);
        assert_eq!(symbols(search(&conn, "測試", Some(1))), ["001"]);
        assert_eq!(symbols(search(&conn, "00b", None)), ["00B"]);
        assert_eq!(symbols(search(&conn, "tes", None)), ["9001"]);
        assert_eq!(symbols(search(&conn, "%", None)), ["00B"]);
        assert!(symbols(search(&conn, "_", None)).is_empty());
        assert!(symbols(search(&conn, " ", None)).is_empty());
    }

    #[test]
    fn 我的股票只列出有紀錄的() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        for symbol in ["0001", "0002", "0003", "0004"] {
            add(&conn, symbol, "測試").unwrap();
        }
        conn.execute_batch(
            "INSERT INTO transactions
               (account_id, security_id, type, event_date, shares_delta, created_at, updated_at)
               VALUES (1, 1, 'opening', '2026-01-02', 1000, '', '');
             INSERT INTO notes (security_id, body, note_date, created_at, updated_at)
               VALUES (2, '', '2026-01-02', '', ''), (NULL, '', '2026-01-02', '', '');
             INSERT INTO watch_entries (security_id, added_date, created_at, updated_at)
               VALUES (3, '2026-01-02', '', '');",
        )
        .unwrap();
        assert_eq!(symbols(list_mine(&conn)), ["0001", "0002", "0003"]);
    }
}
