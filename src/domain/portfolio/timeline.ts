import type { IsoDate, Note, Transaction, WatchEntry } from '@/api'
import type { LedgerEvent, LedgerStep } from '../ledger'
import type { StockSummary } from './summary'

type Entry =
  | {
      kind: 'transaction'
      step: LedgerStep<Transaction>
      /** 買進的理由或賣出的檢討，不另列成筆記 */
      reasons: Note[]
      /** 賣出時，當初買進的理由；其他類型為空 */
      buyReasons: Note[]
    }
  | { kind: 'note'; note: Note }
  | { kind: 'watch-start' | 'watch-end'; watch: WatchEntry }

export type TimelineItem = Entry & { date: IsoDate }

/** 合併一檔股票的交易、筆記與觀察，由新到舊 */
export function buildTimeline(
  summary: Pick<StockSummary<Transaction>, 'steps' | 'periods'>,
  notes: Note[],
  watchEntries: WatchEntry[],
): TimelineItem[] {
  const byDate = notes.toSorted(compareNotes)
  const shown = new Set<Note>()
  const transactions = summary.steps.map((step): TimelineItem => {
    const { id, type, eventDate } = step.event
    const reasonType = type === 'buy' ? 'buy_reason' : type === 'sell' ? 'sell_review' : null
    const reasons = byDate.filter((note) => note.transactionId === id && note.type === reasonType)
    for (const note of reasons) shown.add(note)
    return {
      kind: 'transaction',
      date: eventDate,
      step,
      reasons,
      buyReasons: type === 'sell' ? buyReasons(summary, byDate, step.event) : [],
    }
  })

  const watches = watchEntries.toSorted((a, b) => a.id - b.id)
  const ended = (isSameDay: boolean) =>
    watches.flatMap((watch): TimelineItem[] => {
      const { addedDate, endedDate: date } = watch
      if (date === null || (addedDate === date) !== isSameDay) return []
      return [{ kind: 'watch-end', date, watch }]
    })
  // 同一天依此順序發生：結束先前的觀察、加入觀察、交易、筆記、結束當天才加入的觀察
  return [
    ...ended(false),
    ...watches.map(
      (watch): TimelineItem => ({ kind: 'watch-start', date: watch.addedDate, watch }),
    ),
    ...transactions,
    ...byDate
      .filter((note) => !shown.has(note))
      .map((note): TimelineItem => ({ kind: 'note', date: note.noteDate, note })),
    ...ended(true),
  ]
    .toSorted((a, b) => compareText(a.date, b.date))
    .toReversed()
}

/**
 * 同一次持有期間的買進理由，由舊到新。
 * 傳入 `sale` 時取該次賣出之前的，省略則取目前持有的；`sale` 必須是 `summary` 中的同一個物件
 */
export function buyReasons(
  { periods }: Pick<StockSummary, 'periods'>,
  notes: Note[],
  sale?: LedgerEvent,
): Note[] {
  const period = sale
    ? periods.find(({ steps }) => steps.some((step) => step.event === sale))
    : periods.find(({ to }) => to === null)
  if (!period) return []

  const events = period.steps.map((step) => step.event)
  const before = sale ? events.slice(0, events.indexOf(sale)) : events
  const ids = new Set(before.map((event) => event.id))
  return notes
    .filter((note) => {
      if (note.type !== 'buy_reason') return false
      if (note.transactionId !== null) return ids.has(note.transactionId)
      // 沒有連到交易的理由只能依日期判斷
      return (
        periods.findLast(({ from }) => from <= note.noteDate) === period &&
        (!sale || note.noteDate <= sale.eventDate)
      )
    })
    .toSorted(compareNotes)
}

function compareNotes(a: Note, b: Note) {
  return compareText(a.noteDate, b.noteDate) || a.id - b.id
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}
