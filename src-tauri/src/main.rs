#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backup;
mod db;
// 任務 20 註冊指令之前，只有測試會用到
#[allow(dead_code)]
mod market;
mod profile;

use tauri::Manager;

fn main() {
    let mut context = tauri::generate_context!();
    if cfg!(debug_assertions) {
        profile::use_dev(context.config_mut());
    }

    tauri::Builder::default()
        // 必須最先註冊，第二個程式才會在做任何事之前結束
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            app.manage(db::Database::open(&app.path().app_data_dir()?));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![db::startup_error])
        .run(context)
        .expect("股記無法啟動");
}
