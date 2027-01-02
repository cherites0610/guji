import type { Market, NoteType, SecurityType, TransactionType } from '@/api'

export const marketLabels: Record<Market, string> = { TWSE: '上市', TPEX: '上櫃' }

export const securityTypeLabels: Record<SecurityType, string> = {
  stock: '股票',
  etf: 'ETF',
  bond_etf: '債券 ETF',
}

export const noteTypeLabels: Record<NoteType, string> = {
  general: '一般筆記',
  research: '研究',
  buy_reason: '買進理由',
  sell_review: '賣出檢討',
}

export const transactionTypeLabels: Record<TransactionType, string> = {
  opening: '期初庫存',
  buy: '買進',
  sell: '賣出',
  cash_dividend: '現金股利',
  stock_dividend: '股票股利',
  split: '分割',
  capital_reduction: '減資',
}
