//! 讀寫失敗時傳給前端的固定格式，與 src/api/errors.ts 相同

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ValidationCode {
    Invalid,
    Duplicate,
    NotFound,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ApiError {
    Validation {
        code: ValidationCode,
        message: String,
        /// 對應的輸入欄位，例如 `eventDate`
        field: Option<&'static str>,
    },
    System {
        message: String,
    },
}

pub type Result<T> = std::result::Result<T, ApiError>;

impl ApiError {
    pub fn invalid(field: &'static str, message: &str) -> Self {
        Self::validation(ValidationCode::Invalid, message, Some(field))
    }

    pub fn duplicate(field: &'static str, message: &str) -> Self {
        Self::validation(ValidationCode::Duplicate, message, Some(field))
    }

    pub fn not_found() -> Self {
        Self::validation(ValidationCode::NotFound, "資料不存在，可能已被刪除", None)
    }

    fn validation(code: ValidationCode, message: &str, field: Option<&'static str>) -> Self {
        Self::Validation {
            code,
            message: message.into(),
            field,
        }
    }
}

impl From<rusqlite::Error> for ApiError {
    fn from(e: rusqlite::Error) -> Self {
        Self::System {
            message: e.to_string(),
        }
    }
}

impl From<serde_json::Error> for ApiError {
    fn from(e: serde_json::Error) -> Self {
        Self::System {
            message: e.to_string(),
        }
    }
}
