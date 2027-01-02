//! 解析官方資料。任何一筆無法辨識就整份不採用，避免寫入錯誤的價格

use serde::Deserialize;

use crate::db::check;
use crate::db::prices::{Quote, Snapshot};

/// 有收盤價的股票少於此數視為資料不完整。實際上市約 1,370 檔、上櫃約 990 檔
const MIN_PRICED: usize = 500;

const CHANGED: &str = "資料格式已改變";
const INCOMPLETE: &str = "資料不完整";

/// 前者為上市的欄位名稱，後者為上櫃
#[derive(Deserialize)]
struct Row {
    #[serde(rename = "Date")]
    date: String,
    #[serde(rename = "Code", alias = "SecuritiesCompanyCode")]
    symbol: String,
    #[serde(rename = "Name", alias = "CompanyName")]
    name: String,
    #[serde(rename = "ClosingPrice", alias = "Close")]
    close: String,
}

pub fn parse(body: &[u8]) -> Result<Snapshot, &'static str> {
    let rows: Vec<Row> =
        serde_json::from_slice(body).map_err(|e| if e.is_eof() { INCOMPLETE } else { CHANGED })?;
    let first = rows.first().ok_or(INCOMPLETE)?;
    let roc_date = first.date.clone();
    let date = to_iso(&roc_date).ok_or(CHANGED)?;

    let mut quotes = Vec::with_capacity(rows.len());
    for row in rows {
        let (symbol, name) = (row.symbol.trim(), row.name.trim());
        if row.date != roc_date || symbol.is_empty() || name.is_empty() {
            return Err(CHANGED);
        }
        quotes.push(Quote {
            symbol: symbol.into(),
            name: name.into(),
            close: to_close(row.close.trim())?,
        });
    }
    if quotes.iter().filter(|quote| quote.close.is_some()).count() < MIN_PRICED {
        return Err(INCOMPLETE);
    }
    Ok(Snapshot { date, quotes })
}

/// 民國年 `1151231` 轉為 `2026-12-31`
fn to_iso(text: &str) -> Option<String> {
    if text.len() != 7 || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let year = text[..3].parse::<u32>().ok()? + 1911;
    let date = format!("{year}-{}-{}", &text[3..5], &text[5..]);
    check::date(&date, "date").ok()?;
    Some(date)
}

/// 沒有成交時上市為空白、上櫃為 `----`
fn to_close(text: &str) -> Result<Option<String>, &'static str> {
    if text.bytes().all(|b| b == b'-') {
        return Ok(None);
    }
    check::decimal(text, "close").map_err(|_| CHANGED)?;
    let close = match text.split_once('.') {
        Some(_) => text.trim_end_matches('0').trim_end_matches('.'),
        None => text,
    };
    Ok((close != "0").then(|| close.into()))
}

/// 編造的上市資料
#[cfg(test)]
pub fn sample(count: usize) -> Vec<u8> {
    serde_json::to_vec(&tests::rows(count)).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    pub fn rows(count: usize) -> Vec<Value> {
        (0..count)
            .map(|n| {
                json!({
                    "Date": "1151231", "Code": format!("T{n:04}"), "Name": format!("測試{n}"),
                    "ClosingPrice": "12.50", "Change": "0.10",
                })
            })
            .collect()
    }

    fn parse_rows(rows: &[Value]) -> Result<Snapshot, &'static str> {
        parse(&serde_json::to_vec(rows).unwrap())
    }

    /// 改掉其中一筆的一個欄位
    fn parse_changed(field: &str, value: Value) -> Result<Snapshot, &'static str> {
        let mut rows = rows(600);
        rows[300][field] = value;
        parse_rows(&rows)
    }

    #[test]
    fn 上市與上櫃格式() {
        let twse = parse_rows(&rows(600)).unwrap();
        assert_eq!(twse.date, "2026-12-31");
        assert_eq!(twse.quotes.len(), 600);
        assert_eq!(
            twse.quotes[1],
            Quote {
                symbol: "T0001".into(),
                name: "測試1".into(),
                close: Some("12.5".into()),
            }
        );

        let tpex: Vec<Value> = rows(600)
            .iter()
            .map(|row| {
                json!({
                    "Date": row["Date"], "SecuritiesCompanyCode": row["Code"],
                    "CompanyName": row["Name"], "Close": row["ClosingPrice"],
                })
            })
            .collect();
        assert_eq!(parse_rows(&tpex), Ok(twse));
    }

    #[test]
    fn 民國日期() {
        assert_eq!(to_iso("1151231").as_deref(), Some("2026-12-31"));
        assert_eq!(to_iso("1170229").as_deref(), Some("2028-02-29"));
        for text in ["", "1150229", "20261231", "115/12/31", "991231", "115123日"] {
            assert_eq!(to_iso(text), None, "{text}");
        }
    }

    #[test]
    fn 沒有收盤價時不當成零() {
        for text in ["", "--", "----", "0", "0.00"] {
            let snapshot = parse_changed("ClosingPrice", json!(text)).unwrap();
            assert_eq!(snapshot.quotes[300].close, None, "{text}");
        }
    }

    #[test]
    fn 收盤價去除多餘的零() {
        for (text, expected) in [("100.00", "100"), ("100", "100"), ("0.90", "0.9")] {
            assert_eq!(to_close(text), Ok(Some(expected.into())));
        }
    }

    #[test]
    fn 有一筆無法辨識就整份不採用() {
        for (field, value) in [
            ("ClosingPrice", json!("1,085.00")),
            ("ClosingPrice", json!("-5.00")),
            ("ClosingPrice", json!("除權")),
            ("ClosingPrice", json!(12.5)),
            ("ClosingPrice", Value::Null),
            ("Date", json!("1151230")),
            ("Code", json!("")),
            ("Name", json!(" ")),
        ] {
            assert_eq!(parse_changed(field, value.clone()), Err(CHANGED), "{value}");
        }
        let mut missing = rows(600);
        missing[300].as_object_mut().unwrap().remove("ClosingPrice");
        assert_eq!(parse_rows(&missing), Err(CHANGED));
        assert_eq!(parse(b"{}"), Err(CHANGED));
    }

    #[test]
    fn 資料不完整() {
        let body = sample(600);
        assert_eq!(parse(&body[..body.len() / 2]), Err(INCOMPLETE));
        assert_eq!(parse(b""), Err(INCOMPLETE));
        assert_eq!(parse(b"[]"), Err(INCOMPLETE));
        assert_eq!(parse_rows(&rows(499)), Err(INCOMPLETE));

        let mut no_price = rows(600);
        for row in &mut no_price {
            row["ClosingPrice"] = json!("");
        }
        assert_eq!(parse_rows(&no_price), Err(INCOMPLETE));
    }
}
