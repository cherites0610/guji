//! 下載證交所與櫃買中心的每日收盤價，寫入由 `db::prices` 負責

mod parse;

use std::thread;
use std::time::Duration;

use ureq::Agent;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

use crate::db::prices::Snapshot;
use crate::db::securities::Market;

/// 兩個市場的下載結果，失敗時為可直接顯示的原因
pub type Downloads = Vec<(Market, Result<Snapshot, String>)>;

const TIMEOUT: Duration = Duration::from_secs(60);

struct Source {
    market: Market,
    name: &'static str,
    url: &'static str,
}

const SOURCES: [Source; 2] = [
    Source {
        market: Market::Twse,
        name: "臺灣證券交易所",
        url: "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
    },
    Source {
        market: Market::Tpex,
        name: "證券櫃檯買賣中心",
        url: "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes",
    },
];

/// 同時下載兩個市場，互不影響。需要數秒，呼叫時不可鎖住資料庫
pub fn download() -> Downloads {
    let agent = agent();
    download_with(|url| get(&agent, url))
}

fn download_with(get: impl Fn(&str) -> Result<Vec<u8>, String> + Sync) -> Downloads {
    thread::scope(|scope| {
        SOURCES
            .iter()
            .map(|source| {
                let get = &get;
                (source, scope.spawn(move || get(source.url)))
            })
            .collect::<Vec<_>>()
            .into_iter()
            .map(|(Source { market, name, .. }, handle)| {
                let result = handle
                    .join()
                    .unwrap_or_else(|_| Err("程式發生錯誤".into()))
                    .map_err(|e| format!("無法從{name}下載：{e}"))
                    .and_then(|body| {
                        parse::parse(&body).map_err(|e| format!("{name}的{e}，沒有更新"))
                    });
                (*market, result)
            })
            .collect()
    })
}

fn agent() -> Agent {
    let tls = TlsConfig::builder()
        .provider(TlsProvider::NativeTls)
        .root_certs(RootCerts::PlatformVerifier)
        .build();
    Agent::config_builder()
        .https_only(true)
        .timeout_global(Some(TIMEOUT))
        .tls_config(tls)
        .build()
        .new_agent()
}

fn get(agent: &Agent, url: &str) -> Result<Vec<u8>, String> {
    agent
        .get(url)
        .call()
        .and_then(|mut response| response.body_mut().read_to_vec())
        .map_err(|e| match e {
            ureq::Error::StatusCode(code) => format!("伺服器回應錯誤（{code}）"),
            ureq::Error::Timeout(_) => "連線逾時".into(),
            e => format!("連線失敗（{e}）"),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 一個市場失敗不影響另一個() {
        for (failed, working) in [(0, 1), (1, 0)] {
            let results = download_with(|url| {
                if url == SOURCES[failed].url {
                    Err("逾時".into())
                } else {
                    Ok(parse::sample(600))
                }
            });
            assert_eq!(results[failed].0, SOURCES[failed].market);
            assert_eq!(
                results[failed].1,
                Err(format!("無法從{}下載：逾時", SOURCES[failed].name))
            );
            assert_eq!(results[working].1.as_ref().unwrap().quotes.len(), 600);
        }
    }

    #[test]
    fn 內容無法辨識時說明來源() {
        let results = download_with(|_| Ok(b"<html>".to_vec()));
        assert_eq!(
            results[0].1,
            Err("臺灣證券交易所的資料格式已改變，沒有更新".into())
        );
    }

    /// 確認官方格式沒有改變：`cargo test -- --ignored 連線`
    #[test]
    #[ignore = "需要連線"]
    fn 連線下載官方資料() {
        for (market, result) in download() {
            let snapshot = result.unwrap_or_else(|e| panic!("{market:?}：{e}"));
            println!("{market:?} {} {}", snapshot.date, snapshot.quotes.len());
        }
    }
}
