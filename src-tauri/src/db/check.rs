//! 寫入前的格式檢查，規則與 src/api/mock/validate.ts 相同

use super::error::{ApiError, Result};

/// 不帶正負號與千分位的十進位數字
pub fn decimal(value: &str, field: &'static str) -> Result<()> {
    let (integer, fraction) = match value.split_once('.') {
        Some((integer, fraction)) => (integer, Some(fraction)),
        None => (value, None),
    };
    let is_valid = is_digits(integer)
        && (integer == "0" || !integer.starts_with('0'))
        && fraction.is_none_or(is_digits);
    if is_valid {
        Ok(())
    } else {
        Err(ApiError::invalid(field, "請輸入數字，且不可為負數"))
    }
}

/// 大於 0
pub fn positive(value: &str, field: &'static str) -> Result<()> {
    decimal(value, field)?;
    if value.bytes().all(|b| matches!(b, b'0' | b'.')) {
        Err(ApiError::invalid(field, "必須大於 0"))
    } else {
        Ok(())
    }
}

/// `YYYY-MM-DD`，且確實有這一天
pub fn date(value: &str, field: &'static str) -> Result<()> {
    if is_date(value) {
        Ok(())
    } else {
        Err(ApiError::invalid(field, "日期不正確"))
    }
}

pub fn required(value: &str, field: &'static str) -> Result<()> {
    if value.trim().is_empty() {
        Err(ApiError::invalid(field, "此欄位必填"))
    } else {
        Ok(())
    }
}

pub fn optional(
    check: fn(&str, &'static str) -> Result<()>,
    value: Option<&str>,
    field: &'static str,
) -> Result<()> {
    value.map_or(Ok(()), |value| check(value, field))
}

fn is_digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit())
}

fn is_date(value: &str) -> bool {
    let parts: Vec<&str> = value.split('-').collect();
    let [year, month, day] = parts[..] else {
        return false;
    };
    if (year.len(), month.len(), day.len()) != (4, 2, 2) || !parts.iter().all(|p| is_digits(p)) {
        return false;
    }
    let number = |text: &str| text.parse::<u32>().unwrap_or(0);
    let year = number(year);
    let is_leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match number(month) {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap => 29,
        2 => 28,
        _ => 0,
    };
    (1..=days).contains(&number(day))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 十進位數字() {
        for value in ["0", "0.6", "580.5", "1000", "0.001425", "100.50"] {
            assert!(decimal(value, "amount").is_ok(), "{value}");
        }
        for value in [
            "", "-1", "+1", "1,000", "01", ".5", "5.", "1.2.3", "1e3", " 1", "１", "NaN",
        ] {
            assert!(decimal(value, "amount").is_err(), "{value}");
        }
    }

    #[test]
    fn 大於零() {
        for value in ["0.01", "10", "580.5"] {
            assert!(positive(value, "targetPrice").is_ok(), "{value}");
        }
        for value in ["0", "0.00", "-1", ""] {
            assert!(positive(value, "targetPrice").is_err(), "{value}");
        }
    }

    #[test]
    fn 日期() {
        for value in ["2026-12-31", "2028-02-29", "2000-02-29"] {
            assert!(date(value, "eventDate").is_ok(), "{value}");
        }
        for value in [
            "",
            "2026-02-29",
            "2100-02-29",
            "2026-02-30",
            "2026-04-31",
            "2026-13-01",
            "2026-00-10",
            "2026-01-00",
            "2026-1-05",
            "2026/01/05",
            "2026-01-05T00:00:00Z",
            "-026-01-05",
        ] {
            assert!(date(value, "eventDate").is_err(), "{value}");
        }
    }
}
