import { Decimal } from 'decimal.js'
import type { AccountInput, DecimalString, IsoDate, SecurityType } from '@/api'

/** 先以完整位數算完才捨去，避免中途進位影響結果 */
const Exact = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_DOWN })

/** 未滿此股數為零股，適用零股最低手續費 */
const BOARD_LOT = 1000

const STOCK_TAX = '0.003'
const ETF_TAX = '0.001'
/** 債券 ETF 停徵證交稅的期間，含首尾兩天 */
const BOND_ETF_EXEMPT = { from: '2017-01-01', to: '2036-12-31' }

export interface Trade {
  side: 'buy' | 'sell'
  securityType: SecurityType
  /** 成交日 */
  date: IsoDate
  price: DecimalString
  /** 正整數，賣出也不帶負號 */
  shares: number
}

export interface TradeEstimate {
  /** 成交金額 */
  amount: DecimalString
  fee: DecimalString
  /** 證交稅，買進為 0 */
  tax: DecimalString
}

/** 試算成交金額、手續費與證交稅，規則見 docs/golden-cases.md */
export function estimateTrade(trade: Trade, account: AccountInput): TradeEstimate {
  const amount = new Exact(trade.price).times(trade.shares).floor()
  const minFee = trade.shares < BOARD_LOT ? account.minFeeOdd : account.minFee
  const fee = amount.times(account.feeRate).times(account.feeDiscount).floor()
  return {
    amount: amount.toFixed(),
    fee: Exact.max(fee, minFee).toFixed(),
    tax: amount.times(taxRate(trade)).floor().toFixed(),
  }
}

/** 買進的應付金額或賣出的實收金額。費用可能手動改過，以傳入的為準 */
export function netAmount(side: Trade['side'], { amount, fee, tax }: TradeEstimate): DecimalString {
  const costs = new Exact(fee).plus(tax)
  const total = new Exact(amount)
  return (side === 'buy' ? total.plus(costs) : total.minus(costs)).toFixed()
}

function taxRate({ side, securityType, date }: Trade) {
  if (side === 'buy') return '0'
  if (securityType === 'stock') return STOCK_TAX
  const isExempt =
    securityType === 'bond_etf' && date >= BOND_ETF_EXEMPT.from && date <= BOND_ETF_EXEMPT.to
  return isExempt ? '0' : ETF_TAX
}
