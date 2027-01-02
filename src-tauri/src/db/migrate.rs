//! 資料表升級。第 N 個檔案把 `user_version` 從 N-1 升到 N；已發布的檔案不可再修改

use std::path::Path;

use rusqlite::{Connection, TransactionBehavior};

use super::OpenError;
use crate::backup;

pub const MIGRATIONS: &[&str] = &[include_str!("migrations/0001_init.sql")];

pub fn run(conn: &mut Connection, migrations: &[&str], backup_dir: &Path) -> Result<(), OpenError> {
    let found: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let version = usize::try_from(found).map_err(|_| OpenError::Unrecognized)?;
    if version > migrations.len() {
        return Err(OpenError::TooNew {
            found: version,
            supported: migrations.len(),
        });
    }
    if version == migrations.len() {
        return Ok(());
    }

    let backup = if version == 0 {
        let objects: i64 =
            conn.query_row("SELECT count(*) FROM sqlite_master", [], |row| row.get(0))?;
        if objects > 0 {
            return Err(OpenError::Unrecognized);
        }
        None
    } else {
        Some(backup::create_auto(conn, backup_dir).map_err(OpenError::Backup)?)
    };

    apply(conn, version, migrations).map_err(|source| OpenError::Migration { source, backup })
}

/// 從 `version` 升級到最新，全部成功才寫入
pub fn apply(conn: &mut Connection, version: usize, migrations: &[&str]) -> rusqlite::Result<()> {
    // 重建資料表時，外鍵檢查會連帶刪除其他表的資料，改為提交前統一檢查
    conn.pragma_update(None, "foreign_keys", false)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for sql in &migrations[version..] {
        tx.execute_batch(sql)?;
    }
    let broken: i64 = tx.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |row| {
        row.get(0)
    })?;
    if broken > 0 {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY),
            Some(format!("{broken} 筆資料的外鍵對不上")),
        ));
    }
    tx.pragma_update(None, "user_version", migrations.len() as i64)?;
    tx.commit()
}
