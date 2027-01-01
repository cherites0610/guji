//! 正式版與開發版的識別碼。識別碼決定資料位置，發布後不可更改（docs/app-data.md）

use tauri::Config;

const DEV_IDENTIFIER: &str = "io.github.cherites0610.guji.dev";

/// 改用開發版識別碼，資料位置、單一視窗鎖定與正式版分開
pub fn use_dev(config: &mut Config) {
    config.identifier = DEV_IDENTIFIER.into();
    for window in &mut config.app.windows {
        window.title.push_str("（開發版）");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config() -> Config {
        serde_json::from_str(include_str!("../tauri.conf.json")).unwrap()
    }

    #[test]
    fn 正式版使用正式識別碼() {
        let config = config();
        assert_eq!(config.identifier, "io.github.cherites0610.guji");
        assert_eq!(config.app.windows[0].title, "股記");
    }

    #[test]
    fn 開發版識別碼與標題和正式版不同() {
        let mut config = config();
        use_dev(&mut config);
        assert_eq!(config.identifier, "io.github.cherites0610.guji.dev");
        assert_eq!(config.app.windows[0].title, "股記（開發版）");
    }
}
