import { api, type ApiError, type NoteInput, toApiError } from '@/api'
import { refreshData } from '@/lib/use-api'
import { navigate } from '@/router'

/** 停止輸入多久後儲存 */
const SAVE_DELAY = 800

export interface NoteState {
  /** 新筆記第一次儲存前為 null */
  id: number | null
  draft: NoteInput
  /** `idle` 代表新筆記還沒有內容 */
  status: 'idle' | 'saving' | 'saved' | 'failed'
  error: ApiError | null
}

/** 一則開啟中的筆記。離開頁面後會存完才結束 */
export type NoteSession = ReturnType<typeof createSession>

/** 開啟中或還沒存完的筆記 */
const sessions = new Set<NoteSession>()

/**
 * 取得要編輯的筆記，null 代表新筆記。
 * 剛離開的筆記要等它存完；儲存失敗時繼續使用，以免內容遺失
 */
export async function openSession(noteId: number | null, load: () => Promise<NoteInput>) {
  const isSame = (session: NoteSession) => session.getState().id === noteId
  await Promise.all([...sessions].filter(isSame).map((session) => session.leaving()))
  return [...sessions].find(isSame) ?? createSession(noteId, await load())
}

function createSession(noteId: number | null, initial: NoteInput) {
  let state: NoteState = {
    id: noteId,
    draft: initial,
    status: noteId === null ? 'idle' : 'saved',
    error: null,
  }
  /** 最後一次儲存的內容 */
  let saved = initial
  let hasSaved = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let writing: Promise<void> | null = null
  let isOpen = false
  let leaving = Promise.resolve()
  let unregister: (() => void) | null = null
  const listeners = new Set<() => void>()

  function update(changes: Partial<NoteState>) {
    state = { ...state, ...changes }
    listeners.forEach((listener) => listener())
  }

  /** 標題與內文都空白的新筆記不建立 */
  function isDirty() {
    const { id, draft } = state
    return draft !== saved && (id !== null || draft.title.trim() !== '' || draft.body !== '')
  }

  function change(changes: Partial<NoteInput>) {
    const names = Object.keys(changes) as (keyof NoteInput)[]
    if (names.every((name) => changes[name] === state.draft[name])) return
    update({ draft: { ...state.draft, ...changes } })
    clearTimeout(timer)
    if (!isDirty()) {
      if (state.id === null) update({ status: 'idle', error: null })
      return
    }
    if (state.status !== 'failed') update({ status: 'saving' })
    saveLater()
  }

  function saveLater() {
    clearTimeout(timer)
    timer = setTimeout(() => void flush().catch(() => {}), SAVE_DELAY)
  }

  /** 立即儲存，包含等待期間的修改。失敗時丟出錯誤，修改仍保留 */
  async function flush() {
    clearTimeout(timer)
    if (writing) return writing
    if (!isDirty()) return
    writing = write()
    return writing
  }

  // 同時只有一個寫入，較舊的內容才不會蓋掉新的，新筆記也不會建立兩次
  async function write() {
    update({ status: 'saving' })
    try {
      while (isDirty()) {
        const { id, draft } = state
        // oxlint-disable-next-line no-await-in-loop
        const note = await (id === null ? api.createNote(draft) : api.updateNote(id, draft))
        saved = draft
        hasSaved = true
        update({ id: note.id })
      }
      update({ status: 'saved', error: null })
      retryOthers()
    } catch (cause) {
      update({ status: 'failed', error: toApiError(cause) })
      throw state.error
    } finally {
      writing = null
    }
  }

  function close() {
    clearTimeout(timer)
    sessions.delete(session)
    unregister?.()
  }

  async function leave() {
    try {
      await flush()
    } catch {
      // 回到這則筆記，讓使用者重試或放棄
      if (!isOpen) navigate({ page: 'note', noteId: state.id })
      return
    }
    if (isOpen) return
    close()
    if (hasSaved) refreshData()
  }

  /** 接連儲存失敗時只能顯示其中一則，處理完再輪到其他則 */
  function retryOthers() {
    for (const other of sessions) if (other !== session) other.retry()
  }

  const session = {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    change,
    flush,
    /** 顯示在畫面上時呼叫，傳回離開時要呼叫的函式 */
    enter() {
      isOpen = true
      if (!sessions.has(session)) {
        sessions.add(session)
        unregister = api.onBeforeClose(flush)
      }
      return () => {
        isOpen = false
        leaving = leave()
      }
    },
    leaving: () => leaving,
    /** 已離開但儲存失敗時再試一次，仍失敗就回到這則筆記 */
    retry() {
      if (!isOpen && state.status === 'failed') leaving = leave()
    },
    /** 放棄還沒儲存的修改 */
    discard() {
      update({ draft: saved })
      close()
      retryOthers()
    },
    /** 刪除筆記。失敗時丟出錯誤，可繼續編輯 */
    async remove() {
      clearTimeout(timer)
      // 進行中的儲存不論成敗，都等它結束再刪除
      await writing?.catch(() => {})
      try {
        if (state.id !== null) await api.deleteNote(state.id)
      } catch (cause) {
        saveLater()
        throw cause
      }
      session.discard()
    },
  }
  return session
}
