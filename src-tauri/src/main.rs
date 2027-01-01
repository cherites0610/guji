#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rusqlite::{Connection, OptionalExtension};
use std::sync::Mutex;
use tauri::{Manager, State};

struct Db(Mutex<Connection>);

fn init(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch("CREATE TABLE IF NOT EXISTS note (id INTEGER PRIMARY KEY, body TEXT NOT NULL)")
}

fn read(conn: &Connection) -> rusqlite::Result<String> {
    let body = conn
        .query_row("SELECT body FROM note WHERE id = 1", [], |row| row.get(0))
        .optional()?;
    Ok(body.unwrap_or_default())
}

fn write(conn: &Connection, body: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO note (id, body) VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET body = ?1",
        [body],
    )?;
    Ok(())
}

#[tauri::command]
fn load_note(db: State<Db>) -> Result<String, String> {
    read(&db.0.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_note(db: State<Db>, body: String) -> Result<(), String> {
    write(&db.0.lock().unwrap(), &body).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = Connection::open(dir.join("spike.db"))?;
            init(&conn)?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_note, save_note])
        .run(tauri::generate_context!())
        .expect("股記試驗無法啟動");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 筆記存取一致() {
        let conn = Connection::open_in_memory().unwrap();
        init(&conn).unwrap();
        assert_eq!(read(&conn).unwrap(), "");
        write(&conn, "舊").unwrap();
        write(&conn, "但**拉高了。**剩下 📈\n\n- 項目").unwrap();
        assert_eq!(read(&conn).unwrap(), "但**拉高了。**剩下 📈\n\n- 項目");
    }
}
