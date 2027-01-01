/**
 * 前後端介面。畫面只透過這裡讀寫資料，不直接呼叫 Tauri。
 * 庫存、損益等由 src/domain 從交易推算，不在此提供（docs/database.md）。
 */

/** 十進位字串，例如 `"580.5"`。金額、價格、費率一律使用，不得轉成 number */
export type DecimalString = string
/** `YYYY-MM-DD`，台灣日期 */
export type IsoDate = string
/** UTC ISO 8601 */
export type Timestamp = string

export type Market = 'TWSE' | 'TPEX'
export type SecurityType = 'stock' | 'etf' | 'bond_etf'
export type TransactionType =
  | 'opening'
  | 'buy'
  | 'sell'
  | 'cash_dividend'
  | 'stock_dividend'
  | 'split'
  | 'capital_reduction'
export type NoteType = 'research' | 'buy_reason' | 'sell_review' | 'general'
export type PriceSource = 'official' | 'manual'

export interface Account {
  id: number
  name: string
  currency: string
  feeRate: DecimalString
  /** 6 折為 `"0.6"` */
  feeDiscount: DecimalString
  minFee: DecimalString
  minFeeOdd: DecimalString
}

export type AccountInput = Pick<Account, 'feeRate' | 'feeDiscount' | 'minFee' | 'minFeeOdd'>

export interface Security {
  id: number
  market: Market
  symbol: string
  name: string
  type: SecurityType
  currency: string
  isActive: boolean
}

export type SecurityInput = Pick<Security, 'market' | 'symbol' | 'name' | 'type'>
export type SecurityUpdate = Pick<Security, 'name' | 'type'>

export interface Transaction {
  id: number
  accountId: number
  securityId: number
  type: TransactionType
  eventDate: IsoDate
  /** 同日順序，由後端依類型決定：期初庫存、公司行動、買賣 */
  seq: number
  /** 股數增減，賣出為負 */
  sharesDelta: number
  /** 成交單價，只有買賣才有 */
  price: DecimalString | null
  /** 未扣費用的金額，不帶負號 */
  amount: DecimalString
  /** 手續費或股利匯費 */
  fee: DecimalString
  tax: DecimalString
  nhiPremium: DecimalString
  /** 每股股利或換股比例，僅供參考 */
  perShare: DecimalString | null
  /** 股利發放日 */
  payDate: IsoDate | null
}

export interface TransactionInput extends Omit<Transaction, 'id' | 'seq'> {
  /**
   * 買進理由或賣出檢討，與交易一起寫入，任一失敗則都不寫入。
   * 修改時省略代表不變，空字串代表刪除。買賣以外的類型不可填寫。
   * 修改成交日時，原本同一天的理由一併改為新日期。
   */
  reason?: string
}

export interface LatestPrice {
  securityId: number
  date: IsoDate
  close: DecimalString
  source: PriceSource
  /** 前一筆收盤價，用來計算漲跌；沒有則為 null */
  previousClose: DecimalString | null
}

export interface ManualPriceInput {
  securityId: number
  date: IsoDate
  close: DecimalString
}

export interface MarketStatus {
  market: Market
  /** 已有資料的最新日期，從未更新則為 null */
  dataDate: IsoDate | null
  /** 最近一次更新失敗的原因，成功則為 null */
  error: string | null
}

export interface Note {
  id: number
  /** null 代表不屬於任何個股 */
  securityId: number | null
  transactionId: number | null
  type: NoteType
  title: string
  /** Markdown */
  body: string
  noteDate: IsoDate
  tags: string[]
  updatedAt: Timestamp
}

export type NoteInput = Omit<Note, 'id' | 'updatedAt'>

/** 所有條件同時成立；省略代表不限 */
export interface NoteFilter {
  type?: NoteType
  /** null 代表只列出不屬於個股的筆記 */
  securityId?: number | null
  tag?: string
  /** 搜尋標題與內文 */
  query?: string
}

export interface TagCount {
  name: string
  count: number
}

export interface SecurityNoteCount {
  securityId: number | null
  count: number
}

export interface WatchEntry {
  id: number
  securityId: number
  addedDate: IsoDate
  reason: string
  priceAtAdd: DecimalString | null
  targetPrice: DecimalString | null
  nextReviewDate: IsoDate | null
  /** null 代表進行中 */
  endedDate: IsoDate | null
}

export type WatchInput = Omit<WatchEntry, 'id' | 'endedDate'>

export interface AppInfo {
  version: string
  /** 台灣的今天 */
  today: IsoDate
  /** 上次手動備份的日期 */
  lastBackupDate: IsoDate | null
  /** 資料庫無法開啟的原因；有值時其他操作都會失敗 */
  startupError: string | null
}

/** 失敗時一律丟出 ApiError */
export interface Api {
  getAppInfo(): Promise<AppInfo>

  listAccounts(): Promise<Account[]>
  updateAccount(id: number, input: AccountInput): Promise<Account>

  /** 有交易、筆記或觀察的股票 */
  listMySecurities(): Promise<Security[]>
  getSecurity(id: number): Promise<Security>
  /**
   * 代號開頭或名稱包含關鍵字，代號完全相同的排最前面。
   * 有筆數上限，「我的股票」要另外從 listMySecurities 篩選才不會遺漏
   */
  searchSecurities(query: string, limit?: number): Promise<Security[]>
  /** 代號與名稱會去除前後空白 */
  createSecurity(input: SecurityInput): Promise<Security>
  updateSecurity(id: number, input: SecurityUpdate): Promise<Security>

  /** 依重播順序排列 */
  listTransactions(securityId?: number): Promise<Transaction[]>
  createTransaction(input: TransactionInput): Promise<Transaction>
  updateTransaction(id: number, input: TransactionInput): Promise<Transaction>
  /** 連結的筆記會保留，改為一般筆記 */
  deleteTransaction(id: number): Promise<void>

  /** 沒有收盤價的股票不會出現在結果中 */
  listLatestPrices(securityIds: number[]): Promise<LatestPrice[]>
  setManualPrice(input: ManualPriceInput): Promise<void>
  getMarketStatus(): Promise<MarketStatus[]>
  /** 更新兩個市場；單一市場失敗時寫在該市場的 error，不會丟出錯誤 */
  updateMarket(): Promise<MarketStatus[]>

  /** 由新到舊 */
  listNotes(filter?: NoteFilter): Promise<Note[]>
  getNote(id: number): Promise<Note>
  createNote(input: NoteInput): Promise<Note>
  updateNote(id: number, input: NoteInput): Promise<Note>
  deleteNote(id: number): Promise<void>
  /** 由多到少 */
  listTags(): Promise<TagCount[]>
  countNotesBySecurity(): Promise<SecurityNoteCount[]>

  /** 由新到舊 */
  listWatchEntries(securityId?: number): Promise<WatchEntry[]>
  createWatchEntry(input: WatchInput): Promise<WatchEntry>
  updateWatchEntry(id: number, input: WatchInput): Promise<WatchEntry>
  /** 結束日不可早於加入日 */
  endWatchEntry(id: number, endedDate: IsoDate): Promise<WatchEntry>

  /** 讓使用者選擇位置並備份，傳回檔案位置；取消則為 null */
  createBackup(): Promise<string | null>
  /** 讓使用者選擇備份檔，取消則為 null。只選擇，不還原 */
  chooseBackup(): Promise<string | null>
  /** 先自動備份，再取代目前所有資料 */
  restoreBackup(path: string): Promise<void>

  /** 用瀏覽器開啟原始碼網頁 */
  openSourceCode(): Promise<void>
  /** 關閉視窗前先等 handler 完成，例如存完筆記。傳回取消註冊的函式 */
  onBeforeClose(handler: () => Promise<void>): () => void
}
