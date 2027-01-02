//! 資料表、migration 與讀寫

// 任務 20 註冊指令之前，這些讀寫只有測試會用到
#[allow(dead_code)]
pub mod accounts;
#[allow(dead_code)]
pub mod check;
#[allow(dead_code)]
pub mod error;
pub mod migrate;
#[allow(dead_code)]
pub mod notes;
#[allow(dead_code)]
pub mod prices;
#[cfg(test)]
mod schema_tests;
#[allow(dead_code)]
pub mod securities;
#[allow(dead_code)]
pub mod settings;
#[cfg(test)]
pub mod test_dir;
mod text_enum;
#[allow(dead_code)]
pub mod transactions;
#[allow(dead_code)]
pub mod watch;

use std::fmt;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;

use crate::backup::BackupError;

const FILE_NAME: &str = "guji.db";
const BACKUP_DIR: &str = "backups";
/// 時間戳記的 SQL：UTC ISO 8601
#[allow(dead_code)]
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Debug)]
pub enum OpenError {
    Io(io::Error),
    Sqlite(rusqlite::Error),
    /// 版本為 0 卻已有資料表，不是股記建立的檔案
    Unrecognized,
    /// 資料庫來自較新的程式
    TooNew {
        found: usize,
        supported: usize,
    },
    /// 升級前備份失敗，尚未升級
    Backup(BackupError),
    /// 升級失敗，已復原。全新安裝時沒有備份
    Migration {
        source: rusqlite::Error,
        backup: Option<PathBuf>,
    },
}

impl fmt::Display for OpenError {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Self::Io(e) => write!(f, "無法存取資料夾：{e}"),
            Self::Sqlite(e) => write!(f, "無法開啟資料庫：{e}"),
            Self::Unrecognized => write!(f, "{FILE_NAME} 不是股記的資料庫，沒有修改任何內容"),
            Self::TooNew { found, supported } => write!(
                f,
                "資料庫版本（{found}）比程式支援的版本（{supported}）新，請更新股記。資料沒有變動"
            ),
            Self::Backup(e) => write!(f, "升級前備份失敗，沒有升級，資料沒有變動：{e}"),
            Self::Migration { source, backup } => {
                write!(f, "升級資料庫失敗，已復原到升級前：{source}")?;
                match backup {
                    Some(path) => write!(f, "。備份位置：{}", path.display()),
                    None => Ok(()),
                }
            }
        }
    }
}

impl std::error::Error for OpenError {}

impl From<io::Error> for OpenError {
    fn from(e: io::Error) -> Self {
        Self::Io(e)
    }
}

impl From<rusqlite::Error> for OpenError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Sqlite(e)
    }
}

/// 程式執行期間共用的資料庫；無法開啟時保留原因，讓畫面說明而不是直接關閉
pub struct Database(Mutex<Result<Connection, String>>);

impl Database {
    pub fn open(data_dir: &Path) -> Self {
        Self(Mutex::new(open(data_dir).map_err(|e| e.to_string())))
    }
}

/// 資料庫無法開啟的原因，正常時為空
#[tauri::command]
pub fn startup_error(database: tauri::State<Database>) -> Option<String> {
    database.0.lock().unwrap().as_ref().err().cloned()
}

/// 開啟資料夾中的資料庫；不存在就建立，版本較舊就先備份再升級
fn open(data_dir: &Path) -> Result<Connection, OpenError> {
    open_with(data_dir, migrate::MIGRATIONS)
}

fn open_with(data_dir: &Path, migrations: &[&str]) -> Result<Connection, OpenError> {
    std::fs::create_dir_all(data_dir)?;
    let mut conn = Connection::open(data_dir.join(FILE_NAME))?;
    migrate::run(&mut conn, migrations, &data_dir.join(BACKUP_DIR))?;
    conn.pragma_update(None, "foreign_keys", true)?;
    Ok(conn)
}

/// 找不到資料時改為固定格式的錯誤
#[allow(dead_code)]
fn found<T>(row: rusqlite::Result<T>) -> error::Result<T> {
    row.map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => error::ApiError::not_found(),
        e => e.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::test_dir::TestDir;
    use super::*;
    use std::fs;

    const V1: &str = "CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('原資料')";
    const V2: &str = "CREATE TABLE t2 (v TEXT); INSERT INTO t2 SELECT v FROM t";

    fn version(conn: &Connection) -> i64 {
        conn.pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap()
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |row| row.get(0)).unwrap()
    }

    fn file(dir: &TestDir) -> Vec<u8> {
        fs::read(dir.path().join(FILE_NAME)).unwrap()
    }

    fn backups(dir: &TestDir) -> Vec<PathBuf> {
        match fs::read_dir(dir.path().join(BACKUP_DIR)) {
            Ok(entries) => entries.map(|entry| entry.unwrap().path()).collect(),
            Err(_) => vec![],
        }
    }

    #[test]
    fn 全新安裝建立資料表與一個預設帳戶且不備份() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        assert_eq!(version(&conn), 1);
        assert_eq!(count(&conn, "SELECT count(*) FROM accounts"), 1);
        assert_eq!(count(&conn, "PRAGMA foreign_keys"), 1);
        assert!(backups(&dir).is_empty());
    }

    #[test]
    fn 重複開啟不重跑也不備份() {
        let dir = TestDir::new();
        let conn = open(dir.path()).unwrap();
        conn.execute("UPDATE accounts SET name = '改過'", [])
            .unwrap();
        drop(conn);
        let before = file(&dir);
        let conn = open(dir.path()).unwrap();
        assert_eq!(version(&conn), 1);
        assert_eq!(
            count(&conn, "SELECT count(*) FROM accounts WHERE name = '改過'"),
            1
        );
        drop(conn);
        assert_eq!(file(&dir), before);
        assert!(backups(&dir).is_empty());
    }

    #[test]
    fn 升級前先備份舊版資料() {
        let dir = TestDir::new();
        open_with(dir.path(), &[V1]).unwrap();
        let conn = open_with(dir.path(), &[V1, V2]).unwrap();
        assert_eq!(version(&conn), 2);
        assert_eq!(count(&conn, "SELECT count(*) FROM t2"), 1);

        let files = backups(&dir);
        assert_eq!(files.len(), 1);
        let copy = Connection::open(&files[0]).unwrap();
        assert_eq!(version(&copy), 1);
        assert_eq!(count(&copy, "SELECT count(*) FROM t WHERE v = '原資料'"), 1);
        assert_eq!(
            count(
                &copy,
                "SELECT count(*) FROM sqlite_master WHERE name = 't2'"
            ),
            0
        );
    }

    #[test]
    fn 備份失敗就不升級() {
        let dir = TestDir::new();
        open_with(dir.path(), &[V1]).unwrap();
        // 備份資料夾的位置被檔案占用
        fs::write(dir.path().join(BACKUP_DIR), "").unwrap();
        let before = file(&dir);
        let error = open_with(dir.path(), &[V1, V2]).unwrap_err();
        assert!(matches!(error, OpenError::Backup(_)));
        assert_eq!(file(&dir), before);
    }

    #[test]
    fn 升級中途失敗時整個復原並告知備份位置() {
        let dir = TestDir::new();
        open_with(dir.path(), &[V1]).unwrap();
        let before = file(&dir);
        let broken = "CREATE TABLE half (v TEXT); DELETE FROM t; INSERT INTO nowhere VALUES (1)";
        let error = open_with(dir.path(), &[V1, V2, broken]).unwrap_err();
        let OpenError::Migration {
            backup: Some(path), ..
        } = &error
        else {
            panic!("{error:?}");
        };
        assert!(path.exists());
        assert!(error.to_string().contains(&path.display().to_string()));
        assert_eq!(file(&dir), before);
    }

    #[test]
    fn 升級反覆失敗只留一份備份() {
        let dir = TestDir::new();
        open_with(dir.path(), &[V1]).unwrap();
        for _ in 0..3 {
            open_with(dir.path(), &[V1, "壞掉的 SQL"]).unwrap_err();
        }
        assert_eq!(backups(&dir).len(), 1);
    }

    #[test]
    fn 全新安裝失敗時不留下半套資料表() {
        let dir = TestDir::new();
        let error = open_with(dir.path(), &[V1, "壞掉的 SQL"]).unwrap_err();
        assert!(matches!(error, OpenError::Migration { backup: None, .. }));
        let conn = Connection::open(dir.path().join(FILE_NAME)).unwrap();
        assert_eq!(version(&conn), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM sqlite_master"), 0);
    }

    #[test]
    fn 升級造成外鍵錯誤時復原() {
        let dir = TestDir::new();
        let v1 = "CREATE TABLE p (id INTEGER PRIMARY KEY);
                  CREATE TABLE c (p_id INTEGER REFERENCES p (id) ON DELETE CASCADE);
                  INSERT INTO p VALUES (1); INSERT INTO c VALUES (1)";
        open_with(dir.path(), &[v1]).unwrap();
        let before = file(&dir);
        let error = open_with(dir.path(), &[v1, "DELETE FROM p"]).unwrap_err();
        assert!(matches!(error, OpenError::Migration { .. }));
        assert_eq!(file(&dir), before);
    }

    #[test]
    fn 版本較新時拒絕開啟且不修改() {
        let dir = TestDir::new();
        open_with(dir.path(), &[V1, V2]).unwrap();
        let before = file(&dir);
        let error = open_with(dir.path(), &[V1]).unwrap_err();
        assert!(matches!(
            error,
            OpenError::TooNew {
                found: 2,
                supported: 1
            }
        ));
        assert_eq!(file(&dir), before);
        assert!(backups(&dir).is_empty());
    }

    #[test]
    fn 不是股記的資料庫時拒絕開啟且不修改() {
        let dir = TestDir::new();
        let conn = Connection::open(dir.path().join(FILE_NAME)).unwrap();
        conn.execute_batch("CREATE TABLE other (v TEXT)").unwrap();
        drop(conn);
        let before = file(&dir);
        assert!(matches!(
            open(dir.path()).unwrap_err(),
            OpenError::Unrecognized
        ));
        assert_eq!(file(&dir), before);
    }
}
