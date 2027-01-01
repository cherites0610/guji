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

INSERT INTO accounts (name, created_at, updated_at)
VALUES (
  '預設帳戶',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);
