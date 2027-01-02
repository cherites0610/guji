//! 筆記與標籤

use rusqlite::types::Type;
use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Deserializer, Serialize};

use super::error::{ApiError, Result};
use super::text_enum::text_enum;
use super::{NOW, check, securities, transactions};

text_enum!(NoteType {
    Research = "research",
    BuyReason = "buy_reason",
    SellReview = "sell_review",
    General = "general",
});

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: i64,
    #[serde(flatten)]
    pub fields: NoteInput,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteInput {
    /// 空值代表不屬於任何個股
    pub security_id: Option<i64>,
    pub transaction_id: Option<i64>,
    #[serde(rename = "type")]
    pub kind: NoteType,
    pub title: String,
    /// Markdown
    pub body: String,
    pub note_date: String,
    /// 讀取時依名稱排列
    pub tags: Vec<String>,
}

/// 所有條件同時成立；省略代表不限
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NoteFilter {
    #[serde(rename = "type")]
    pub kind: Option<NoteType>,
    /// `Some(None)` 代表只列出不屬於個股的筆記
    #[serde(deserialize_with = "nullable")]
    pub security_id: Option<Option<i64>>,
    pub tag: Option<String>,
    /// 搜尋標題與內文
    pub query: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct TagCount {
    pub name: String,
    pub count: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityNoteCount {
    pub security_id: Option<i64>,
    pub count: i64,
}

/// 區分 null 與省略
fn nullable<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<Option<i64>>, D::Error> {
    Option::deserialize(deserializer).map(Some)
}

const SELECT: &str = "SELECT id, security_id, transaction_id, type, title, body, note_date,
  updated_at,
  (SELECT json_group_array(name) FROM (
     SELECT tags.name FROM note_tags JOIN tags ON tags.id = tag_id
     WHERE note_id = notes.id ORDER BY tags.name COLLATE BINARY
   )) AS tags
  FROM notes";

fn from_row(row: &Row) -> rusqlite::Result<Note> {
    let tags: String = row.get("tags")?;
    let tags = serde_json::from_str(&tags)
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(8, Type::Text, e.into()))?;
    Ok(Note {
        id: row.get("id")?,
        fields: NoteInput {
            security_id: row.get("security_id")?,
            transaction_id: row.get("transaction_id")?,
            kind: row.get("type")?,
            title: row.get("title")?,
            body: row.get("body")?,
            note_date: row.get("note_date")?,
            tags,
        },
        updated_at: row.get("updated_at")?,
    })
}

/// 由新到舊
pub fn list(conn: &Connection, filter: &NoteFilter) -> Result<Vec<Note>> {
    let keyword = filter.query.as_deref().unwrap_or_default().trim();
    // 不用 LIKE，關鍵字中的 % 與 _ 才會視為一般文字
    let mut statement = conn.prepare(&format!(
        "{SELECT}
         WHERE (?1 IS NULL OR type = ?1)
           AND (NOT ?2 OR security_id IS ?3)
           AND (?4 IS NULL OR id IN (
             SELECT note_id FROM note_tags JOIN tags ON tags.id = tag_id WHERE tags.name = ?4
           ))
           AND instr(lower(title || char(10) || body), ?5) > 0
         ORDER BY note_date DESC, id DESC"
    ))?;
    let rows = statement.query_map(
        params![
            filter.kind,
            filter.security_id.is_some(),
            filter.security_id.flatten(),
            filter.tag,
            keyword.to_ascii_lowercase(),
        ],
        from_row,
    )?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn get(conn: &Connection, id: i64) -> Result<Note> {
    super::found(conn.query_row(&format!("{SELECT} WHERE id = ?1"), [id], from_row))
}

pub fn create(conn: &mut Connection, input: &NoteInput) -> Result<Note> {
    let tx = conn.transaction()?;
    check_input(&tx, input)?;
    tx.execute(
        &format!(
            "INSERT INTO notes
               (security_id, transaction_id, type, title, body, note_date, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, {NOW}, {NOW})"
        ),
        params![
            input.security_id,
            input.transaction_id,
            input.kind,
            input.title,
            input.body,
            input.note_date,
        ],
    )?;
    let id = tx.last_insert_rowid();
    save_tags(&tx, id, &input.tags)?;
    let saved = get(&tx, id)?;
    tx.commit()?;
    Ok(saved)
}

pub fn update(conn: &mut Connection, id: i64, input: &NoteInput) -> Result<Note> {
    let tx = conn.transaction()?;
    get(&tx, id)?;
    check_input(&tx, input)?;
    tx.execute(
        &format!(
            "UPDATE notes SET security_id = ?1, transaction_id = ?2, type = ?3, title = ?4,
               body = ?5, note_date = ?6, updated_at = {NOW}
             WHERE id = ?7"
        ),
        params![
            input.security_id,
            input.transaction_id,
            input.kind,
            input.title,
            input.body,
            input.note_date,
            id,
        ],
    )?;
    save_tags(&tx, id, &input.tags)?;
    let saved = get(&tx, id)?;
    tx.commit()?;
    Ok(saved)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    if conn.execute("DELETE FROM notes WHERE id = ?1", [id])? == 0 {
        return Err(ApiError::not_found());
    }
    Ok(())
}

/// 使用中的標籤，由多到少
pub fn list_tags(conn: &Connection) -> Result<Vec<TagCount>> {
    let mut statement = conn.prepare(
        "SELECT name, count(*) FROM note_tags JOIN tags ON tags.id = tag_id
         GROUP BY tags.id ORDER BY count(*) DESC, name COLLATE BINARY",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(TagCount {
            name: row.get(0)?,
            count: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn count_by_security(conn: &Connection) -> Result<Vec<SecurityNoteCount>> {
    let mut statement =
        conn.prepare("SELECT security_id, count(*) FROM notes GROUP BY security_id")?;
    let rows = statement.query_map([], |row| {
        Ok(SecurityNoteCount {
            security_id: row.get(0)?,
            count: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn check_input(conn: &Connection, input: &NoteInput) -> Result<()> {
    check::date(&input.note_date, "noteDate")?;
    for tag in &input.tags {
        check::required(tag, "tags")?;
    }
    if let Some(id) = input.security_id {
        securities::get(conn, id)?;
    }
    if let Some(id) = input.transaction_id {
        let transaction = transactions::get(conn, id)?;
        if Some(transaction.fields.security_id) != input.security_id {
            return Err(ApiError::invalid(
                "securityId",
                "筆記與交易必須是同一檔股票",
            ));
        }
    }
    Ok(())
}

/// 標籤不分大小寫，同名時沿用先出現的寫法
fn save_tags(conn: &Connection, note_id: i64, tags: &[String]) -> Result<()> {
    // 先清掉沒有筆記使用的標籤，才不會沿用已經看不到的寫法
    conn.execute(
        "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM note_tags)",
        [],
    )?;
    conn.execute("DELETE FROM note_tags WHERE note_id = ?1", [note_id])?;
    for tag in tags.iter().map(|tag| tag.trim()) {
        conn.execute(
            "INSERT INTO tags (name) VALUES (?1) ON CONFLICT DO NOTHING",
            [tag],
        )?;
        conn.execute(
            "INSERT INTO note_tags (note_id, tag_id) SELECT ?1, id FROM tags WHERE name = ?2
             ON CONFLICT DO NOTHING",
            params![note_id, tag],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{open, test_dir::TestDir};
    use super::*;
    use serde_json::{Value, json};

    /// 兩檔股票，交易 1 屬於股票 1
    fn with_db(test: impl FnOnce(&mut Connection)) {
        let dir = TestDir::new();
        let mut conn = open(dir.path()).unwrap();
        conn.execute_batch(
            "INSERT INTO securities (id, market, symbol, name, type, updated_at) VALUES
               (1, 'TWSE', '0001', '測試一', 'stock', ''),
               (2, 'TWSE', '0002', '測試二', 'stock', '');
             INSERT INTO transactions
               (account_id, security_id, type, event_date, shares_delta, created_at, updated_at)
               VALUES (1, 1, 'opening', '2026-01-02', 1000, '', '');",
        )
        .unwrap();
        test(&mut conn);
    }

    fn input(body: &str, tags: &[&str]) -> NoteInput {
        NoteInput {
            security_id: Some(1),
            transaction_id: None,
            kind: NoteType::General,
            title: String::new(),
            body: body.into(),
            note_date: "2026-03-05".into(),
            tags: tags.iter().map(|tag| tag.to_string()).collect(),
        }
    }

    /// 以前端傳來的 JSON 篩選，傳回內文
    fn bodies(conn: &Connection, filter: Value) -> Vec<String> {
        let filter = serde_json::from_value(filter).unwrap();
        let notes = list(conn, &filter).unwrap();
        notes.into_iter().map(|note| note.fields.body).collect()
    }

    fn tags(conn: &Connection) -> Vec<(String, i64)> {
        let tags = list_tags(conn).unwrap();
        tags.into_iter().map(|tag| (tag.name, tag.count)).collect()
    }

    #[test]
    fn 新增讀取修改刪除() {
        with_db(|conn| {
            let sent = json!({
                "securityId": 1, "transactionId": 1, "type": "buy_reason", "title": "標題",
                "body": "**內文**", "noteDate": "2026-03-05", "tags": ["測試", "AI"],
            });
            let created = create(conn, &serde_json::from_value(sent.clone()).unwrap()).unwrap();
            let mut expected = sent;
            expected["id"] = json!(created.id);
            expected["updatedAt"] = json!(created.updated_at);
            expected["tags"] = json!(["AI", "測試"]);
            assert_eq!(serde_json::to_value(&created).unwrap(), expected);
            assert_eq!(get(conn, created.id).unwrap(), created);

            let change = NoteInput {
                security_id: None,
                kind: NoteType::Research,
                title: "改標題".into(),
                note_date: "2026-04-01".into(),
                ..input("改內文", &["新標籤"])
            };
            let updated = update(conn, created.id, &change).unwrap();
            assert_eq!(updated.fields, change);
            assert_eq!(get(conn, created.id).unwrap(), updated);

            delete(conn, created.id).unwrap();
            assert_eq!(get(conn, created.id), Err(ApiError::not_found()));
            assert_eq!(delete(conn, created.id), Err(ApiError::not_found()));
            assert_eq!(
                update(conn, created.id, &change),
                Err(ApiError::not_found())
            );
            assert!(tags(conn).is_empty());
        });
    }

    #[test]
    fn 依類型股票標籤篩選且可同時成立() {
        with_db(|conn| {
            let rows = [
                (Some(1), NoteType::Research, "甲", &["AI"][..]),
                (Some(1), NoteType::General, "乙", &["AI", "景氣"]),
                (Some(2), NoteType::Research, "丙", &["景氣"]),
                (None, NoteType::Research, "丁", &[]),
            ];
            for (security_id, kind, body, tags) in rows {
                let note = NoteInput {
                    security_id,
                    kind,
                    ..input(body, tags)
                };
                create(conn, &note).unwrap();
            }
            assert_eq!(bodies(conn, json!({})), ["丁", "丙", "乙", "甲"]);
            assert_eq!(
                bodies(conn, json!({ "type": "research" })),
                ["丁", "丙", "甲"]
            );
            assert_eq!(bodies(conn, json!({ "securityId": 1 })), ["乙", "甲"]);
            assert_eq!(bodies(conn, json!({ "securityId": null })), ["丁"]);
            assert_eq!(bodies(conn, json!({ "tag": "ai" })), ["乙", "甲"]);
            assert!(bodies(conn, json!({ "tag": "A" })).is_empty());
            assert_eq!(
                bodies(
                    conn,
                    json!({ "type": "research", "securityId": 1, "tag": "AI", "query": "甲" })
                ),
                ["甲"]
            );

            let mut counts = count_by_security(conn).unwrap();
            counts.sort_by_key(|row| row.security_id);
            assert_eq!(
                serde_json::to_value(counts).unwrap(),
                json!([
                    { "securityId": null, "count": 1 },
                    { "securityId": 1, "count": 2 },
                    { "securityId": 2, "count": 1 },
                ])
            );
        });
    }

    #[test]
    fn 搜尋標題與內文() {
        with_db(|conn| {
            for (title, body) in [
                ("先進製程", "產能吃緊"),
                ("Cloud", "毛利率 50%"),
                ("", "file_name"),
            ] {
                let note = NoteInput {
                    title: title.into(),
                    ..input(body, &[])
                };
                create(conn, &note).unwrap();
            }
            let search = |query: &str| bodies(conn, json!({ "query": query }));
            assert_eq!(search("製程"), ["產能吃緊"]);
            assert_eq!(search("產能"), ["產能吃緊"]);
            assert_eq!(search(" cLOUD "), ["毛利率 50%"]);
            assert_eq!(search("%"), ["毛利率 50%"]);
            assert_eq!(search("_"), ["file_name"]);
            assert!(search("製產").is_empty());
            // 標題結尾與內文開頭不會連成一個詞
            assert!(search("程產").is_empty());
            assert_eq!(search(" ").len(), 3);
        });
    }

    #[test]
    fn 由新到舊排列() {
        with_db(|conn| {
            for (date, body) in [
                ("2026-02-01", "中"),
                ("2026-03-01", "新"),
                ("2026-01-01", "舊"),
                ("2026-02-01", "中，較晚輸入"),
            ] {
                let note = NoteInput {
                    note_date: date.into(),
                    ..input(body, &[])
                };
                create(conn, &note).unwrap();
            }
            assert_eq!(bodies(conn, json!({})), ["新", "中，較晚輸入", "中", "舊"]);
        });
    }

    #[test]
    fn 標籤不分大小寫並沿用先出現的寫法() {
        with_db(|conn| {
            let first = create(conn, &input("", &[" Ai ", "ai", "景氣"])).unwrap();
            assert_eq!(first.fields.tags, ["Ai", "景氣"]);
            let second = create(conn, &input("", &["AI"])).unwrap();
            assert_eq!(second.fields.tags, ["Ai"]);
            assert_eq!(tags(conn), [("Ai".into(), 2), ("景氣".into(), 1)]);

            // 沒有筆記使用之後，改用新的寫法
            delete(conn, first.id).unwrap();
            delete(conn, second.id).unwrap();
            let third = create(conn, &input("", &["AI"])).unwrap();
            assert_eq!(third.fields.tags, ["AI"]);
            assert_eq!(
                update(conn, third.id, &input("", &["ai"]))
                    .unwrap()
                    .fields
                    .tags,
                ["AI"]
            );
            update(conn, third.id, &input("", &[])).unwrap();
            assert!(tags(conn).is_empty());
        });
    }

    #[test]
    fn 格式或關聯錯誤時不寫入() {
        with_db(|conn| {
            let linked = |security_id| NoteInput {
                security_id,
                transaction_id: Some(1),
                ..input("錯誤", &[])
            };
            let mismatch = ApiError::invalid("securityId", "筆記與交易必須是同一檔股票");
            let cases = [
                (linked(Some(2)), mismatch),
                (
                    linked(None),
                    ApiError::invalid("securityId", "筆記與交易必須是同一檔股票"),
                ),
                (
                    NoteInput {
                        note_date: "2026-02-30".into(),
                        ..input("錯誤", &[])
                    },
                    ApiError::invalid("noteDate", "日期不正確"),
                ),
                (
                    input("錯誤", &["測試", " "]),
                    ApiError::invalid("tags", "此欄位必填"),
                ),
                (
                    NoteInput {
                        security_id: Some(99),
                        ..input("錯誤", &[])
                    },
                    ApiError::not_found(),
                ),
                (
                    NoteInput {
                        transaction_id: Some(99),
                        ..input("錯誤", &[])
                    },
                    ApiError::not_found(),
                ),
            ];
            let saved = create(conn, &input("原本", &["標籤"])).unwrap();
            for (note, error) in cases {
                assert_eq!(create(conn, &note).as_ref(), Err(&error), "{note:?}");
                assert_eq!(update(conn, saved.id, &note), Err(error), "{note:?}");
            }
            assert_eq!(list(conn, &NoteFilter::default()).unwrap(), [saved]);
        });
    }

    #[test]
    fn 標籤寫入失敗時筆記一併復原() {
        with_db(|conn| {
            let saved = create(conn, &input("原本", &["標籤"])).unwrap();
            conn.execute_batch(
                "CREATE TRIGGER fail BEFORE INSERT ON note_tags
                 BEGIN SELECT RAISE(ABORT, '磁碟空間不足'); END",
            )
            .unwrap();
            let changed = input("修改", &["其他"]);
            assert!(create(conn, &changed).is_err());
            assert!(update(conn, saved.id, &changed).is_err());
            assert_eq!(list(conn, &NoteFilter::default()).unwrap(), [saved]);
        });
    }
}
