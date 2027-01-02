//! 券商帳戶。v0.1 只有一個預設帳戶，不提供新增與刪除

use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};

use super::error::{ApiError, Result};
use super::{NOW, check};

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: i64,
    pub name: String,
    pub currency: String,
    #[serde(flatten)]
    pub fees: AccountInput,
}

/// 手續費設定
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInput {
    pub fee_rate: String,
    pub fee_discount: String,
    pub min_fee: String,
    pub min_fee_odd: String,
}

const SELECT: &str =
    "SELECT id, name, currency, fee_rate, fee_discount, min_fee, min_fee_odd FROM accounts";

fn from_row(row: &Row) -> rusqlite::Result<Account> {
    Ok(Account {
        id: row.get("id")?,
        name: row.get("name")?,
        currency: row.get("currency")?,
        fees: AccountInput {
            fee_rate: row.get("fee_rate")?,
            fee_discount: row.get("fee_discount")?,
            min_fee: row.get("min_fee")?,
            min_fee_odd: row.get("min_fee_odd")?,
        },
    })
}

pub fn list(conn: &Connection) -> Result<Vec<Account>> {
    let mut statement = conn.prepare(&format!("{SELECT} ORDER BY id"))?;
    let rows = statement.query_map([], from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn get(conn: &Connection, id: i64) -> Result<Account> {
    super::found(conn.query_row(&format!("{SELECT} WHERE id = ?1"), [id], from_row))
}

pub fn update(conn: &Connection, id: i64, input: &AccountInput) -> Result<Account> {
    check::decimal(&input.fee_rate, "feeRate")?;
    check::decimal(&input.fee_discount, "feeDiscount")?;
    check::decimal(&input.min_fee, "minFee")?;
    check::decimal(&input.min_fee_odd, "minFeeOdd")?;
    let changed = conn.execute(
        &format!(
            "UPDATE accounts SET fee_rate = ?1, fee_discount = ?2, min_fee = ?3, min_fee_odd = ?4,
               updated_at = {NOW}
             WHERE id = ?5"
        ),
        params![
            input.fee_rate,
            input.fee_discount,
            input.min_fee,
            input.min_fee_odd,
            id
        ],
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

    fn input() -> AccountInput {
        AccountInput {
            fee_rate: "0.001425".into(),
            fee_discount: "0.6".into(),
            min_fee: "20".into(),
            min_fee_odd: "1".into(),
        }
    }

    #[test]
    fn 修改預設帳戶的手續費設定() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        let saved = update(&conn, 1, &input()).unwrap();
        assert_eq!(list(&conn).unwrap(), [saved]);
        assert_eq!(
            serde_json::to_value(get(&conn, 1).unwrap()).unwrap(),
            json!({
                "id": 1, "name": "預設帳戶", "currency": "TWD",
                "feeRate": "0.001425", "feeDiscount": "0.6", "minFee": "20", "minFeeOdd": "1",
            })
        );
    }

    #[test]
    fn 格式錯誤或帳戶不存在時不寫入() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        let before = list(&conn).unwrap();
        let wrong = AccountInput {
            fee_discount: "六折".into(),
            ..input()
        };
        assert_eq!(
            update(&conn, 1, &wrong),
            Err(ApiError::invalid("feeDiscount", "請輸入數字，且不可為負數"))
        );
        assert_eq!(update(&conn, 99, &input()), Err(ApiError::not_found()));
        assert_eq!(list(&conn).unwrap(), before);
    }
}
