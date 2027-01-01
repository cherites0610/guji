import { validationError } from '../errors'
import type {
  Api,
  LatestPrice,
  Note,
  NoteInput,
  NoteType,
  Transaction,
  TransactionInput,
  TransactionType,
} from '../types'
import { empty, sample } from './seed'
import * as check from './validate'

export type Scenario = 'sample' | 'empty'

type AsyncApi = Omit<Api, 'onBeforeClose'>

/** 同日順序：期初庫存、公司行動、買賣 */
function seqOf(type: TransactionType) {
  if (type === 'opening') return 0
  return type === 'buy' || type === 'sell' ? 2 : 1
}

function toTransaction(input: TransactionInput, id: number): Transaction {
  const transaction = { ...input, id, seq: seqOf(input.type) }
  delete transaction.reason
  return transaction
}

function reasonType(type: TransactionType): NoteType | null {
  if (type === 'buy') return 'buy_reason'
  return type === 'sell' ? 'sell_review' : null
}

function now() {
  return new Date().toISOString()
}

/** `YYYY-MM-DD` 可直接比較字串 */
function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

function nextId(rows: { id: number }[]) {
  return Math.max(0, ...rows.map((row) => row.id)) + 1
}

function find<T extends { id: number }>(rows: T[], id: number): T {
  const row = rows.find((item) => item.id === id)
  if (!row) throw validationError('not_found', '資料不存在，可能已被刪除')
  return row
}

function remove(rows: { id: number }[], id: number) {
  rows.splice(rows.indexOf(find(rows, id)), 1)
}

function countBy<T>(values: T[]): [T, number][] {
  const counts = new Map<T, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts]
}

/** 標籤不分大小寫，同名時沿用先出現的寫法 */
function uniqueTags(tags: string[], known: string[]) {
  const names = new Map<string, string>()
  for (const tag of tags.map((name) => name.trim())) {
    const key = tag.toLowerCase()
    names.set(key, known.find((name) => name.toLowerCase() === key) ?? names.get(key) ?? tag)
  }
  return [...names.values()]
}

/** 只存在記憶體的假資料，重新整理即還原。賣超等重播檢查由 src/domain 負責 */
export function createMockApi(scenario: Scenario = 'sample'): Api {
  const db = structuredClone(scenario === 'empty' ? empty : sample)

  function checkTransaction(input: TransactionInput, id?: number) {
    check.checkTransaction(input)
    find(db.accounts, input.accountId)
    find(db.securities, input.securityId)
    const hasOpening = db.transactions.some(
      (row) =>
        row.type === 'opening' &&
        row.id !== id &&
        row.accountId === input.accountId &&
        row.securityId === input.securityId,
    )
    if (input.type === 'opening' && hasOpening) {
      throw validationError('duplicate', '這檔股票已有期初庫存', 'type')
    }
  }

  function saveReason(transaction: Transaction, reason: string | undefined, oldDate?: string) {
    const type = reasonType(transaction.type)
    const linked = db.notes.filter((note) => note.transactionId === transaction.id)
    for (const note of linked) {
      note.securityId = transaction.securityId
      if (note.noteDate === oldDate) note.noteDate = transaction.eventDate
    }

    // 買賣互換或改成其他類型後，原本的理由不再適用
    for (const note of linked) {
      if ((note.type === 'buy_reason' || note.type === 'sell_review') && note.type !== type) {
        note.type = 'general'
      }
    }
    if (type === null || reason === undefined) return

    const existing = linked.find((note) => note.type === type)
    if (reason.trim() === '') {
      if (existing) remove(db.notes, existing.id)
    } else if (existing) {
      Object.assign(existing, { body: reason, updatedAt: now() })
    } else {
      db.notes.push({
        id: nextId(db.notes),
        securityId: transaction.securityId,
        transactionId: transaction.id,
        type,
        title: '',
        body: reason,
        noteDate: transaction.eventDate,
        tags: [],
        updatedAt: now(),
      })
    }
  }

  function toNote(input: NoteInput, id: number): Note {
    check.checkNote(input)
    if (input.securityId !== null) find(db.securities, input.securityId)
    if (
      input.transactionId !== null &&
      find(db.transactions, input.transactionId).securityId !== input.securityId
    ) {
      throw validationError('invalid', '筆記與交易必須是同一檔股票', 'securityId')
    }
    const known = db.notes.flatMap((note) => note.tags)
    return { ...input, tags: uniqueTags(input.tags, known), id, updatedAt: now() }
  }

  function checkActiveWatch(securityId: number, id?: number) {
    const isActive = db.watchEntries.some(
      (entry) => entry.securityId === securityId && entry.endedDate === null && entry.id !== id,
    )
    if (isActive) throw validationError('duplicate', '這檔股票已在觀察中', 'securityId')
  }

  function latestPrice(securityId: number): LatestPrice[] {
    const [latest, previous] = db.prices
      .filter((price) => price.securityId === securityId)
      .toSorted((a, b) => compare(b.date, a.date))
    return latest ? [{ ...latest, previousClose: previous?.close ?? null }] : []
  }

  const api: AsyncApi = {
    getAppInfo: async () => db.info,

    listAccounts: async () => db.accounts,
    updateAccount: async (id, input) => {
      check.checkAccount(input)
      return Object.assign(find(db.accounts, id), input)
    },

    listMySecurities: async () => {
      const ids = new Set(
        [...db.transactions, ...db.notes, ...db.watchEntries].map((row) => row.securityId),
      )
      return db.securities.filter((security) => ids.has(security.id))
    },
    getSecurity: async (id) => find(db.securities, id),
    searchSecurities: async (query, limit = 20) => {
      const keyword = query.trim().toUpperCase()
      if (keyword === '') return []
      return db.securities
        .filter(
          ({ symbol, name }) =>
            symbol.toUpperCase().startsWith(keyword) || name.toUpperCase().includes(keyword),
        )
        .toSorted(
          (a, b) =>
            Number(b.symbol === keyword) - Number(a.symbol === keyword) ||
            compare(a.symbol, b.symbol),
        )
        .slice(0, limit)
    },
    createSecurity: async (input) => {
      check.checkSecurity(input)
      check.required(input.symbol, 'symbol')
      const { market, type } = input
      const [symbol, name] = [input.symbol.trim(), input.name.trim()]
      if (db.securities.some((item) => item.market === market && item.symbol === symbol)) {
        throw validationError('duplicate', '這檔股票已存在', 'symbol')
      }
      const id = nextId(db.securities)
      const security = { id, market, symbol, name, type, currency: 'TWD', isActive: true }
      db.securities.push(security)
      return security
    },
    updateSecurity: async (id, input) => {
      check.checkSecurity(input)
      return Object.assign(find(db.securities, id), { ...input, name: input.name.trim() })
    },

    listTransactions: async (securityId) =>
      db.transactions
        .filter((row) => securityId === undefined || row.securityId === securityId)
        .toSorted((a, b) => compare(a.eventDate, b.eventDate) || a.seq - b.seq || a.id - b.id),
    createTransaction: async (input) => {
      checkTransaction(input)
      const transaction = toTransaction(input, nextId(db.transactions))
      db.transactions.push(transaction)
      saveReason(transaction, input.reason)
      return transaction
    },
    updateTransaction: async (id, input) => {
      const current = find(db.transactions, id)
      checkTransaction(input, id)
      const oldDate = current.eventDate
      const transaction = Object.assign(current, toTransaction(input, id))
      saveReason(transaction, input.reason, oldDate)
      return transaction
    },
    deleteTransaction: async (id) => {
      remove(db.transactions, id)
      for (const note of db.notes.filter((item) => item.transactionId === id)) {
        Object.assign(note, { transactionId: null, type: 'general' })
      }
    },

    listLatestPrices: async (securityIds) => securityIds.flatMap(latestPrice),
    setManualPrice: async (input) => {
      check.checkPrice(input)
      find(db.securities, input.securityId)
      db.prices = db.prices.filter(
        (price) => price.securityId !== input.securityId || price.date !== input.date,
      )
      db.prices.push({ ...input, source: 'manual' })
    },
    getMarketStatus: async () => db.marketStatus,
    updateMarket: async () => {
      db.marketStatus = db.marketStatus.map(({ market }) => ({
        market,
        dataDate: db.info.today,
        error: null,
      }))
      return db.marketStatus
    },

    listNotes: async ({ type, securityId, tag, query } = {}) => {
      const keyword = query?.trim().toLowerCase() ?? ''
      return db.notes
        .filter(
          (note) =>
            (type === undefined || note.type === type) &&
            (securityId === undefined || note.securityId === securityId) &&
            (tag === undefined ||
              note.tags.some((name) => name.toLowerCase() === tag.toLowerCase())) &&
            `${note.title}\n${note.body}`.toLowerCase().includes(keyword),
        )
        .toSorted((a, b) => compare(b.noteDate, a.noteDate) || b.id - a.id)
    },
    getNote: async (id) => find(db.notes, id),
    createNote: async (input) => {
      const note = toNote(input, nextId(db.notes))
      db.notes.push(note)
      return note
    },
    updateNote: async (id, input) => Object.assign(find(db.notes, id), toNote(input, id)),
    deleteNote: async (id) => remove(db.notes, id),
    listTags: async () =>
      countBy(db.notes.flatMap((note) => note.tags))
        .map(([name, count]) => ({ name, count }))
        .toSorted((a, b) => b.count - a.count || compare(a.name, b.name)),
    countNotesBySecurity: async () =>
      countBy(db.notes.map((note) => note.securityId)).map(([securityId, count]) => ({
        securityId,
        count,
      })),

    listWatchEntries: async (securityId) =>
      db.watchEntries
        .filter((entry) => securityId === undefined || entry.securityId === securityId)
        .toSorted((a, b) => compare(b.addedDate, a.addedDate) || b.id - a.id),
    createWatchEntry: async (input) => {
      check.checkWatch(input)
      find(db.securities, input.securityId)
      checkActiveWatch(input.securityId)
      const entry = { ...input, id: nextId(db.watchEntries), endedDate: null }
      db.watchEntries.push(entry)
      return entry
    },
    updateWatchEntry: async (id, input) => {
      const entry = find(db.watchEntries, id)
      check.checkWatch(input)
      find(db.securities, input.securityId)
      if (entry.endedDate === null) checkActiveWatch(input.securityId, id)
      else check.checkEndDate(input.addedDate, entry.endedDate)
      return Object.assign(entry, input)
    },
    endWatchEntry: async (id, endedDate) => {
      const entry = find(db.watchEntries, id)
      check.checkEndDate(entry.addedDate, endedDate)
      return Object.assign(entry, { endedDate })
    },

    createBackup: async () => {
      db.info.lastBackupDate = db.info.today
      return `D:\\備份\\guji-${db.info.today}.db`
    },
    chooseBackup: async () => 'D:\\備份\\guji-2026-12-28.db',
    restoreBackup: async () => {
      Object.assign(db, structuredClone(sample))
    },

    openSourceCode: async () => {
      window.open('https://github.com/cherites0610/guji', '_blank', 'noopener')
    },
  }

  // 瀏覽器分頁無法等待，不做任何事
  return { ...detached(api), onBeforeClose: () => () => {} }
}

/** 傳入與傳回的都是複本，畫面改到手上的物件時不會影響資料，與實際經過 Tauri 相同 */
function detached(api: AsyncApi): AsyncApi {
  const entries = Object.entries(api).map(([name, method]) => [
    name,
    async (...args: unknown[]) => {
      const call = method as (...args: unknown[]) => Promise<unknown>
      return structuredClone(await call(...structuredClone(args)))
    },
  ])
  return Object.fromEntries(entries) as AsyncApi
}
