import { useEffect, useState, useSyncExternalStore } from 'react'
import { api, type IsoDate, type NoteInput } from '@/api'
import { ErrorPage, Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import { useApi } from '@/lib/use-api'
import { focus } from '@/lib/utils'
import { navigate, toHref } from '@/router'
import { NoteBody, NoteToolbar, useNoteEditor } from './note-editor'
import { NoteFields } from './note-fields'
import { type NoteSession, type NoteState, openSession } from './note-session'

/** 編輯筆記需要的資料 */
export type NoteData = Awaited<ReturnType<typeof load>>

/** `noteId` 為 null 代表新筆記 */
export function NotePage({ noteId }: { noteId: number | null }) {
  const { data, error } = useApi(`note-${noteId}`, () => load(noteId))
  if (data) return <Loaded isNew={noteId === null} data={data} />
  return error && <ErrorPage title="無法開啟筆記" message={error.message} />
}

async function load(noteId: number | null) {
  const [{ today }, mine, transactions] = await Promise.all([
    api.getAppInfo(),
    api.listMySecurities(),
    api.listTransactions(),
  ])
  const session = await openSession(noteId, async () =>
    noteId === null ? blankNote(today) : await readNote(noteId),
  )
  const { securityId } = session.getState().draft
  return {
    session,
    mine,
    transactions,
    security: securityId === null ? null : await api.getSecurity(securityId),
  }
}

async function readNote(noteId: number): Promise<NoteInput> {
  const { securityId, transactionId, type, title, body, noteDate, tags } = await api.getNote(noteId)
  return { securityId, transactionId, type, title, body, noteDate, tags }
}

function blankNote(today: IsoDate): NoteInput {
  return {
    securityId: null,
    transactionId: null,
    type: 'general',
    title: '',
    body: '',
    noteDate: today,
    tags: [],
  }
}

function Loaded({ isNew, data: latest }: { isNew: boolean; data: NoteData }) {
  // 其他資料更新時會重新讀取，正在編輯的筆記不換掉
  const [session] = useState(latest.session)
  const state = useSyncExternalStore(session.subscribe, session.getState)
  useEffect(() => session.enter(), [session])
  const editor = useNoteEditor(state.draft.body, (body) => session.change({ body }))

  return (
    <Page aside={<NoteFields data={{ ...latest, session }} state={state} />}>
      <div className="sticky top-0 z-10 flex justify-between gap-4 bg-page pb-3 text-label text-muted">
        <a href={toHref({ page: 'notes' })} className="underline underline-offset-4 hover:text-ink">
          所有筆記
        </a>
        <span>{statusLabels[state.status]}</span>
      </div>
      <h1 className="sr-only">{isNew ? '寫筆記' : '編輯筆記'}</h1>
      <textarea
        ref={isNew ? focus : undefined}
        aria-label="標題"
        placeholder="標題"
        rows={1}
        value={state.draft.title}
        // 貼上多行文字時接成一行
        onChange={(event) => session.change({ title: event.target.value.replace(/\n+/g, ' ') })}
        onKeyDown={(event) => {
          // 選字中的 Enter 是確認文字
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          editor.commands.focus('start')
        }}
        className="mt-2 field-sizing-content block w-full resize-none text-title font-bold outline-none"
      />
      <div className="sticky top-8 z-10 bg-page py-2">
        <NoteToolbar editor={editor} />
        {state.error && <SaveError session={session} state={state} />}
      </div>
      <NoteBody editor={editor} />
    </Page>
  )
}

const statusLabels: Record<NoteState['status'], string> = {
  idle: '',
  saving: '儲存中…',
  saved: '已自動儲存',
  failed: '尚未儲存',
}

function SaveError({ session, state }: { session: NoteSession; state: NoteState }) {
  function discard() {
    session.discard()
    navigate({ page: 'notes' })
  }
  return (
    <div role="alert" className="mt-2 rounded-section bg-subtle px-4.5 py-3">
      <p className="font-medium">無法儲存筆記：{state.error?.message}</p>
      <div className="mt-2 flex items-center gap-4">
        <Button
          size="small"
          disabled={state.status === 'saving'}
          onClick={() => void session.flush().catch(() => {})}
        >
          重試
        </Button>
        <Button variant="link" disabled={state.status === 'saving'} onClick={discard}>
          放棄修改並離開
        </Button>
      </div>
    </div>
  )
}
