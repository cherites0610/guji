//! 資料表與 docs/database.md 一致，且會擋下錯誤資料

use rusqlite::{Connection, ffi};

use super::{open, test_dir::TestDir};

const BASE: &str = "
  INSERT INTO securities (id, market, symbol, name, type, updated_at) VALUES
    (1, 'TWSE', '0001', '測試一', 'stock', ''), (2, 'TWSE', '0002', '測試二', 'etf', '');
  INSERT INTO transactions
    (id, account_id, security_id, type, event_date, shares_delta, price, created_at, updated_at)
    VALUES (1, 1, 1, 'buy', '2026-01-02', 1000, '50', '', '');
  INSERT INTO notes (id, security_id, transaction_id, type, body, note_date, created_at, updated_at)
    VALUES (1, 1, 1, 'buy_reason', '理由', '2026-01-02', '', '');
  INSERT INTO tags (id, name) VALUES (1, 'Tag');
  INSERT INTO note_tags VALUES (1, 1);
  INSERT INTO daily_prices VALUES (2, '2026-01-02', '60', 'official', '');
  INSERT INTO watch_entries (security_id, added_date, created_at, updated_at)
    VALUES (1, '2026-01-01', '', '');
";

fn with_db(test: impl FnOnce(&Connection)) {
    let dir = TestDir::new();
    let conn = open(dir.path()).unwrap();
    conn.execute_batch(BASE).unwrap();
    test(&conn);
}

fn code(conn: &Connection, sql: &str) -> i32 {
    conn.execute(sql, [])
        .expect_err(sql)
        .sqlite_error()
        .expect(sql)
        .extended_code
        .get()
}

fn count(conn: &Connection, sql: &str) -> i64 {
    conn.query_row(sql, [], |row| row.get(0)).unwrap()
}

fn add_transaction(kind: &str, shares: i64, price: &str) -> String {
    format!(
        "INSERT INTO transactions
           (account_id, security_id, type, event_date, shares_delta, price, created_at, updated_at)
         VALUES (1, 2, '{kind}', '2026-01-02', {shares}, {price}, '', '')"
    )
}

#[test]
fn 資料表與文件一致() {
    let doc = include_str!("../../../docs/database.md").replace("\r\n", "\n");
    let sql = doc.split("```sql\n").nth(1).unwrap();
    let expected = Connection::open_in_memory().unwrap();
    expected
        .execute_batch(sql.split("```").next().unwrap())
        .unwrap();

    let objects = |conn: &Connection| -> Vec<(String, String)> {
        conn.prepare("SELECT name, coalesce(sql, '') FROM sqlite_master ORDER BY name")
            .unwrap()
            .query_map([], |row| {
                let sql: String = row.get(1)?;
                Ok((row.get(0)?, sql.replace("\r\n", "\n")))
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    };
    let dir = TestDir::new();
    let actual = objects(&open(dir.path()).unwrap());
    assert!(actual.len() > 9);
    assert_eq!(actual, objects(&expected));
}

#[test]
fn 預設帳戶使用文件的費率() {
    with_db(|conn| {
        let fees = conn
            .query_row(
                "SELECT fee_rate, fee_discount, min_fee, min_fee_odd FROM accounts",
                [],
                |row| {
                    Ok([
                        row.get::<_, String>(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                    ])
                },
            )
            .unwrap();
        assert_eq!(fees, ["0.001425", "1", "20", "1"]);
    });
}

#[test]
fn 交易類型與股數正負必須相符() {
    with_db(|conn| {
        // 類型、可接受的股數、不可接受的股數
        let rules: [(&str, &[i64], &[i64]); 7] = [
            ("opening", &[1], &[0, -1]),
            ("buy", &[1], &[0, -1]),
            ("sell", &[-1], &[0, 1]),
            ("cash_dividend", &[0], &[1, -1]),
            ("stock_dividend", &[0, 1], &[-1]),
            ("split", &[1, -1], &[0]),
            ("capital_reduction", &[-1], &[0, 1]),
        ];
        for (kind, accepted, rejected) in rules {
            let price = if matches!(kind, "buy" | "sell") {
                "'50'"
            } else {
                "NULL"
            };
            for shares in accepted {
                conn.execute(&add_transaction(kind, *shares, price), [])
                    .unwrap();
            }
            for shares in rejected {
                assert_eq!(
                    code(conn, &add_transaction(kind, *shares, price)),
                    ffi::SQLITE_CONSTRAINT_CHECK,
                    "{kind} {shares}"
                );
            }
        }
        assert_eq!(
            code(conn, &add_transaction("unknown", 1, "NULL")),
            ffi::SQLITE_CONSTRAINT_CHECK
        );
    });
}

#[test]
fn 只有買賣必須有單價() {
    with_db(|conn| {
        for (kind, shares, price) in [
            ("buy", 1, "NULL"),
            ("sell", -1, "NULL"),
            ("opening", 1, "'50'"),
            ("cash_dividend", 0, "'50'"),
            ("stock_dividend", 1, "'50'"),
            ("split", 1, "'50'"),
            ("capital_reduction", -1, "'50'"),
        ] {
            assert_eq!(
                code(conn, &add_transaction(kind, shares, price)),
                ffi::SQLITE_CONSTRAINT_CHECK,
                "{kind}"
            );
        }
    });
}

#[test]
fn 其他檢查限制() {
    with_db(|conn| {
        for sql in [
            "UPDATE securities SET is_active = 2",
            "INSERT INTO daily_prices VALUES (1, '2026-01-02', '60', 'guess', '')",
            "UPDATE notes SET type = 'other'",
            "UPDATE notes SET security_id = NULL",
        ] {
            assert_eq!(code(conn, sql), ffi::SQLITE_CONSTRAINT_CHECK, "{sql}");
        }
    });
}

#[test]
fn 唯一限制() {
    with_db(|conn| {
        conn.execute(&add_transaction("opening", 1, "NULL"), [])
            .unwrap();
        for sql in [
            "INSERT INTO accounts (name, created_at, updated_at) SELECT name, '', '' FROM accounts",
            "INSERT INTO securities (market, symbol, name, type, updated_at)
               VALUES ('TWSE', '0001', '重複', 'stock', '')",
            // 標籤不分大小寫
            "INSERT INTO tags (name) VALUES ('tag')",
            // 同一檔只能有一筆進行中的觀察
            "INSERT INTO watch_entries (security_id, added_date, created_at, updated_at)
               VALUES (1, '2026-02-01', '', '')",
            // 同帳戶同股票只能有一筆期初庫存
            &add_transaction("opening", 1, "NULL"),
        ] {
            assert_eq!(code(conn, sql), ffi::SQLITE_CONSTRAINT_UNIQUE, "{sql}");
        }
        for sql in [
            "INSERT INTO note_tags VALUES (1, 1)",
            "INSERT INTO daily_prices VALUES (2, '2026-01-02', '61', 'manual', '')",
            "INSERT INTO settings VALUES ('a', '1'), ('a', '2')",
        ] {
            assert_eq!(code(conn, sql), ffi::SQLITE_CONSTRAINT_PRIMARYKEY, "{sql}");
        }
    });
}

#[test]
fn 結束觀察後可重新加入() {
    with_db(|conn| {
        conn.execute("UPDATE watch_entries SET ended_date = '2026-01-31'", [])
            .unwrap();
        conn.execute(
            "INSERT INTO watch_entries (security_id, added_date, created_at, updated_at)
               VALUES (1, '2026-02-01', '', '')",
            [],
        )
        .unwrap();
    });
}

#[test]
fn 外鍵擋下不存在的對象() {
    with_db(|conn| {
        for sql in [
            "UPDATE transactions SET account_id = 99",
            "UPDATE transactions SET security_id = 99",
            "INSERT INTO daily_prices VALUES (99, '2026-01-02', '60', 'official', '')",
            "UPDATE notes SET security_id = 99",
            "UPDATE notes SET transaction_id = 99",
            "INSERT INTO note_tags VALUES (99, 1)",
            "INSERT INTO note_tags VALUES (1, 99)",
            "UPDATE watch_entries SET security_id = 99",
        ] {
            assert_eq!(code(conn, sql), ffi::SQLITE_CONSTRAINT_FOREIGNKEY, "{sql}");
        }
    });
}

#[test]
fn 刪除時依外鍵設定處理() {
    with_db(|conn| {
        // 有交易的帳戶與股票不能刪除
        for sql in [
            "DELETE FROM accounts",
            "DELETE FROM securities WHERE id = 1",
        ] {
            // RESTRICT 由 SQLite 以觸發程序實作，錯誤碼可能不同
            let code = code(conn, sql);
            assert!(
                [
                    ffi::SQLITE_CONSTRAINT_FOREIGNKEY,
                    ffi::SQLITE_CONSTRAINT_TRIGGER
                ]
                .contains(&code),
                "{sql}"
            );
        }
        // 收盤價隨股票刪除
        conn.execute("DELETE FROM securities WHERE id = 2", [])
            .unwrap();
        assert_eq!(count(conn, "SELECT count(*) FROM daily_prices"), 0);
        // 刪除交易時保留筆記、解除連結
        conn.execute("DELETE FROM transactions", []).unwrap();
        assert_eq!(
            count(
                conn,
                "SELECT count(*) FROM notes WHERE transaction_id IS NULL"
            ),
            1
        );
        // 標籤連結隨筆記刪除
        conn.execute("DELETE FROM notes", []).unwrap();
        assert_eq!(count(conn, "SELECT count(*) FROM note_tags"), 0);
    });
}
