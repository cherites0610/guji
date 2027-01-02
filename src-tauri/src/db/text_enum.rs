/// 資料庫與 JSON 都存同一段文字的列舉
macro_rules! text_enum {
    ($name:ident { $($variant:ident = $text:literal),+ $(,)? }) => {
        #[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
        pub enum $name {
            $(#[serde(rename = $text)] $variant,)+
        }

        impl rusqlite::ToSql for $name {
            fn to_sql(&self, target: rusqlite::types::Assign) -> rusqlite::Result<()> {
                let text = match self {
                    $(Self::$variant => $text,)+
                };
                text.to_sql(target)
            }
        }

        impl rusqlite::types::FromSql for $name {
            fn column_result(
                value: rusqlite::types::ValueRef<'_>,
            ) -> rusqlite::types::FromSqlResult<Self> {
                match value.as_str()? {
                    $($text => Ok(Self::$variant),)+
                    other => Err(rusqlite::types::FromSqlError::Other(
                        format!("無法辨識「{other}」").into(),
                    )),
                }
            }
        }
    };
}

pub(super) use text_enum;
