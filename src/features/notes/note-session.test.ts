import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type NoteInput } from '@/api'
import { createMockApi } from '@/api/mock'
import { type NoteSession, openSession } from './note-session'

const blank: NoteInput = {
  securityId: null,
  transactionId: null,
  type: 'general',
  title: '',
  body: '',
  noteDate: '2026-12-31',
  tags: [],
}

let closeHandlers: Set<() => Promise<void>>
let used: NoteSession[]

beforeEach(() => {
  vi.useFakeTimers()
  const fresh = createMockApi()
  for (const name of Object.keys(api) as (keyof typeof api)[]) {
    vi.spyOn(api, name).mockImplementation(fresh[name] as never)
  }
  closeHandlers = new Set()
  used = []
  vi.mocked(api.onBeforeClose).mockImplementation((handler) => {
    closeHandlers.add(handler)
    return () => closeHandlers.delete(handler)
  })
  window.location.hash = '#/notes'
})

afterEach(() => {
  for (const session of used) session.discard()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function open(noteId: number | null = null) {
  const session = await openSession(noteId, async () => blank)
  used.push(session)
  return { session, leave: session.enter() }
}

const wait = () => vi.advanceTimersByTimeAsync(800)
const titles = async () => (await api.listNotes()).slice(0, 2).map((note) => note.title)

/** 讓下一次儲存停住，呼叫傳回的函式才繼續 */
function hold(name: 'createNote' | 'updateNote') {
  let release: (() => void) | undefined
  const original = vi.mocked(api[name]).getMockImplementation() as unknown as (
    ...args: never[]
  ) => never
  vi.mocked(api[name]).mockImplementationOnce((async (...args: never[]) => {
    await new Promise<void>((resolve) => {
      release = resolve
    })
    return original(...args)
  }) as never)
  return () => release?.()
}

it('停止輸入後才儲存，第二次起更新同一則', async () => {
  const { session } = await open()
  session.change({ title: '一' })
  await vi.advanceTimersByTimeAsync(700)
  session.change({ title: '一二' })
  await vi.advanceTimersByTimeAsync(700)
  expect(api.createNote).not.toHaveBeenCalled()
  expect(session.getState().status).toBe('saving')
  await wait()
  expect(session.getState()).toMatchObject({ id: 9, status: 'saved' })
  session.change({ body: '內文' })
  await wait()
  expect(api.createNote).toHaveBeenCalledTimes(1)
  expect(await api.getNote(9)).toMatchObject({ title: '一二', body: '內文' })
})

it('沒有寫內容的新筆記不建立', async () => {
  const { session, leave } = await open()
  session.change({ type: 'research', title: ' ' })
  await wait()
  session.change({ title: '' })
  leave()
  await session.leaving()
  expect(api.createNote).not.toHaveBeenCalled()
  expect(closeHandlers.size).toBe(0)
})

it('儲存途中的修改接著儲存，不會建立兩則', async () => {
  const { session } = await open()
  const release = hold('createNote')
  session.change({ title: '先' })
  await wait()
  session.change({ title: '後' })
  await wait()
  expect(api.createNote).toHaveBeenCalledTimes(1)
  release()
  await session.flush()
  expect(api.createNote).toHaveBeenCalledTimes(1)
  expect(await titles()).toEqual(['後', '先不急著買'])
  expect(session.getState().status).toBe('saved')
})

it('關閉視窗前會存完', async () => {
  const { session } = await open()
  session.change({ title: '還沒存' })
  await Promise.all([...closeHandlers].map((handler) => handler()))
  expect(await titles()).toEqual(['還沒存', '先不急著買'])
})

it('離開後馬上重新開啟，會等到存完', async () => {
  const { session, leave } = await open(8)
  const release = hold('updateNote')
  session.change({ title: '新標題' })
  leave()
  const reopened = openSession(8, () => api.getNote(8))
  await vi.advanceTimersByTimeAsync(0)
  release()
  expect((await reopened).getState().draft.title).toBe('新標題')
  expect(await reopened).not.toBe(session)
})

it('離開時儲存失敗會回到筆記，內容仍保留', async () => {
  const { session, leave } = await open(8)
  vi.mocked(api.updateNote).mockRejectedValueOnce(new Error('磁碟空間不足'))
  session.change({ title: '新標題' })
  leave()
  await session.leaving()
  expect(window.location.hash).toBe('#/notes/8')
  const { session: reopened } = await open(8)
  expect(reopened).toBe(session)
  expect(session.getState()).toMatchObject({
    status: 'failed',
    draft: { title: '新標題' },
    error: { message: '磁碟空間不足' },
  })
  await expect([...closeHandlers][0]?.()).resolves.toBeUndefined()
  expect(await titles()).toEqual(['新標題', '明年的配置想法'])
  expect(session.getState()).toMatchObject({ status: 'saved', error: null })
})

it('兩則都儲存失敗時，一則存好後再處理另一則', async () => {
  vi.mocked(api.updateNote).mockRejectedValue(new Error('資料庫忙碌'))
  const first = await open(6)
  first.session.change({ title: '第一則' })
  const second = await open(8)
  first.leave()
  second.session.change({ title: '第二則' })
  await first.session.leaving()
  await wait()
  expect(second.session.getState().status).toBe('failed')

  window.location.hash = '#/notes/8'
  await second.session.flush().catch(() => {})
  expect(window.location.hash).toBe('#/notes/8')
  vi.mocked(api.updateNote).mockImplementation(createMockApi().updateNote)
  await second.session.flush()
  await first.session.leaving()
  expect(second.session.getState().status).toBe('saved')
  expect(first.session.getState().status).toBe('saved')
})

it('目前這則存好後，另一則仍失敗時回到那一則', async () => {
  vi.mocked(api.updateNote).mockRejectedValue(new Error('資料庫忙碌'))
  const first = await open(6)
  first.session.change({ title: '第一則' })
  const second = await open(8)
  first.leave()
  second.session.change({ title: '第二則' })
  await first.session.leaving()
  await wait()

  window.location.hash = '#/notes/8'
  const { updateNote } = createMockApi()
  vi.mocked(api.updateNote).mockImplementation(async (id, input) => {
    if (id === 6) throw new Error('資料庫忙碌')
    return updateNote(id, input)
  })
  await second.session.flush()
  await vi.waitFor(() => expect(window.location.hash).toBe('#/notes/6'))
  expect(second.session.getState().status).toBe('saved')
})

it('關閉視窗前儲存失敗時丟出錯誤，視窗才不會關閉', async () => {
  const { session } = await open(8)
  vi.mocked(api.updateNote).mockRejectedValueOnce(new Error('磁碟空間不足'))
  session.change({ title: '新標題' })
  await expect([...closeHandlers][0]?.()).rejects.toThrow('磁碟空間不足')
})

it('放棄修改後不再儲存', async () => {
  const { session, leave } = await open(8)
  session.change({ title: '不要了' })
  session.discard()
  leave()
  await wait()
  expect(api.updateNote).not.toHaveBeenCalled()
  expect(closeHandlers.size).toBe(0)
})

it('刪除會等進行中的儲存結束，之後不再儲存', async () => {
  const { session, leave } = await open()
  const release = hold('createNote')
  session.change({ title: '剛寫的' })
  await wait()
  session.change({ title: '剛寫的筆記' })
  const removing = session.remove()
  release()
  await removing
  leave()
  await wait()
  expect(await titles()).toEqual(['先不急著買', '明年的配置想法'])
})

it('刪除失敗時繼續儲存修改', async () => {
  const { session } = await open(8)
  session.change({ title: '新標題' })
  vi.mocked(api.deleteNote).mockRejectedValueOnce(new Error('資料庫忙碌中'))
  await expect(session.remove()).rejects.toThrow('資料庫忙碌中')
  await wait()
  expect(await titles()).toEqual(['新標題', '明年的配置想法'])
})
