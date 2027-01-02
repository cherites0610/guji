//! 設定，值以 JSON 儲存

use rusqlite::{Connection, OptionalExtension};
use serde::{Serialize, de::DeserializeOwned};

use super::error::Result;

/// 從未設定過則為 `None`
pub fn get<T: DeserializeOwned>(conn: &Connection, key: &str) -> Result<Option<T>> {
    let value: Option<String> = conn
        .query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| {
            row.get(0)
        })
        .optional()?;
    Ok(value.map(|json| serde_json::from_str(&json)).transpose()?)
}

pub fn set<T: Serialize>(conn: &Connection, key: &str, value: &T) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [key, &serde_json::to_string(value)?],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{open, test_dir::TestDir};
    use super::*;

    #[test]
    fn 讀寫與覆蓋() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        assert_eq!(get::<String>(&conn, "lastBackupDate").unwrap(), None);
        for date in ["2026-12-28", "2027-01-02"] {
            set(&conn, "lastBackupDate", &date).unwrap();
            let saved: Option<String> = get(&conn, "lastBackupDate").unwrap();
            assert_eq!(saved.as_deref(), Some(date));
        }
    }
}
