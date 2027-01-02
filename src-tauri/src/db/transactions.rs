//! 交易，以及隨交易寫入的買進理由與賣出檢討。賣超等重播檢查由前端的 src/domain 負責

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::Number;

use super::error::{ApiError, Result};
use super::text_enum::text_enum;
use super::{NOW, accounts, check, securities};

text_enum!(TransactionType {
    Opening = "opening",
    Buy = "buy",
    Sell = "sell",
    CashDividend = "cash_dividend",
    StockDividend = "stock_dividend",
    Split = "split",
    CapitalReduction = "capital_reduction",
});

impl TransactionType {
    /// 同日順序：期初庫存、公司行動、買賣
    fn seq(self) -> i64 {
        match self {
            Self::Opening => 0,
            Self::Buy | Self::Sell => 2,
            _ => 1,
        }
    }

    /// 與資料表的 CHECK 相同
    fn accepts_shares(self, shares: i64) -> bool {
        match self {
            Self::Opening | Self::Buy => shares > 0,
            Self::Sell | Self::CapitalReduction => shares < 0,
            Self::CashDividend => shares == 0,
            Self::StockDividend => shares >= 0,
            Self::Split => shares != 0,
        }
    }

    /// 隨交易寫入的筆記類型，只有買賣才有
    fn reason_type(self) -> Option<&'static str> {
        match self {
            Self::Buy => Some("buy_reason"),
            Self::Sell => Some("sell_review"),
            _ => None,
        }
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Transaction {
    pub id: i64,
    pub seq: i64,
    #[serde(flatten)]
    pub fields: Fields,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fields {
    pub account_id: i64,
    pub security_id: i64,
    #[serde(rename = "type")]
    pub kind: TransactionType,
    pub event_date: String,
    /// 前端可能傳來小數，用 `Number` 接收才能指出是哪個欄位錯誤
    pub shares_delta: Number,
    pub price: Option<String>,
    pub amount: String,
    pub fee: String,
    pub tax: String,
    pub nhi_premium: String,
    pub per_share: Option<String>,
    pub pay_date: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct TransactionInput {
    #[serde(flatten)]
    pub fields: Fields,
    /// 修改時省略代表不變，空字串代表刪除
    pub reason: Option<String>,
}

const SELECT: &str = "SELECT id, account_id, security_id, type, event_date, seq, shares_delta,
  price, amount, fee, tax, nhi_premium, per_share, pay_date FROM transactions";
/// JavaScript 能精確表示的最大整數
const MAX_SHARES: i64 = (1 << 53) - 1;

fn from_row(row: &Row) -> rusqlite::Result<Transaction> {
    Ok(Transaction {
        id: row.get("id")?,
        seq: row.get("seq")?,
        fields: Fields {
            account_id: row.get("account_id")?,
            security_id: row.get("security_id")?,
            kind: row.get("type")?,
            event_date: row.get("event_date")?,
            shares_delta: row.get::<_, i64>("shares_delta")?.into(),
            price: row.get("price")?,
            amount: row.get("amount")?,
            fee: row.get("fee")?,
            tax: row.get("tax")?,
            nhi_premium: row.get("nhi_premium")?,
            per_share: row.get("per_share")?,
            pay_date: row.get("pay_date")?,
        },
    })
}

/// 依重播順序排列
pub fn list(conn: &Connection, security_id: Option<i64>) -> Result<Vec<Transaction>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} WHERE ?1 IS NULL OR security_id = ?1 ORDER BY event_date, seq, id"
    ))?;
    let rows = statement.query_map([security_id], from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn get(conn: &Connection, id: i64) -> Result<Transaction> {
    super::found(conn.query_row(&format!("{SELECT} WHERE id = ?1"), [id], from_row))
}

pub fn create(conn: &mut Connection, input: &TransactionInput) -> Result<Transaction> {
    let tx = conn.transaction()?;
    let shares = check_input(&tx, input, None)?;
    let fields = &input.fields;
    tx.execute(
        &format!(
            "INSERT INTO transactions
               (account_id, security_id, type, event_date, seq, shares_delta, price, amount, fee,
                tax, nhi_premium, per_share, pay_date, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, {NOW}, {NOW})"
        ),
        params![
            fields.account_id,
            fields.security_id,
            fields.kind,
            fields.event_date,
            fields.kind.seq(),
            shares,
            fields.price,
            fields.amount,
            fields.fee,
            fields.tax,
            fields.nhi_premium,
            fields.per_share,
            fields.pay_date,
        ],
    )?;
    let id = tx.last_insert_rowid();
    save_reason(&tx, id, input)?;
    let saved = get(&tx, id)?;
    tx.commit()?;
    Ok(saved)
}

pub fn update(conn: &mut Connection, id: i64, input: &TransactionInput) -> Result<Transaction> {
    let tx = conn.transaction()?;
    let current = get(&tx, id)?;
    let shares = check_input(&tx, input, Some(id))?;
    let fields = &input.fields;
    tx.execute(
        &format!(
            "UPDATE transactions SET account_id = ?1, security_id = ?2, type = ?3, event_date = ?4,
               seq = ?5, shares_delta = ?6, price = ?7, amount = ?8, fee = ?9, tax = ?10,
               nhi_premium = ?11, per_share = ?12, pay_date = ?13, updated_at = {NOW}
             WHERE id = ?14"
        ),
        params![
            fields.account_id,
            fields.security_id,
            fields.kind,
            fields.event_date,
            fields.kind.seq(),
            shares,
            fields.price,
            fields.amount,
            fields.fee,
            fields.tax,
            fields.nhi_premium,
            fields.per_share,
            fields.pay_date,
            id,
        ],
    )?;
    sync_notes(&tx, id, fields, &current.fields.event_date)?;
    save_reason(&tx, id, input)?;
    let saved = get(&tx, id)?;
    tx.commit()?;
    Ok(saved)
}

/// 連結的筆記會保留，改為一般筆記；連結由外鍵的 `ON DELETE SET NULL` 解除
pub fn delete(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE notes SET type = 'general' WHERE transaction_id = ?1",
        [id],
    )?;
    if tx.execute("DELETE FROM transactions WHERE id = ?1", [id])? == 0 {
        return Err(ApiError::not_found());
    }
    Ok(tx.commit()?)
}

/// 通過時傳回股數。`id` 為正在修改的交易
fn check_input(conn: &Connection, input: &TransactionInput, id: Option<i64>) -> Result<i64> {
    let fields = &input.fields;
    let kind = fields.kind;
    let is_trade = kind.reason_type().is_some();

    check::date(&fields.event_date, "eventDate")?;
    let shares = fields
        .shares_delta
        .as_i64()
        .filter(|shares| {
            (-MAX_SHARES..=MAX_SHARES).contains(shares) && kind.accepts_shares(*shares)
        })
        .ok_or_else(|| ApiError::invalid("sharesDelta", "股數不正確"))?;
    if is_trade != fields.price.is_some() {
        return Err(ApiError::invalid("price", "只有買賣需要填寫單價"));
    }
    check::optional(check::decimal, fields.price.as_deref(), "price")?;
    check::decimal(&fields.amount, "amount")?;
    check::decimal(&fields.fee, "fee")?;
    check::decimal(&fields.tax, "tax")?;
    check::decimal(&fields.nhi_premium, "nhiPremium")?;
    check::optional(check::decimal, fields.per_share.as_deref(), "perShare")?;
    check::optional(check::date, fields.pay_date.as_deref(), "payDate")?;
    if !is_trade
        && input
            .reason
            .as_deref()
            .is_some_and(|reason| !reason.is_empty())
    {
        return Err(ApiError::invalid("reason", "只有買賣可以填寫理由"));
    }

    accounts::get(conn, fields.account_id)?;
    securities::get(conn, fields.security_id)?;
    if kind == TransactionType::Opening {
        let exists: bool = conn.query_row(
            "SELECT EXISTS (
               SELECT 1 FROM transactions
               WHERE type = 'opening' AND account_id = ?1 AND security_id = ?2 AND id IS NOT ?3
             )",
            params![fields.account_id, fields.security_id, id],
            |row| row.get(0),
        )?;
        if exists {
            return Err(ApiError::duplicate("type", "這檔股票已有期初庫存"));
        }
    }
    Ok(shares)
}

/// 修改交易後，連結的筆記跟著換股票；原本同一天的一併改日期
fn sync_notes(conn: &Connection, id: i64, fields: &Fields, old_date: &str) -> Result<()> {
    conn.execute(
        "UPDATE notes SET security_id = ?2,
           note_date = CASE note_date WHEN ?3 THEN ?4 ELSE note_date END
         WHERE transaction_id = ?1",
        params![id, fields.security_id, old_date, fields.event_date],
    )?;
    // 買賣互換或改成其他類型後，原本的理由不再適用
    conn.execute(
        "UPDATE notes SET type = 'general'
         WHERE transaction_id = ?1 AND type IN ('buy_reason', 'sell_review') AND type IS NOT ?2",
        params![id, fields.kind.reason_type()],
    )?;
    Ok(())
}

fn save_reason(conn: &Connection, id: i64, input: &TransactionInput) -> Result<()> {
    let fields = &input.fields;
    let (Some(kind), Some(reason)) = (fields.kind.reason_type(), input.reason.as_deref()) else {
        return Ok(());
    };
    let existing: Option<i64> = conn
        .query_row(
            "SELECT id FROM notes WHERE transaction_id = ?1 AND type = ?2 ORDER BY id LIMIT 1",
            params![id, kind],
            |row| row.get(0),
        )
        .optional()?;
    match existing {
        Some(note) if reason.trim().is_empty() => {
            conn.execute("DELETE FROM notes WHERE id = ?1", [note])?;
        }
        Some(note) => {
            conn.execute(
                &format!("UPDATE notes SET body = ?2, updated_at = {NOW} WHERE id = ?1"),
                params![note, reason],
            )?;
        }
        None if reason.trim().is_empty() => {}
        None => {
            conn.execute(
                &format!(
                    "INSERT INTO notes
                       (security_id, transaction_id, type, body, note_date, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, {NOW}, {NOW})"
                ),
                params![fields.security_id, id, kind, reason, fields.event_date],
            )?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{open, test_dir::TestDir};
    use super::*;
    use TransactionType::*;
    use serde_json::{Value, json};

    fn with_db(test: impl FnOnce(&mut Connection)) {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        conn.execute_batch(
            "INSERT INTO securities (id, market, symbol, name, type, updated_at) VALUES
               (1, 'TWSE', '0001', '測試一', 'stock', ''),
               (2, 'TWSE', '0002', '測試二', 'stock', '');",
        )
        .unwrap();
        test(&mut conn);
    }

    fn input(kind: TransactionType, shares: i64) -> TransactionInput {
        let price = matches!(kind, Buy | Sell).then(|| "50".into());
        TransactionInput {
            fields: Fields {
                account_id: 1,
                security_id: 1,
                kind,
                event_date: "2026-03-05".into(),
                shares_delta: shares.into(),
                price,
                amount: "50000".into(),
                fee: "42".into(),
                tax: "0".into(),
                nhi_premium: "0".into(),
                per_share: None,
                pay_date: None,
            },
            reason: None,
        }
    }

    fn with_reason(kind: TransactionType, shares: i64, reason: &str) -> TransactionInput {
        TransactionInput {
            reason: Some(reason.into()),
            ..input(kind, shares)
        }
    }

    /// 筆記的股票、交易、類型、內文、日期
    type Note = (i64, Option<i64>, String, String, String);

    fn notes(conn: &Connection) -> Vec<Note> {
        conn.prepare("SELECT security_id, transaction_id, type, body, note_date FROM notes")
            .unwrap()
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            })
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    fn note(security: i64, transaction: Option<i64>, kind: &str, body: &str, date: &str) -> Note {
        (security, transaction, kind.into(), body.into(), date.into())
    }

    fn fail_when(conn: &Connection, event: &str) {
        conn.execute_batch(&format!(
            "CREATE TRIGGER fail BEFORE {event} BEGIN SELECT RAISE(ABORT, '磁碟空間不足'); END"
        ))
        .unwrap();
    }

    fn field(error: ApiError) -> Option<&'static str> {
        match error {
            ApiError::Validation { field, .. } => field,
            ApiError::System { message } => panic!("{message}"),
        }
    }

    #[test]
    fn 每種類型都能新增讀取修改刪除() {
        with_db(|conn| {
            for (kind, shares) in [
                (Opening, 1000),
                (Buy, 1000),
                (Sell, -400),
                (CashDividend, 0),
                (StockDividend, 100),
                (Split, 2400),
                (CapitalReduction, -200),
            ] {
                let mut input = input(kind, shares);
                let id = create(conn, &input).unwrap().id;
                assert_eq!(get(conn, id).unwrap().fields, input.fields, "{kind:?}");

                input.fields.event_date = "2026-04-01".into();
                input.fields.amount = "1234.5".into();
                input.fields.per_share = Some("2.5".into());
                input.fields.pay_date = Some("2026-05-01".into());
                let updated = update(conn, id, &input).unwrap();
                assert_eq!(updated.fields, input.fields, "{kind:?}");
                assert_eq!(list(conn, None).unwrap(), [updated], "{kind:?}");

                delete(conn, id).unwrap();
                assert!(list(conn, None).unwrap().is_empty(), "{kind:?}");
                assert_eq!(get(conn, id), Err(ApiError::not_found()));
            }
        });
    }

    #[test]
    fn 與前端交換的格式() {
        with_db(|conn| {
            let mut data = json!({
                "accountId": 1, "securityId": 1, "type": "sell", "eventDate": "2026-03-05",
                "sharesDelta": -300, "price": "648", "amount": "194400", "fee": "166",
                "tax": "583", "nhiPremium": "0", "perShare": null, "payDate": null,
            });
            let input: TransactionInput = serde_json::from_value(data.clone()).unwrap();
            let saved = create(conn, &input).unwrap();
            data["id"] = json!(saved.id);
            data["seq"] = json!(2);
            assert_eq!(serde_json::to_value(saved).unwrap(), data);
        });
    }

    #[test]
    fn 依重播順序排列() {
        with_db(|conn| {
            let mut earlier = input(Buy, 1000);
            earlier.fields.event_date = "2026-03-04".into();
            let mut other = input(Buy, 1000);
            other.fields.security_id = 2;
            for input in [
                input(Buy, 1000),
                input(Sell, -500),
                input(Split, 500),
                input(Opening, 1000),
                earlier,
                other,
            ] {
                create(conn, &input).unwrap();
            }
            let kinds: Vec<_> = list(conn, Some(1))
                .unwrap()
                .into_iter()
                .map(|row| row.fields.kind)
                .collect();
            assert_eq!(kinds, [Buy, Opening, Split, Buy, Sell]);
            assert_eq!(list(conn, None).unwrap().len(), 6);
        });
    }

    #[test]
    fn 理由隨交易新增修改與刪除() {
        with_db(|conn| {
            let id = create(conn, &with_reason(Buy, 1000, "便宜")).unwrap().id;
            let expected = |body| [note(1, Some(id), "buy_reason", body, "2026-03-05")];
            assert_eq!(notes(conn), expected("便宜"));
            update(conn, id, &input(Buy, 2000)).unwrap();
            assert_eq!(notes(conn), expected("便宜"));
            update(conn, id, &with_reason(Buy, 2000, "很便宜")).unwrap();
            assert_eq!(notes(conn), expected("很便宜"));
            update(conn, id, &with_reason(Buy, 2000, " ")).unwrap();
            assert!(notes(conn).is_empty());
            create(conn, &with_reason(Buy, 1000, " ")).unwrap();
            assert!(notes(conn).is_empty());

            let id = create(conn, &with_reason(Sell, -1000, "停利")).unwrap().id;
            assert_eq!(
                notes(conn),
                [note(1, Some(id), "sell_review", "停利", "2026-03-05")]
            );
        });
    }

    #[test]
    fn 新增時任一失敗則交易與理由都不寫入() {
        for event in ["INSERT ON notes", "INSERT ON transactions"] {
            with_db(|conn| {
                fail_when(conn, event);
                let error = create(conn, &with_reason(Buy, 1000, "便宜")).unwrap_err();
                let message = "磁碟空間不足".into();
                assert_eq!(error, ApiError::System { message });
                assert!(list(conn, None).unwrap().is_empty());
                assert!(notes(conn).is_empty());
            });
        }
    }

    #[test]
    fn 修改或刪除失敗時保持原樣() {
        for event in [
            "UPDATE OF body ON notes",
            "UPDATE OF fee ON transactions",
            "DELETE ON transactions",
        ] {
            with_db(|conn| {
                let id = create(conn, &with_reason(Buy, 1000, "便宜")).unwrap().id;
                let before = (list(conn, None).unwrap(), notes(conn));
                fail_when(conn, event);
                let result = if event.starts_with("DELETE") {
                    delete(conn, id)
                } else {
                    let mut change = with_reason(Buy, 2000, "很便宜");
                    change.fields.security_id = 2;
                    update(conn, id, &change).map(drop)
                };
                assert!(matches!(result, Err(ApiError::System { .. })), "{event}");
                assert_eq!((list(conn, None).unwrap(), notes(conn)), before, "{event}");
            });
        }
    }

    #[test]
    fn 刪除後保留筆記並改為一般筆記() {
        with_db(|conn| {
            let id = create(conn, &with_reason(Buy, 1000, "便宜")).unwrap().id;
            delete(conn, id).unwrap();
            assert_eq!(
                notes(conn),
                [note(1, None, "general", "便宜", "2026-03-05")]
            );
            assert_eq!(delete(conn, id), Err(ApiError::not_found()));
        });
    }

    #[test]
    fn 修改股票與日期時連結的筆記一併更新() {
        with_db(|conn| {
            let id = create(conn, &with_reason(Buy, 1000, "便宜")).unwrap().id;
            conn.execute(
                "INSERT INTO notes
                   (security_id, transaction_id, type, body, note_date, created_at, updated_at)
                 VALUES (1, ?1, 'research', '補充', '2026-03-10', '', '')",
                [id],
            )
            .unwrap();
            let mut change = input(Buy, 1000);
            change.fields.security_id = 2;
            change.fields.event_date = "2026-03-01".into();
            update(conn, id, &change).unwrap();
            assert_eq!(
                notes(conn),
                [
                    note(2, Some(id), "buy_reason", "便宜", "2026-03-01"),
                    note(2, Some(id), "research", "補充", "2026-03-10"),
                ]
            );
        });
    }

    #[test]
    fn 改變類型後原本的理由改為一般筆記() {
        with_db(|conn| {
            let id = create(conn, &with_reason(Buy, 1000, "便宜")).unwrap().id;
            update(conn, id, &with_reason(Sell, -1000, "停利")).unwrap();
            let expected = [
                note(1, Some(id), "general", "便宜", "2026-03-05"),
                note(1, Some(id), "sell_review", "停利", "2026-03-05"),
            ];
            assert_eq!(notes(conn), expected);
            update(conn, id, &input(CashDividend, 0)).unwrap();
            assert!(notes(conn).iter().all(|note| note.2 == "general"));
        });
    }

    #[test]
    fn 格式錯誤時指出欄位且不寫入() {
        with_db(|conn| {
            let cases: &[(&str, Value)] = &[
                ("eventDate", json!("2026-02-30")),
                ("sharesDelta", json!(-1000)),
                ("sharesDelta", json!(0.5)),
                ("sharesDelta", json!(MAX_SHARES + 1)),
                ("price", json!(null)),
                ("price", json!("五十")),
                ("amount", json!("1,000")),
                ("fee", json!("-1")),
                ("tax", json!("")),
                ("nhiPremium", json!("1e3")),
                ("perShare", json!("x")),
                ("payDate", json!("2026/03/05")),
            ];
            let id = create(conn, &input(Buy, 1000)).unwrap().id;
            let before = list(conn, None).unwrap();
            for (name, value) in cases {
                let mut data = serde_json::to_value(&input(Buy, 1000).fields).unwrap();
                data[*name] = value.clone();
                let input: TransactionInput = serde_json::from_value(data).unwrap();
                assert_eq!(field(create(conn, &input).unwrap_err()), Some(*name));
                assert_eq!(field(update(conn, id, &input).unwrap_err()), Some(*name));
            }
            let dividend = with_reason(CashDividend, 0, "理由");
            assert_eq!(field(create(conn, &dividend).unwrap_err()), Some("reason"));
            assert_eq!(list(conn, None).unwrap(), before);
            assert!(notes(conn).is_empty());
        });
    }

    #[test]
    fn 每種類型只接受對應的股數() {
        with_db(|conn| {
            for (kind, shares) in [
                (Opening, 0),
                (Buy, 0),
                (Sell, 1),
                (CashDividend, 1),
                (StockDividend, -1),
                (Split, 0),
                (CapitalReduction, 1),
            ] {
                let error = create(conn, &input(kind, shares)).unwrap_err();
                assert_eq!(field(error), Some("sharesDelta"), "{kind:?}");
            }
        });
    }

    #[test]
    fn 期初庫存只能有一筆() {
        with_db(|conn| {
            let id = create(conn, &input(Opening, 1000)).unwrap().id;
            let duplicate = ApiError::duplicate("type", "這檔股票已有期初庫存");
            assert_eq!(create(conn, &input(Opening, 1000)), Err(duplicate));
            update(conn, id, &input(Opening, 2000)).unwrap();
        });
    }

    #[test]
    fn 帳戶股票或交易不存在() {
        with_db(|conn| {
            let mut account = input(Buy, 1000);
            account.fields.account_id = 99;
            let mut security = input(Buy, 1000);
            security.fields.security_id = 99;
            for input in [account, security] {
                assert_eq!(create(conn, &input), Err(ApiError::not_found()));
            }
            assert_eq!(
                update(conn, 99, &input(Buy, 1000)),
                Err(ApiError::not_found())
            );
        });
    }

    #[test]
    fn 錯誤的格式與前端相同() {
        let data = |error: ApiError| serde_json::to_value(error).unwrap();
        assert_eq!(
            data(ApiError::invalid("fee", "說明")),
            json!({ "kind": "validation", "code": "invalid", "message": "說明", "field": "fee" })
        );
        assert_eq!(data(ApiError::duplicate("type", ""))["code"], "duplicate");
        assert_eq!(data(ApiError::not_found())["code"], "not_found");
        assert_eq!(data(ApiError::not_found())["field"], Value::Null);
        let message = "說明".into();
        assert_eq!(
            data(ApiError::System { message }),
            json!({ "kind": "system", "message": "說明" })
        );
    }
}
