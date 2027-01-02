//! 觀察紀錄。同一檔可多次觀察，但同時只能有一筆進行中

use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};

use super::error::{ApiError, Result};
use super::{NOW, check, securities};

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchEntry {
    pub id: i64,
    #[serde(flatten)]
    pub fields: WatchInput,
    /// 空值代表進行中
    pub ended_date: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchInput {
    pub security_id: i64,
    pub added_date: String,
    pub reason: String,
    /// 加入時股價
    pub price_at_add: Option<String>,
    pub target_price: Option<String>,
    pub next_review_date: Option<String>,
}

const SELECT: &str = "SELECT id, security_id, added_date, reason, price_at_add, target_price,
  next_review_date, ended_date FROM watch_entries";

fn from_row(row: &Row) -> rusqlite::Result<WatchEntry> {
    Ok(WatchEntry {
        id: row.get("id")?,
        fields: WatchInput {
            security_id: row.get("security_id")?,
            added_date: row.get("added_date")?,
            reason: row.get("reason")?,
            price_at_add: row.get("price_at_add")?,
            target_price: row.get("target_price")?,
            next_review_date: row.get("next_review_date")?,
        },
        ended_date: row.get("ended_date")?,
    })
}

/// 由新到舊
pub fn list(conn: &Connection, security_id: Option<i64>) -> Result<Vec<WatchEntry>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} WHERE ?1 IS NULL OR security_id = ?1 ORDER BY added_date DESC, id DESC"
    ))?;
    let rows = statement.query_map([security_id], from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn get(conn: &Connection, id: i64) -> Result<WatchEntry> {
    super::found(conn.query_row(&format!("{SELECT} WHERE id = ?1"), [id], from_row))
}

pub fn create(conn: &Connection, input: &WatchInput) -> Result<WatchEntry> {
    check_input(conn, input)?;
    check_active(conn, input.security_id, None)?;
    conn.execute(
        &format!(
            "INSERT INTO watch_entries
               (security_id, added_date, reason, price_at_add, target_price, next_review_date,
                created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, {NOW}, {NOW})"
        ),
        params![
            input.security_id,
            input.added_date,
            input.reason,
            input.price_at_add,
            input.target_price,
            input.next_review_date,
        ],
    )?;
    get(conn, conn.last_insert_rowid())
}

/// 已結束的也可以修改，不會重新開始
pub fn update(conn: &Connection, id: i64, input: &WatchInput) -> Result<WatchEntry> {
    let current = get(conn, id)?;
    check_input(conn, input)?;
    match &current.ended_date {
        None => check_active(conn, input.security_id, Some(id))?,
        Some(ended) => check_end_date(&input.added_date, ended)?,
    }
    conn.execute(
        &format!(
            "UPDATE watch_entries SET security_id = ?1, added_date = ?2, reason = ?3,
               price_at_add = ?4, target_price = ?5, next_review_date = ?6, updated_at = {NOW}
             WHERE id = ?7"
        ),
        params![
            input.security_id,
            input.added_date,
            input.reason,
            input.price_at_add,
            input.target_price,
            input.next_review_date,
            id,
        ],
    )?;
    get(conn, id)
}

pub fn end(conn: &Connection, id: i64, ended_date: &str) -> Result<WatchEntry> {
    let current = get(conn, id)?;
    check_end_date(&current.fields.added_date, ended_date)?;
    conn.execute(
        &format!("UPDATE watch_entries SET ended_date = ?1, updated_at = {NOW} WHERE id = ?2"),
        params![ended_date, id],
    )?;
    get(conn, id)
}

fn check_input(conn: &Connection, input: &WatchInput) -> Result<()> {
    check::date(&input.added_date, "addedDate")?;
    check::optional(check::positive, input.price_at_add.as_deref(), "priceAtAdd")?;
    check::optional(
        check::positive,
        input.target_price.as_deref(),
        "targetPrice",
    )?;
    check::optional(
        check::date,
        input.next_review_date.as_deref(),
        "nextReviewDate",
    )?;
    securities::get(conn, input.security_id)?;
    Ok(())
}

/// `id` 為正在修改的觀察
fn check_active(conn: &Connection, security_id: i64, id: Option<i64>) -> Result<()> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS (
           SELECT 1 FROM watch_entries
           WHERE security_id = ?1 AND ended_date IS NULL AND id IS NOT ?2
         )",
        params![security_id, id],
        |row| row.get(0),
    )?;
    if exists {
        return Err(ApiError::duplicate("securityId", "這檔股票已在觀察中"));
    }
    Ok(())
}

fn check_end_date(added_date: &str, ended_date: &str) -> Result<()> {
    check::date(ended_date, "endedDate")?;
    if ended_date < added_date {
        return Err(ApiError::invalid("endedDate", "不可早於加入日"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{open, test_dir::TestDir};
    use super::*;
    use serde_json::json;

    fn with_db(test: impl FnOnce(&Connection)) {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        conn.execute_batch(
            "INSERT INTO securities (id, market, symbol, name, type, updated_at) VALUES
               (1, 'TWSE', '0001', '測試一', 'stock', ''),
               (2, 'TWSE', '0002', '測試二', 'stock', '');",
        )
        .unwrap();
        test(&conn);
    }

    fn input(security_id: i64, added_date: &str) -> WatchInput {
        WatchInput {
            security_id,
            added_date: added_date.into(),
            reason: String::new(),
            price_at_add: None,
            target_price: None,
            next_review_date: None,
        }
    }

    fn active_duplicate<T>() -> Result<T> {
        Err(ApiError::duplicate("securityId", "這檔股票已在觀察中"))
    }

    #[test]
    fn 新增修改結束() {
        with_db(|conn| {
            let sent = json!({
                "securityId": 1, "addedDate": "2026-03-05", "reason": "等回檔",
                "priceAtAdd": "580.5", "targetPrice": "520", "nextReviewDate": "2026-04-01",
            });
            let created = create(conn, &serde_json::from_value(sent.clone()).unwrap()).unwrap();
            let mut expected = sent;
            expected["id"] = json!(created.id);
            expected["endedDate"] = json!(null);
            assert_eq!(serde_json::to_value(&created).unwrap(), expected);

            let change = input(2, "2026-03-06");
            let updated = update(conn, created.id, &change).unwrap();
            assert_eq!((&updated.fields, &updated.ended_date), (&change, &None));

            let ended = end(conn, created.id, "2026-03-06").unwrap();
            assert_eq!(ended.ended_date.as_deref(), Some("2026-03-06"));
            assert_eq!(list(conn, None).unwrap(), [ended]);

            assert_eq!(update(conn, 99, &change), Err(ApiError::not_found()));
            assert_eq!(end(conn, 99, "2026-03-06"), Err(ApiError::not_found()));
        });
    }

    #[test]
    fn 同一檔只能有一筆進行中且結束後可重新加入() {
        with_db(|conn| {
            let first = create(conn, &input(1, "2026-03-05")).unwrap();
            assert_eq!(create(conn, &input(1, "2026-03-06")), active_duplicate());
            let other = create(conn, &input(2, "2026-03-06")).unwrap();
            assert_eq!(
                update(conn, other.id, &input(1, "2026-03-06")),
                active_duplicate()
            );
            assert_eq!(list(conn, None).unwrap().len(), 2);

            end(conn, first.id, "2026-03-10").unwrap();
            let again = create(conn, &input(1, "2026-04-01")).unwrap();
            // 修改已結束的觀察，不受進行中的那一筆影響
            let edited = update(conn, first.id, &input(1, "2026-03-04")).unwrap();
            assert_eq!(edited.ended_date.as_deref(), Some("2026-03-10"));
            assert_eq!(list(conn, Some(1)).unwrap(), [again, edited]);
        });
    }

    #[test]
    fn 由新到舊排列() {
        with_db(|conn| {
            let mut ids = vec![];
            for date in ["2026-02-01", "2026-03-01", "2026-01-01", "2026-02-01"] {
                let id = create(conn, &input(1, date)).unwrap().id;
                end(conn, id, "2026-05-01").unwrap();
                ids.push(id);
            }
            let listed: Vec<i64> = list(conn, None).unwrap().iter().map(|row| row.id).collect();
            assert_eq!(listed, [ids[1], ids[3], ids[0], ids[2]]);
        });
    }

    #[test]
    fn 格式或日期順序錯誤時不寫入() {
        with_db(|conn| {
            let saved = create(conn, &input(1, "2026-03-05")).unwrap();
            let base = input(2, "2026-03-05");
            let cases = [
                (
                    input(2, "2026-02-30"),
                    ApiError::invalid("addedDate", "日期不正確"),
                ),
                (
                    WatchInput {
                        price_at_add: Some("0.0".into()),
                        ..base.clone()
                    },
                    ApiError::invalid("priceAtAdd", "必須大於 0"),
                ),
                (
                    WatchInput {
                        target_price: Some("-1".into()),
                        ..base.clone()
                    },
                    ApiError::invalid("targetPrice", "請輸入數字，且不可為負數"),
                ),
                (
                    WatchInput {
                        next_review_date: Some("下週".into()),
                        ..base
                    },
                    ApiError::invalid("nextReviewDate", "日期不正確"),
                ),
                (input(99, "2026-03-05"), ApiError::not_found()),
            ];
            for (entry, error) in cases {
                assert_eq!(create(conn, &entry).as_ref(), Err(&error), "{entry:?}");
                assert_eq!(update(conn, saved.id, &entry), Err(error), "{entry:?}");
            }

            let too_early = ApiError::invalid("endedDate", "不可早於加入日");
            assert_eq!(end(conn, saved.id, "2026-03-04"), Err(too_early));
            assert_eq!(
                end(conn, saved.id, "2026/3/06"),
                Err(ApiError::invalid("endedDate", "日期不正確"))
            );
            assert_eq!(list(conn, None).unwrap(), [saved]);

            let ended = end(conn, 1, "2026-03-10").unwrap();
            assert_eq!(
                update(conn, 1, &input(1, "2026-03-11")),
                Err(ApiError::invalid("endedDate", "不可早於加入日"))
            );
            assert_eq!(list(conn, None).unwrap(), [ended]);
        });
    }
}
