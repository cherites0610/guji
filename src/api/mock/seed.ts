import type {
  Account,
  AppInfo,
  IsoDate,
  MarketStatus,
  Note,
  PriceSource,
  Security,
  Transaction,
  WatchEntry,
} from '../types'

export interface StoredPrice {
  securityId: number
  date: IsoDate
  close: string
  source: PriceSource
}

export interface Seed {
  info: AppInfo
  accounts: Account[]
  securities: Security[]
  transactions: Transaction[]
  prices: StoredPrice[]
  marketStatus: MarketStatus[]
  notes: Note[]
  watchEntries: WatchEntry[]
}

/** 草圖以這天為準，固定日期讓畫面與測試結果不變 */
const TODAY = '2026-12-31'

const ID = {
  tsmc: 1,
  etf50: 2,
  cht: 3,
  mediatek: 4,
  delta: 5,
  evergreen: 6,
  foxconn: 7,
  umc: 8,
  quanta: 9,
}

function security(id: number, symbol: string, name: string, type: Security['type'] = 'stock') {
  return { id, market: 'TWSE', symbol, name, type, currency: 'TWD', isActive: true } as const
}

const securities: Security[] = [
  security(ID.tsmc, '2330', '台積電'),
  security(ID.etf50, '0050', '元大台灣50', 'etf'),
  security(ID.cht, '2412', '中華電'),
  security(ID.mediatek, '2454', '聯發科'),
  security(ID.delta, '2308', '台達電'),
  security(ID.evergreen, '2603', '長榮'),
  security(ID.foxconn, '2317', '鴻海'),
  security(ID.umc, '2303', '聯電'),
  security(ID.quanta, '2382', '廣達'),
]

function transaction(
  fields: Pick<Transaction, 'id' | 'securityId' | 'type' | 'eventDate' | 'sharesDelta' | 'amount'> &
    Partial<Transaction>,
): Transaction {
  return {
    accountId: 1,
    seq: { opening: 0, buy: 2, sell: 2 }[fields.type as string] ?? 1,
    price: null,
    fee: '0',
    tax: '0',
    nhiPremium: '0',
    perShare: null,
    payDate: null,
    ...fields,
  }
}

const transactions: Transaction[] = [
  // 台積電：持有中，800 股、成本 466,398
  transaction({
    id: 1,
    securityId: ID.tsmc,
    type: 'buy',
    eventDate: '2026-04-09',
    sharesDelta: 1000,
    price: '578',
    amount: '578000',
    fee: '494',
  }),
  transaction({
    id: 2,
    securityId: ID.tsmc,
    type: 'cash_dividend',
    eventDate: '2026-06-12',
    sharesDelta: 0,
    amount: '5000',
    fee: '10',
    perShare: '5',
    payDate: '2026-07-10',
  }),
  transaction({
    id: 3,
    securityId: ID.tsmc,
    type: 'buy',
    eventDate: '2026-08-20',
    sharesDelta: 200,
    price: '605',
    amount: '121000',
    fee: '103',
  }),
  transaction({
    id: 4,
    securityId: ID.tsmc,
    type: 'sell',
    eventDate: '2026-10-21',
    sharesDelta: -400,
    price: '660',
    amount: '264000',
    fee: '225',
    tax: '792',
  }),
  // 元大台灣50：期初庫存
  transaction({
    id: 5,
    securityId: ID.etf50,
    type: 'opening',
    eventDate: '2026-01-02',
    sharesDelta: 3000,
    amount: '180029',
  }),
  transaction({
    id: 6,
    securityId: ID.etf50,
    type: 'cash_dividend',
    eventDate: '2026-07-20',
    sharesDelta: 0,
    amount: '2520',
    fee: '10',
    perShare: '0.84',
    payDate: '2026-08-14',
  }),
  // 中華電
  transaction({
    id: 7,
    securityId: ID.cht,
    type: 'buy',
    eventDate: '2026-02-05',
    sharesDelta: 1000,
    price: '126.7',
    amount: '126700',
    fee: '108',
  }),
  transaction({
    id: 8,
    securityId: ID.cht,
    type: 'cash_dividend',
    eventDate: '2026-07-02',
    sharesDelta: 0,
    amount: '4990',
    fee: '10',
    perShare: '4.99',
    payDate: '2026-07-31',
  }),
  // 長榮：已出清
  transaction({
    id: 9,
    securityId: ID.evergreen,
    type: 'buy',
    eventDate: '2026-03-12',
    sharesDelta: 1000,
    price: '213',
    amount: '213000',
    fee: '182',
  }),
  transaction({
    id: 10,
    securityId: ID.evergreen,
    type: 'sell',
    eventDate: '2026-07-15',
    sharesDelta: -1000,
    price: '222.5',
    amount: '222500',
    fee: '191',
    tax: '667',
  }),
]

/** 股票、前一日收盤、最新收盤 */
const closes: [number, string, string][] = [
  [ID.tsmc, '642', '648'],
  [ID.etf50, '63.5', '63.85'],
  [ID.cht, '124', '124.5'],
  [ID.mediatek, '1215', '1200'],
  [ID.delta, '312', '310'],
  [ID.evergreen, '217', '218'],
  [ID.foxconn, '201', '203'],
  [ID.umc, '47.2', '47'],
  [ID.quanta, '288', '290.5'],
]

const prices: StoredPrice[] = closes.flatMap(([securityId, previous, latest]) => [
  { securityId, date: '2026-12-30', close: previous, source: 'official' },
  { securityId, date: TODAY, close: latest, source: 'official' },
])

function note(
  fields: Pick<Note, 'id' | 'securityId' | 'type' | 'noteDate' | 'body'> & Partial<Note>,
): Note {
  return {
    transactionId: null,
    title: '',
    tags: [],
    updatedAt: `${fields.noteDate}T12:00:00.000Z`,
    ...fields,
  }
}

const notes: Note[] = [
  note({
    id: 1,
    securityId: ID.evergreen,
    transactionId: 9,
    type: 'buy_reason',
    noteDate: '2026-03-12',
    body: '運價回升，預期財報會反映。',
  }),
  note({
    id: 2,
    securityId: ID.tsmc,
    transactionId: 1,
    type: 'buy_reason',
    noteDate: '2026-04-09',
    body: '回到目標價以下，長期需求沒有改變，願意放三年。',
  }),
  note({
    id: 3,
    securityId: ID.evergreen,
    transactionId: 10,
    type: 'sell_review',
    noteDate: '2026-07-15',
    body: '有賺，但抱得不安心。看不懂的循環股以後少碰。',
  }),
  note({
    id: 4,
    securityId: ID.tsmc,
    transactionId: 3,
    type: 'buy_reason',
    noteDate: '2026-08-20',
    body: '營收連續成長，用零股小幅加碼。',
  }),
  note({
    id: 5,
    securityId: ID.tsmc,
    transactionId: 4,
    type: 'sell_review',
    noteDate: '2026-10-21',
    body: '漲得比預期快，先收回三分之一。理由沒變，所以沒有全賣。',
  }),
  note({
    id: 6,
    securityId: ID.tsmc,
    type: 'research',
    title: '法說會後的想法',
    noteDate: '2026-11-15',
    tags: ['法說會', '半導體'],
    body: `成長動能還在，但**市場預期也拉高了**。剩下的部位先不動，下次檢視時看營收有沒有跟上。

## 這次聽到的重點

- 需求仍然強，產能利用率維持高檔
- 資本支出比去年多，要留意折舊
- 對下一季的看法偏保守

## 接下來要看

1. 每月營收是否維持成長
2. 毛利率有沒有守住`,
  }),
  note({
    id: 7,
    securityId: null,
    type: 'general',
    title: '明年的配置想法',
    noteDate: '2026-12-06',
    tags: ['資產配置'],
    body: '單一個股的比重偏高，明年新投入的資金先放 0050，慢慢把比例拉回來。',
  }),
  note({
    id: 8,
    securityId: ID.mediatek,
    type: 'research',
    title: '先不急著買',
    noteDate: '2026-12-20',
    body: '離目標價還有一段。等下一次月營收出來，再決定要不要調整目標。',
  }),
]

const watchEntries: WatchEntry[] = [
  {
    id: 1,
    securityId: ID.tsmc,
    addedDate: '2026-03-02',
    reason: '',
    priceAtAdd: '612',
    targetPrice: '720',
    nextReviewDate: '2027-01-15',
    endedDate: null,
  },
  {
    id: 2,
    securityId: ID.mediatek,
    addedDate: '2026-10-05',
    reason: '產品線完整，但目前價格偏高，想等回檔再買。',
    priceAtAdd: '1285',
    targetPrice: '1150',
    nextReviewDate: '2027-01-05',
    endedDate: null,
  },
  {
    id: 3,
    securityId: ID.delta,
    addedDate: '2026-11-10',
    reason: '等回到目標價再評估',
    priceAtAdd: '325',
    targetPrice: '280',
    nextReviewDate: '2026-12-27',
    endedDate: null,
  },
]

function account(feeDiscount: string): Account {
  return {
    id: 1,
    name: '預設帳戶',
    currency: 'TWD',
    feeRate: '0.001425',
    feeDiscount,
    minFee: '20',
    minFeeOdd: '1',
  }
}

/** 持有中、觀察中、已出清都有，內容與 docs/images 的草圖一致，全部是假資料 */
export const sample: Seed = {
  info: {
    version: '0.1.0',
    today: TODAY,
    lastBackupDate: '2026-12-28',
    startupError: null,
  },
  accounts: [account('0.6')],
  securities,
  transactions,
  prices,
  marketStatus: [
    { market: 'TWSE', dataDate: TODAY, error: null },
    { market: 'TPEX', dataDate: '2026-12-30', error: '無法連線到證券櫃檯買賣中心' },
  ],
  notes,
  watchEntries,
}

/** 第一次使用：已有股票清單與收盤價，沒有任何個人紀錄 */
export const empty: Seed = {
  ...sample,
  info: { ...sample.info, lastBackupDate: null },
  accounts: [account('1')],
  transactions: [],
  notes: [],
  watchEntries: [],
  marketStatus: [
    { market: 'TWSE', dataDate: TODAY, error: null },
    { market: 'TPEX', dataDate: TODAY, error: null },
  ],
}
