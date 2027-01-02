//! 使用者自行備份與還原

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, ErrorCode, OpenFlags};

use super::{BackupError, copy_all, create_auto_keeping, write_verified};
use crate::db::migrate;

/// 還原失敗，目前的資料都沒有變動
#[derive(Debug)]
pub enum RestoreError {
    /// 不是股記的備份
    Unrecognized,
    /// 備份來自較新的程式
    TooNew,
    Damaged(String),
    /// 還原前的自動備份失敗
    AutoBackup(BackupError),
    Other(BackupError),
}

impl fmt::Display for RestoreError {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Self::Unrecognized => write!(f, "這個檔案不是股記的備份"),
            Self::TooNew => write!(f, "這份備份來自較新版本的股記，請先更新股記"),
            Self::Damaged(reason) => write!(f, "備份檔已損毀：{reason}"),
            Self::AutoBackup(e) => write!(f, "還原前無法備份目前的資料：{e}"),
            Self::Other(e) => write!(f, "{e}"),
        }?;
        write!(f, "。沒有還原，目前的資料沒有變動")
    }
}

impl std::error::Error for RestoreError {}

impl From<BackupError> for RestoreError {
    fn from(e: BackupError) -> Self {
        match e {
            BackupError::Damaged(reason) => Self::Damaged(reason),
            BackupError::Sqlite(e) => match e.sqlite_error_code() {
                Some(ErrorCode::NotADatabase) => Self::Unrecognized,
                Some(ErrorCode::DatabaseCorrupt) => Self::Damaged(e.to_string()),
                _ => Self::Other(e.into()),
            },
            e => Self::Other(e),
        }
    }
}

impl From<rusqlite::Error> for RestoreError {
    fn from(e: rusqlite::Error) -> Self {
        BackupError::from(e).into()
    }
}

/// 備份到使用者選擇的位置。確認新的備份可用後才取代同名的舊檔
pub fn create(conn: &Connection, target: &Path) -> Result<(), BackupError> {
    let current = conn.path().and_then(|path| fs::canonicalize(path).ok());
    if current.is_some() && current == fs::canonicalize(target).ok() {
        return Err(io::Error::other("不能覆蓋使用中的資料庫").into());
    }
    let mut name = target.file_name().map(OsString::from).unwrap_or_default();
    name.push(".partial");
    let partial = target.with_file_name(name);
    let result = write_verified(conn, &partial).and_then(|()| Ok(fs::rename(&partial, target)?));
    if result.is_err() {
        let _ = fs::remove_file(&partial);
    }
    result
}

/// 以備份取代目前所有資料，舊版的備份會先升級。傳回還原前自動備份的位置。
/// `source` 不會被修改
pub fn restore(
    conn: &mut Connection,
    source: &Path,
    backup_dir: &Path,
) -> Result<PathBuf, RestoreError> {
    restore_with(conn, source, backup_dir, migrate::MIGRATIONS)
}

fn restore_with(
    conn: &mut Connection,
    source: &Path,
    backup_dir: &Path,
    migrations: &[&str],
) -> Result<PathBuf, RestoreError> {
    fs::create_dir_all(backup_dir).map_err(|e| RestoreError::AutoBackup(e.into()))?;
    // 先在複本上檢查與升級，全部通過才動到目前的資料
    let partial = backup_dir.join("restore.partial");
    let result = prepare(source, &partial, migrations).and_then(|copy| {
        let saved = create_auto_keeping(conn, backup_dir, Some(source))
            .map_err(RestoreError::AutoBackup)?;
        // 中途失敗時 SQLite 會整個復原
        copy_all(&copy, conn)?;
        Ok(saved)
    });
    let _ = fs::remove_file(&partial);
    result
}

fn prepare(source: &Path, partial: &Path, migrations: &[&str]) -> Result<Connection, RestoreError> {
    let original = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    write_verified(&original, partial)?;
    let mut copy = Connection::open(partial)?;

    let found: i64 = copy.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let version = usize::try_from(found).map_err(|_| RestoreError::Unrecognized)?;
    if version > migrations.len() {
        // 無法得知較新版本的資料表，只能以第一版就有的資料表判斷
        let is_guji = table_names(&copy)?.is_superset(&expected_tables(&migrations[..1])?);
        return Err(if is_guji {
            RestoreError::TooNew
        } else {
            RestoreError::Unrecognized
        });
    }
    if version == 0 || table_names(&copy)? != expected_tables(&migrations[..version])? {
        return Err(RestoreError::Unrecognized);
    }
    let broken: i64 =
        copy.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })?;
    if broken > 0 {
        return Err(RestoreError::Damaged(format!("{broken} 筆資料對不上")));
    }
    if version < migrations.len() {
        migrate::apply(&mut copy, version, migrations)?;
    }
    Ok(copy)
}

fn expected_tables(migrations: &[&str]) -> rusqlite::Result<BTreeSet<String>> {
    let mut conn = Connection::open_in_memory()?;
    migrate::apply(&mut conn, 0, migrations)?;
    table_names(&conn)
}

fn table_names(conn: &Connection) -> rusqlite::Result<BTreeSet<String>> {
    conn.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'",
    )?
    .query_map([], |row| row.get(0))?
    .collect()
}

#[cfg(test)]
mod tests {
    use super::super::{KEEP, create_auto};
    use super::*;
    use crate::db::test_dir::TestDir;

    const V2: &str = "CREATE TABLE extra (v TEXT); INSERT INTO extra SELECT name FROM accounts";

    const SAMPLE: &str = "
        INSERT INTO securities (id, market, symbol, name, type, updated_at)
        VALUES (1, 'TWSE', '9999', '假股票', 'stock', '2026-01-01');
        INSERT INTO transactions
          (id, account_id, security_id, type, event_date, shares_delta, price, amount, fee,
           created_at, updated_at)
        VALUES (1, 1, 1, 'buy', '2026-01-02', 1000, '12.35', '12350', '20', '', '');
        INSERT INTO daily_prices VALUES (1, '2026-01-02', '12.40', 'official', '');
        INSERT INTO notes
          (id, security_id, transaction_id, type, body, note_date, created_at, updated_at)
        VALUES (1, 1, 1, 'buy_reason', '**買進**理由', '2026-01-02', '', '');
        INSERT INTO tags VALUES (1, '測試');
        INSERT INTO note_tags VALUES (1, 1);
        INSERT INTO watch_entries (security_id, added_date, created_at, updated_at)
        VALUES (1, '2026-01-01', '', '');
        INSERT INTO settings VALUES ('theme', '\"dark\"');
    ";

    /// 每張資料表都有假資料的資料庫
    fn sample(dir: &TestDir) -> Connection {
        let mut conn = Connection::open(dir.path().join("guji.db")).unwrap();
        migrate::apply(&mut conn, 0, migrate::MIGRATIONS).unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();
        conn.execute_batch(SAMPLE).unwrap();
        conn
    }

    /// 每張資料表的所有內容
    fn dump(conn: &Connection) -> Vec<(String, Vec<String>)> {
        table_names(conn)
            .unwrap()
            .into_iter()
            .map(|table| {
                let mut statement = conn.prepare(&format!("SELECT * FROM {table}")).unwrap();
                let columns = statement.column_count();
                let rows = statement
                    .query_map([], |row| {
                        (0..columns)
                            .map(|n| row.get(n))
                            .collect::<rusqlite::Result<Vec<rusqlite::types::Value>>>()
                    })
                    .unwrap()
                    .map(|row| format!("{:?}", row.unwrap()))
                    .collect();
                (table, rows)
            })
            .collect()
    }

    fn clear(conn: &Connection) {
        conn.pragma_update(None, "foreign_keys", false).unwrap();
        for table in table_names(conn).unwrap() {
            conn.execute(&format!("DELETE FROM {table}"), []).unwrap();
        }
        conn.pragma_update(None, "foreign_keys", true).unwrap();
    }

    fn auto_dir(dir: &TestDir) -> PathBuf {
        dir.path().join("backups")
    }

    /// 還原必須失敗，且目前的資料、備份檔與自動備份都沒有變動
    fn assert_rejected(conn: &mut Connection, dir: &TestDir, source: &Path) -> RestoreError {
        let before = dump(conn);
        let content = fs::read(source).unwrap();
        let error = restore(conn, source, &auto_dir(dir)).unwrap_err();
        assert_eq!(dump(conn), before);
        assert_eq!(fs::read(source).unwrap(), content);
        assert_eq!(fs::read_dir(auto_dir(dir)).unwrap().count(), 0);
        error
    }

    #[test]
    fn 備份後清空再還原所有資料表相同() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let before = dump(&conn);
        for (table, rows) in &before {
            assert!(!rows.is_empty(), "{table} 沒有假資料");
        }
        let file = dir.path().join("我的備份.db");
        create(&conn, &file).unwrap();

        clear(&conn);
        let saved = restore(&mut conn, &file, &auto_dir(&dir)).unwrap();
        assert_eq!(dump(&conn), before);
        // 還原前的資料留在自動備份
        let saved = dump(&Connection::open(saved).unwrap());
        assert!(saved.iter().all(|(_, rows)| rows.is_empty()));

        // 還原後仍可繼續寫入，外鍵檢查也還在
        assert!(conn.execute("DELETE FROM securities", []).is_err());
        drop(conn);
        let reopened = Connection::open(dir.path().join("guji.db")).unwrap();
        assert_eq!(dump(&reopened), before);
        assert_eq!(fs::read_dir(auto_dir(&dir)).unwrap().count(), 1);
    }

    #[test]
    fn 使用中也能產生完整備份() {
        let dir = TestDir::new();
        let conn = sample(&dir);
        let before = dump(&conn);
        let mut other = Connection::open(dir.path().join("guji.db")).unwrap();
        let writing = other.transaction().unwrap();
        writing
            .execute("UPDATE notes SET body = '寫到一半'", [])
            .unwrap();
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        writing.commit().unwrap();
        assert_ne!(dump(&conn), before);
        assert_eq!(dump(&Connection::open(file).unwrap()), before);
    }

    #[test]
    fn 備份成功才取代同名的舊檔() {
        let dir = TestDir::new();
        let conn = sample(&dir);
        let file = dir.path().join("備份.db");
        fs::write(&file, "舊檔").unwrap();
        // 同名資料夾擋住暫存檔，模擬無法寫入
        let partial = dir.path().join("備份.db.partial");
        fs::create_dir(&partial).unwrap();
        create(&conn, &file).unwrap_err();
        assert_eq!(fs::read(&file).unwrap(), "舊檔".as_bytes());

        fs::remove_dir(&partial).unwrap();
        create(&conn, &file).unwrap();
        assert_eq!(dump(&Connection::open(&file).unwrap()), dump(&conn));
        assert!(!partial.exists());
    }

    #[test]
    fn 不能覆蓋使用中的資料庫() {
        let dir = TestDir::new();
        let conn = sample(&dir);
        create(&conn, &dir.path().join("guji.db")).unwrap_err();
        assert_eq!(
            dump(&Connection::open(dir.path().join("guji.db")).unwrap()),
            dump(&conn)
        );
    }

    #[test]
    fn 資料庫使用中時不還原() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        let before = dump(&conn);
        let mut other = Connection::open(dir.path().join("guji.db")).unwrap();
        let writing = other.transaction().unwrap();
        writing.execute("DELETE FROM settings", []).unwrap();
        conn.busy_timeout(std::time::Duration::ZERO).unwrap();
        let error = restore(&mut conn, &file, &auto_dir(&dir)).unwrap_err();
        assert!(
            matches!(error, RestoreError::Other(BackupError::Busy)),
            "{error:?}"
        );
        writing.rollback().unwrap();
        assert_eq!(dump(&conn), before);
    }

    #[test]
    fn 還原失敗時保留作為來源的自動備份() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let change = |conn: &Connection, n: i32| {
            conn.execute("UPDATE notes SET body = ?1", [n]).unwrap();
        };
        let oldest = create_auto(&conn, &auto_dir(&dir)).unwrap();
        for n in 1..KEEP as i32 {
            change(&conn, n);
            create_auto(&conn, &auto_dir(&dir)).unwrap();
        }
        change(&conn, 99);
        let content = fs::read(&oldest).unwrap();
        let other = Connection::open(dir.path().join("guji.db")).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        conn.busy_timeout(std::time::Duration::ZERO).unwrap();
        restore(&mut conn, &oldest, &auto_dir(&dir)).unwrap_err();
        assert_eq!(fs::read(&oldest).unwrap(), content);

        // 來源與目前的資料相同時也不刪除
        drop(other);
        for _ in 0..4 {
            restore(&mut conn, &oldest, &auto_dir(&dir)).unwrap();
        }
        assert_eq!(fs::read(&oldest).unwrap(), content);
        // 反覆還原同一份時，除了來源只多留一份
        let same = fs::read_dir(auto_dir(&dir))
            .unwrap()
            .filter(|entry| fs::read(entry.as_ref().unwrap().path()).unwrap() == content)
            .count();
        assert_eq!(same, 2);
    }

    #[test]
    fn 備份檔被其他程式鎖住時回報錯誤() {
        let dir = TestDir::new();
        let conn = sample(&dir);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        let other = Connection::open(&file).unwrap();
        other.execute_batch("BEGIN EXCLUSIVE").unwrap();
        let locked = Connection::open(&file).unwrap();
        locked.busy_timeout(std::time::Duration::ZERO).unwrap();
        let error = create(&locked, &dir.path().join("複本.db")).unwrap_err();
        assert!(matches!(error, BackupError::Busy), "{error:?}");
    }

    #[test]
    fn 還原不改變資料庫的日誌模式() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        let mode = |conn: &Connection, sql: &str| -> String {
            conn.query_row(sql, [], |row| row.get(0)).unwrap()
        };
        let other = Connection::open(&file).unwrap();
        assert_eq!(mode(&other, "PRAGMA journal_mode = WAL"), "wal");
        drop(other);
        restore(&mut conn, &file, &auto_dir(&dir)).unwrap();
        assert_eq!(mode(&conn, "PRAGMA journal_mode"), "delete");
    }

    #[test]
    fn 自動備份失敗就不還原() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        conn.execute("UPDATE notes SET body = '後來的內容'", [])
            .unwrap();
        let before = dump(&conn);
        fs::create_dir_all(auto_dir(&dir).join("auto.partial")).unwrap();
        let error = restore(&mut conn, &file, &auto_dir(&dir)).unwrap_err();
        assert!(matches!(error, RestoreError::AutoBackup(_)), "{error:?}");
        assert_eq!(dump(&conn), before);
    }

    #[test]
    fn 拒絕損毀的備份() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        let content = fs::read(&file).unwrap();

        fs::write(&file, &content[..content.len() / 2]).unwrap();
        let error = assert_rejected(&mut conn, &dir, &file);
        assert!(matches!(error, RestoreError::Damaged(_)), "{error:?}");

        let mut scrambled = content;
        scrambled[4096..8192].fill(0x5a);
        fs::write(&file, scrambled).unwrap();
        let error = assert_rejected(&mut conn, &dir, &file);
        assert!(matches!(error, RestoreError::Damaged(_)), "{error:?}");
    }

    #[test]
    fn 拒絕資料對不上的備份() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        let broken = Connection::open(&file).unwrap();
        broken
            .execute_batch("PRAGMA foreign_keys = OFF; DELETE FROM securities")
            .unwrap();
        drop(broken);
        let error = assert_rejected(&mut conn, &dir, &file);
        assert!(matches!(error, RestoreError::Damaged(_)), "{error:?}");
    }

    #[test]
    fn 拒絕不是股記的檔案() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("其他.db");
        for content in ["", "這是文字檔，不是資料庫。".repeat(100).as_str()] {
            fs::write(&file, content).unwrap();
            let error = assert_rejected(&mut conn, &dir, &file);
            assert!(matches!(error, RestoreError::Unrecognized), "{error:?}");
        }
        fs::remove_file(&file).unwrap();
        // 其他程式的資料庫也可能使用相同的版本編號
        let other = Connection::open(&file).unwrap();
        other.execute_batch("CREATE TABLE t (v TEXT)").unwrap();
        for version in [0, 1, 99, -1] {
            other.pragma_update(None, "user_version", version).unwrap();
            let error = assert_rejected(&mut conn, &dir, &file);
            assert!(matches!(error, RestoreError::Unrecognized), "{error:?}");
        }
    }

    #[test]
    fn 檔案不存在時不會建立() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("不存在.db");
        let error = restore(&mut conn, &file, &auto_dir(&dir)).unwrap_err();
        assert!(matches!(error, RestoreError::Other(_)), "{error:?}");
        assert!(!file.exists());
    }

    #[test]
    fn 拒絕較新版本的備份() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        let newer = Connection::open(&file).unwrap();
        newer.execute_batch(V2).unwrap();
        newer.pragma_update(None, "user_version", 99).unwrap();
        drop(newer);
        let error = assert_rejected(&mut conn, &dir, &file);
        assert!(matches!(error, RestoreError::TooNew), "{error:?}");
    }

    #[test]
    fn 舊版備份還原後自動升級() {
        let dir = TestDir::new();
        let mut conn = sample(&dir);
        let old = dump(&conn);
        let file = dir.path().join("備份.db");
        create(&conn, &file).unwrap();
        let content = fs::read(&file).unwrap();

        let migrations = [migrate::MIGRATIONS, &[V2]].concat();
        let version = migrate::MIGRATIONS.len();
        migrate::apply(&mut conn, version, &migrations).unwrap();
        conn.execute("DELETE FROM extra", []).unwrap();
        restore_with(&mut conn, &file, &auto_dir(&dir), &migrations).unwrap();

        let restored = dump(&conn);
        assert!(
            restored
                .iter()
                .any(|(table, rows)| table == "extra" && rows.len() == 1)
        );
        assert!(old.iter().all(|table| restored.contains(table)));
        let found: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(found, migrations.len() as i64);
        assert_eq!(fs::read(&file).unwrap(), content);
    }
}
