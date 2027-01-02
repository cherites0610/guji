//! 備份與還原

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};

// 任務 20 註冊指令之前，只有測試會用到
#[allow(dead_code)]
mod manual;

/// 自動備份保留的份數
const KEEP: usize = 10;
const PREFIX: &str = "auto-";
const EXTENSION: &str = ".db";

#[derive(Debug)]
pub enum BackupError {
    Io(io::Error),
    Sqlite(rusqlite::Error),
    /// 備份檔寫完後檢查不通過
    Damaged(String),
    /// 其他程式正在使用檔案
    Busy,
}

impl fmt::Display for BackupError {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Self::Io(e) => write!(f, "{e}"),
            Self::Sqlite(e) => write!(f, "{e}"),
            Self::Damaged(reason) => write!(f, "備份檔檢查不通過：{reason}"),
            Self::Busy => write!(f, "檔案正在使用中，請稍後再試"),
        }
    }
}

impl std::error::Error for BackupError {}

impl From<io::Error> for BackupError {
    fn from(e: io::Error) -> Self {
        Self::Io(e)
    }
}

impl From<rusqlite::Error> for BackupError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Sqlite(e)
    }
}

/// 升級或還原前的自動備份。確認備份檔可用後，才刪除超出份數的舊備份。
/// 已有內容相同的備份時只留新的這份，升級反覆失敗才不會把較舊的備份擠掉
pub fn create_auto(conn: &Connection, dir: &Path) -> Result<PathBuf, BackupError> {
    create_auto_keeping(conn, dir, None)
}

/// `keep` 不會被刪除，用來保護正要還原的備份
fn create_auto_keeping(
    conn: &Connection,
    dir: &Path,
    keep: Option<&Path>,
) -> Result<PathBuf, BackupError> {
    fs::create_dir_all(dir)?;
    // 完成前使用另一個檔名，中斷時不會留下看似正常的備份
    let partial = dir.join("auto.partial");
    let result = write_verified(conn, &partial).and_then(|()| {
        let same = find_same(dir, &partial, keep)?;
        let target = unused_path(conn, dir)?;
        fs::rename(&partial, &target)?;
        if let Some(old) = same {
            let _ = fs::remove_file(old);
        }
        Ok(target)
    });
    match result {
        Ok(target) => {
            prune(dir, &target, keep);
            Ok(target)
        }
        Err(e) => {
            let _ = fs::remove_file(&partial);
            Err(e)
        }
    }
}

fn write_verified(conn: &Connection, path: &Path) -> Result<(), BackupError> {
    if path.exists() {
        fs::remove_file(path)?;
    }
    let mut copy = Connection::open(path)?;
    copy_all(conn, &mut copy)?;
    // 來源可能使用 WAL，改回單一檔案
    copy.query_row("PRAGMA journal_mode = DELETE", [], |_| Ok(()))?;
    copy.close().map_err(|(_, e)| e)?;

    let copy = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let report: String = copy.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    if report == "ok" {
        Ok(())
    } else {
        Err(BackupError::Damaged(report))
    }
}

/// 一次複製完，鎖住時等到連線的逾時為止
fn copy_all(from: &Connection, to: &mut Connection) -> Result<(), BackupError> {
    match Backup::new(from, to)?.step(-1)? {
        StepResult::Done => Ok(()),
        _ => Err(BackupError::Busy),
    }
}

/// 檔名含 UTC 時間，依檔名排序就是依時間排序
fn unused_path(conn: &Connection, dir: &Path) -> Result<PathBuf, BackupError> {
    let time: String = conn.query_row(
        "SELECT replace(strftime('%Y%m%d-%H%M%f', 'now'), '.', '')",
        [],
        |row| row.get(0),
    )?;
    let path = (0..)
        .map(|n| dir.join(format!("{PREFIX}{time}-{n:03}{EXTENSION}")))
        .find(|path| !path.exists())
        .expect("編號不會用完");
    Ok(path)
}

/// 排除 `keep`，才找得到其他內容相同的備份
fn find_same(dir: &Path, file: &Path, keep: Option<&Path>) -> io::Result<Option<PathBuf>> {
    let content = fs::read(file)?;
    Ok(auto_backups(dir)?
        .into_iter()
        .filter(|path| !is_same_file(path, keep))
        .find(|path| fs::read(path).is_ok_and(|other| other == content)))
}

fn auto_backups(dir: &Path) -> io::Result<Vec<PathBuf>> {
    Ok(fs::read_dir(dir)?
        .filter_map(|entry| Some(entry.ok()?.path()))
        .filter(|path| is_auto(path))
        .collect())
}

/// 刪不掉舊備份時不影響這次的結果，下次會再試
fn prune(dir: &Path, newest: &Path, keep: Option<&Path>) {
    let Ok(mut old) = auto_backups(dir) else {
        return;
    };
    old.retain(|path| path != newest);
    old.sort();
    let extra = (old.len() + 1).saturating_sub(KEEP);
    for path in old[..extra].iter().filter(|old| !is_same_file(old, keep)) {
        let _ = fs::remove_file(path);
    }
}

fn is_same_file(path: &Path, other: Option<&Path>) -> bool {
    other.is_some_and(
        |other| match (fs::canonicalize(path), fs::canonicalize(other)) {
            (Ok(path), Ok(other)) => path == other,
            _ => false,
        },
    )
}

fn is_auto(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with(PREFIX) && name.ends_with(EXTENSION))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_dir::TestDir;

    fn sample() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('資料')")
            .unwrap();
        conn
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn 備份檔內容與原資料相同() {
        let dir = TestDir::new();
        let path = create_auto(&sample(), dir.path()).unwrap();
        let copy = Connection::open(path).unwrap();
        let value: String = copy
            .query_row("SELECT v FROM t", [], |row| row.get(0))
            .unwrap();
        assert_eq!(value, "資料");
    }

    #[test]
    fn 只保留最近十份且不動其他檔案() {
        let dir = TestDir::new();
        fs::write(dir.path().join("我的備份.db"), "手動").unwrap();
        let conn = sample();
        let created: Vec<String> = (0..12)
            .map(|n| {
                conn.execute("INSERT INTO t VALUES (?1)", [n]).unwrap();
                let path = create_auto(&conn, dir.path()).unwrap();
                path.file_name().unwrap().to_str().unwrap().to_owned()
            })
            .collect();
        let mut expected = created[2..].to_vec();
        expected.push("我的備份.db".into());
        assert_eq!(names(dir.path()), expected);
    }

    #[test]
    fn 內容相同時只留最新的一份() {
        let dir = TestDir::new();
        let conn = sample();
        create_auto(&conn, dir.path()).unwrap();
        let latest = create_auto(&conn, dir.path()).unwrap();
        assert!(latest.exists());
        assert_eq!(names(dir.path()).len(), 1);
        conn.execute("INSERT INTO t VALUES ('新資料')", []).unwrap();
        create_auto(&conn, dir.path()).unwrap();
        assert_eq!(names(dir.path()).len(), 2);
    }

    #[test]
    fn 電腦時間倒退時仍保留剛產生的備份() {
        let dir = TestDir::new();
        for n in 0..10 {
            let name = format!("auto-99990101-00000000{n}-000.db");
            fs::write(dir.path().join(name), "").unwrap();
        }
        let path = create_auto(&sample(), dir.path()).unwrap();
        assert!(path.exists());
        assert_eq!(names(dir.path()).len(), 10);
    }

    #[test]
    fn 備份失敗時不刪除舊備份() {
        let dir = TestDir::new();
        for n in 0..12 {
            fs::write(dir.path().join(format!("auto-2026010{n:02}.db")), "").unwrap();
        }
        // 同名資料夾擋住暫存檔，模擬無法寫入
        fs::create_dir(dir.path().join("auto.partial")).unwrap();
        let before = names(dir.path());
        assert!(create_auto(&sample(), dir.path()).is_err());
        assert_eq!(names(dir.path()), before);
    }
}
