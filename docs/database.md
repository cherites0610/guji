# 資料表設計

狀態：草案。範圍為 v0.1，後續版本的資料表列在文末，屆時以 migration 新增。

## 關聯

`||` 代表必須連結，`|o` 代表可以不連結。圖中省略 `is_active` 與建立、更新時間；完整定義以下方 Schema 為準。

```mermaid
erDiagram
  accounts ||--o{ transactions : "記帳"
  securities ||--o{ transactions : "交易"
  securities ||--o{ daily_prices : "收盤價"
  securities ||--o{ watch_entries : "觀察"
  securities |o--o{ notes : "筆記"
  transactions |o--o{ notes : "理由與檢討"
  notes ||--o{ note_tags : "標記"
  tags ||--o{ note_tags : "標記"

  daily_prices {
    INTEGER security_id PK, FK "股票"
    TEXT date PK "日期"
    TEXT close "收盤價"
    TEXT source "官方或手動"
  }

  securities {
    INTEGER id PK
    TEXT market "上市或上櫃"
    TEXT symbol "代號"
    TEXT name "名稱"
    TEXT type "股票或 ETF"
    TEXT currency "幣別"
  }

  watch_entries {
    INTEGER id PK
    INTEGER security_id FK "股票"
    TEXT added_date "加入日"
    TEXT reason "加入原因"
    TEXT price_at_add "加入時股價"
    TEXT target_price "目標價"
    TEXT next_review_date "下次檢視日"
    TEXT ended_date "結束日，空值為進行中"
  }

  accounts {
    INTEGER id PK
    TEXT name UK "名稱"
    TEXT fee_rate "手續費率"
    TEXT fee_discount "手續費折扣"
    TEXT min_fee "整股最低手續費"
    TEXT min_fee_odd "零股最低手續費"
  }

  transactions {
    INTEGER id PK
    INTEGER account_id FK "帳戶"
    INTEGER security_id FK "股票"
    TEXT type "7 種類型"
    TEXT event_date "日期"
    INTEGER seq "同日順序"
    INTEGER shares_delta "股數增減"
    TEXT price "成交單價"
    TEXT amount "金額"
    TEXT fee "手續費"
    TEXT tax "證交稅"
    TEXT nhi_premium "補充保費"
    TEXT per_share "每股股利"
    TEXT pay_date "發放日"
  }

  notes {
    INTEGER id PK
    INTEGER security_id FK "股票，可空"
    INTEGER transaction_id FK "交易，可空"
    TEXT type "4 種類型"
    TEXT title "標題"
    TEXT body "Markdown"
    TEXT note_date "日期"
  }

  tags {
    INTEGER id PK
    TEXT name UK "名稱"
  }

  note_tags {
    INTEGER note_id PK, FK "筆記"
    INTEGER tag_id PK, FK "標籤"
  }

  settings {
    TEXT key PK
    TEXT value "JSON"
  }
```

## 共通規則

| 項目 | 規則 |
|---|---|
| 金額、價格、費率 | 以 `TEXT` 存十進位字串，例如 `"580.5"`，用 `decimal.js` 計算，不經過浮點數 |
| 股數 | `INTEGER`，單位為股（一張 = 1000） |
| 日期 | `TEXT`，`YYYY-MM-DD`，台灣日期 |
| 時間戳記 | `TEXT`，UTC ISO 8601 |
| 資料庫版本 | `PRAGMA user_version`，升級流程見 [app-data.md](app-data.md) |
| 外鍵 | 每次連線都要執行 `PRAGMA foreign_keys = ON` |

資料庫只擋結構性錯誤；十進位格式、日期格式、賣超等由程式在寫入前檢查。

## Schema

```sql
-- 券商帳戶。v0.1 只使用一個預設帳戶，v0.5 開放多帳戶
CREATE TABLE accounts (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  currency      TEXT NOT NULL DEFAULT 'TWD',
  fee_rate      TEXT NOT NULL DEFAULT '0.001425',
  fee_discount  TEXT NOT NULL DEFAULT '1',   -- 6 折為 0.6
  min_fee       TEXT NOT NULL DEFAULT '20',  -- 整股最低手續費
  min_fee_odd   TEXT NOT NULL DEFAULT '1',   -- 零股最低手續費
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
) STRICT;

-- 股票與 ETF 基本資料
CREATE TABLE securities (
  id          INTEGER PRIMARY KEY,
  market      TEXT NOT NULL,                 -- TWSE 上市、TPEX 上櫃
  symbol      TEXT NOT NULL,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,                 -- stock、etf、bond_etf，用來試算證交稅
  currency    TEXT NOT NULL DEFAULT 'TWD',
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  updated_at  TEXT NOT NULL,
  UNIQUE (market, symbol)
) STRICT;

-- 所有會影響股數、成本或股利的事件
CREATE TABLE transactions (
  id            INTEGER PRIMARY KEY,
  account_id    INTEGER NOT NULL REFERENCES accounts (id) ON DELETE RESTRICT,
  security_id   INTEGER NOT NULL REFERENCES securities (id) ON DELETE RESTRICT,
  type          TEXT NOT NULL,
  event_date    TEXT NOT NULL,
  seq           INTEGER NOT NULL DEFAULT 0,  -- 同一天內的順序
  shares_delta  INTEGER NOT NULL,            -- 股數增減，賣出為負
  price         TEXT,                        -- 成交單價，只有買賣才有
  amount        TEXT NOT NULL DEFAULT '0',   -- 未扣費用的金額，不帶負號
  fee           TEXT NOT NULL DEFAULT '0',   -- 手續費或股利匯費
  tax           TEXT NOT NULL DEFAULT '0',   -- 證交稅
  nhi_premium   TEXT NOT NULL DEFAULT '0',   -- 股利的二代健保補充保費
  per_share     TEXT,                        -- 每股股利或換股比例，僅供參考
  pay_date      TEXT,                        -- 股利發放日
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  CHECK (
    (type IN ('opening', 'buy')    AND shares_delta > 0) OR
    (type = 'sell'                 AND shares_delta < 0) OR
    (type = 'cash_dividend'        AND shares_delta = 0) OR
    (type = 'stock_dividend'       AND shares_delta >= 0) OR
    (type = 'split'                AND shares_delta <> 0) OR
    (type = 'capital_reduction'    AND shares_delta < 0)
  ),
  CHECK ((type IN ('buy', 'sell')) = (price IS NOT NULL))
) STRICT;

CREATE INDEX idx_transactions_replay
  ON transactions (security_id, account_id, event_date, seq, id);

-- 同一帳戶的同一檔股票只能有一筆期初庫存
CREATE UNIQUE INDEX idx_transactions_opening
  ON transactions (account_id, security_id) WHERE type = 'opening';

-- 每日收盤價，保存全市場，一年約 60 萬筆
CREATE TABLE daily_prices (
  security_id  INTEGER NOT NULL REFERENCES securities (id) ON DELETE CASCADE,
  date         TEXT NOT NULL,
  close        TEXT NOT NULL,
  source       TEXT NOT NULL CHECK (source IN ('official', 'manual')),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (security_id, date)
) STRICT, WITHOUT ROWID;

-- 筆記。security_id 為空代表不屬於任何個股，例如大盤看法
CREATE TABLE notes (
  id              INTEGER PRIMARY KEY,
  security_id     INTEGER REFERENCES securities (id) ON DELETE RESTRICT,
  transaction_id  INTEGER REFERENCES transactions (id) ON DELETE SET NULL,
  type            TEXT NOT NULL DEFAULT 'general'
                  CHECK (type IN ('research', 'buy_reason', 'sell_review', 'general')),
  title           TEXT NOT NULL DEFAULT '',
  body            TEXT NOT NULL,             -- Markdown
  note_date       TEXT NOT NULL,             -- 時間軸上的日期，可補登
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK (transaction_id IS NULL OR security_id IS NOT NULL)
) STRICT;

CREATE INDEX idx_notes_security ON notes (security_id, note_date);
CREATE INDEX idx_notes_transaction ON notes (transaction_id);

CREATE TABLE tags (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE COLLATE NOCASE
) STRICT;

CREATE TABLE note_tags (
  note_id  INTEGER NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (note_id, tag_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_note_tags_tag ON note_tags (tag_id);

-- 觀察紀錄。同一檔可多次觀察，但同時只能有一筆進行中
CREATE TABLE watch_entries (
  id                INTEGER PRIMARY KEY,
  security_id       INTEGER NOT NULL REFERENCES securities (id) ON DELETE RESTRICT,
  added_date        TEXT NOT NULL,
  reason            TEXT NOT NULL DEFAULT '',
  price_at_add      TEXT,                    -- 加入時股價
  target_price      TEXT,
  next_review_date  TEXT,
  ended_date        TEXT,                    -- 空值代表進行中
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_watch_entries_active
  ON watch_entries (security_id) WHERE ended_date IS NULL;

CREATE TABLE settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL                       -- JSON
) STRICT, WITHOUT ROWID;
```

## 交易類型與計算

以「帳戶 + 股票」為單位，依 `event_date`、`seq`、`id` 的順序重播所有事件，得出股數、成本與損益。

| 類型 | `amount` 的意義 | 成本 | 損益 |
|---|---|---|---|
| `opening` 期初庫存 | 總成本（已含費用） | 加上 `amount` | — |
| `buy` 買進 | 成交金額 | 加上 `amount + fee` | — |
| `sell` 賣出 | 成交金額 | 減去均價 × 賣出股數 | 已實現：`amount - fee - tax - 減去的成本` |
| `cash_dividend` 現金股利 | 股利總額 | 不變 | 累計股利：`amount - fee - nhi_premium` |
| `stock_dividend` 股票股利 | 不足一股折發的現金，沒有則為 0 | 不變 | 累計股利：`amount - fee - nhi_premium` |
| `split` 分割、反分割 | 不足一股折發的現金，沒有則為 0 | 減去 `amount` | 見下方 |
| `capital_reduction` 減資 | 退還的現金；彌補虧損則為 0 | 減去 `amount` | 見下方 |

- **均價** = 成本 ÷ 股數，計算中不先四捨五入，只在顯示時處理。
- **全部賣出時**，直接扣除剩餘的全部成本，避免留下零頭。
- **分割或減資退還的現金超過成本時**，成本歸零，超出部分列為已實現損益。
- **分割或減資後沒有股數時**，剩餘成本扣掉退還的現金後，列為已實現損失。
- **現金股利不降低成本**，畫面另外提供含息損益。
- **現金增資認購**記為 `buy`，手續費填 0。
- **賣超檢查**：重播途中任何一刻的股數都不得小於 0。修改或刪除舊交易時也要檢查，不通過就整筆拒絕。
- **沒有庫存時**不能分割或配股，避免刪除舊交易後憑空產生股數。
- **期初庫存**必須是該帳戶該股票的第一筆事件。

### 日期

| 類型 | `event_date` |
|---|---|
| 買賣 | 成交日 |
| 股利 | 除權息日，實際入帳日另存 `pay_date` |
| 分割、減資 | 恢復買賣日 |

除權息、分割當天股價就會調整，股數必須同步變動，未實現損益才不會失真。同一天有公司行動與買賣時，公司行動排在前面。年度股利統計以 `pay_date` 為準，沒填則用 `event_date`。

### 範例

| 事件 | `shares_delta` | `amount` | `fee` | `tax` | 股數 | 成本 | 均價 |
|---|---|---|---|---|---|---|---|
| 買進 1000 股 @ 50 | 1000 | 50000 | 71 | 0 | 1000 | 50071 | 50.071 |
| 配股 100 股 | 100 | 0 | 0 | 0 | 1100 | 50071 | 45.519… |
| 賣出 1100 股 @ 55 | -1100 | 60500 | 86 | 181 | 0 | 0 | — |

已實現損益 = 60500 - 86 - 181 - 50071 = **10162**

## 不儲存、即時推算的資料

- **庫存、均價、損益、累計股利**：由重播得出。
- **個股狀態**：所有帳戶合計股數大於 0 為「持有中」；否則有進行中的觀察為「觀察中」；否則有交易紀錄為「已出清」；只有筆記或已結束的觀察為「其他」。
- **時間軸**：合併該股票的 `transactions`、`notes`、`watch_entries`。
- **賣出時帶出的買進理由**：取本次持有期間（股數由 0 變為正數之後）所有 `buy_reason` 筆記。

## 行為規則

- **買進不會結束觀察**，目標價與檢視日在持有期間仍然有用。全部賣出時詢問是否繼續觀察，不繼續就填入 `ended_date`。
- **刪除交易時保留筆記**，解除連結並把類型改成 `general`，以免重播時仍被當成買進理由。
- **筆記連到交易時**，兩者的 `security_id` 必須相同；修改交易的股票時一併更新筆記。
- **收盤價**的來源與更新規則見 [market-data.md](market-data.md)。
- **手動輸入的收盤價**不會被自動抓取的資料覆蓋。
- **股票由上櫃轉上市**時直接更新 `market`，不新增一筆，歷史紀錄才不會斷開。
- **計算分工**：TypeScript 負責試算、重播與賣超檢查，Rust 負責在同一個資料庫交易內寫入。

## 後續版本再新增

| 版本 | 內容 |
|---|---|
| v0.5 | 筆記附件、筆記連結、主題頁、範本、觀察分組 |
| v1.0 | 當沖標記、放棄觀察原因、決策標籤、筆記歷史與刪除復原 |

CSV 匯入目前不納入設計。

## 待確認

- [x] 債券 ETF 證交稅停徵至 2036-12-31，規則與依據見 [golden-cases.md](golden-cases.md)
- [x] 手續費試算採無條件捨去，可手動修改；與對帳單不同時的處理見 [golden-cases.md](golden-cases.md)
- [ ] 日後支援美股碎股時，股數需改為十進位字串
