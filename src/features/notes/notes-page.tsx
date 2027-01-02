import { type ReactNode, useState } from 'react'
import { api, type NoteFilter, type NoteType } from '@/api'
import { Card } from '@/components/card'
import { ErrorPage, Page } from '@/components/page'
import { buttonVariants } from '@/components/ui/button'
import { FilterGroup } from '@/components/ui/filter-group'
import { DatedRow, groupByYear, NoteContent } from '@/features/stock/timeline'
import { formatMonthDay } from '@/lib/format'
import { noteTypeLabels } from '@/lib/labels'
import { useApi } from '@/lib/use-api'
import { cn } from '@/lib/utils'
import { toHref } from '@/router'

const types = (['research', 'buy_reason', 'sell_review', 'general'] as const).map((value) => ({
  value,
  label: noteTypeLabels[value],
}))
const typeOptions: { value: NoteType | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  ...types,
]

export function NotesPage() {
  const [filter, setFilter] = useState<NoteFilter>({})
  const { data: overview, error } = useApi('notes-overview', loadOverview)
  const notes = useNotes(filter)
  const change = (changes: NoteFilter) => setFilter({ ...filter, ...changes })

  if (error && !overview) return <ErrorPage title="無法讀取筆記" message={error.message} />
  if (!overview) return null
  const { tags, securities, names } = overview
  return (
    <Page
      aside={
        securities.length > 0 && (
          <>
            {tags.length > 0 && (
              <Card title="標籤">
                <div className="flex flex-wrap gap-1.5">
                  {tags.map(({ name, count }) => (
                    <Toggle
                      key={name}
                      isOn={filter.tag === name}
                      onChange={(isOn) => change({ tag: isOn ? name : undefined })}
                      className="max-w-full rounded-full bg-subtle px-3 py-1 text-label break-words"
                    >
                      {name} <span className="text-muted">{count}</span>
                    </Toggle>
                  ))}
                </div>
              </Card>
            )}
            <Card title="股票">
              <div className="-mx-2.5 -mb-1.5">
                {securities.map(({ securityId, count }) => (
                  <Toggle
                    key={securityId}
                    isOn={filter.securityId === securityId}
                    onChange={(isOn) => change({ securityId: isOn ? securityId : undefined })}
                    className="flex w-full justify-between gap-3 rounded-item px-2.5 py-1 text-left"
                  >
                    {securityId === null ? '不屬於個股' : names.get(securityId)}
                    <span className="shrink-0">{count} 則</span>
                  </Toggle>
                ))}
              </div>
            </Card>
          </>
        )
      }
    >
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-title font-bold">所有筆記</h1>
        <a href={toHref({ page: 'note', noteId: null })} className={buttonVariants()}>
          寫筆記
        </a>
      </div>
      {securities.length === 0 ? (
        <p className="mt-6 text-muted">還沒有筆記。寫下來的想法、買進理由與賣出檢討都會列在這裡。</p>
      ) : (
        <>
          <Search onSearch={(query) => change({ query })} />
          <div className="mt-4 -ml-3">
            <FilterGroup
              label="筆記類型"
              options={typeOptions}
              value={filter.type ?? 'all'}
              onChange={(type) => change({ type: type === 'all' ? undefined : type })}
            />
          </div>
          {notes.error && (
            <p role="alert" className="mt-6 font-medium">
              無法讀取筆記：{notes.error.message}
            </p>
          )}
          {notes.data?.length === 0 && <p className="mt-6 text-muted">沒有符合的筆記。</p>}
          {groupByYear(notes.data ?? []).map(([year, group]) => (
            <section key={year} className="mt-4">
              <h2 className="text-label text-muted">{year}</h2>
              <ol className="divide-y divide-line">
                {group.map(({ date, note }) => (
                  <DatedRow key={note.id} date={date} label={formatMonthDay(date)}>
                    <NoteContent
                      note={note}
                      stockName={note.securityId === null ? undefined : names.get(note.securityId)}
                    />
                  </DatedRow>
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
    </Page>
  )
}

async function loadOverview() {
  const [tags, counts, mine] = await Promise.all([
    api.listTags(),
    api.countNotesBySecurity(),
    api.listMySecurities(),
  ])
  return {
    tags,
    // 由多到少，不屬於個股的排最後
    securities: counts.toSorted(
      (a, b) =>
        Number(a.securityId === null) - Number(b.securityId === null) || b.count - a.count,
    ),
    names: new Map(mine.map(({ id, name }) => [id, name])),
  }
}

/** 更換條件時先顯示原本的結果，讀取完成才換掉，畫面不會閃爍 */
function useNotes(filter: NoteFilter) {
  const { data, error } = useApi(`notes-${JSON.stringify(filter)}`, async () =>
    (await api.listNotes(filter)).map((note) => ({ date: note.noteDate, note })),
  )
  const [shown, setShown] = useState(data)
  if (data && data !== shown) setShown(data)
  return { data: error ? data : (data ?? shown), error }
}

function Search({ onSearch }: { onSearch: (query: string) => void }) {
  const [text, setText] = useState('')
  return (
    <input
      type="search"
      aria-label="搜尋筆記"
      placeholder="搜尋標題與內文"
      autoComplete="off"
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        // 注音選字途中的內容不用來搜尋
        const { isComposing } = event.nativeEvent as InputEvent
        if (!isComposing) onSearch(event.target.value.trim())
      }}
      onCompositionEnd={(event) => onSearch(event.currentTarget.value.trim())}
      className="mt-5 h-11.5 w-full rounded-full bg-subtle px-5 text-body"
    />
  )
}

interface ToggleProps {
  isOn: boolean
  onChange: (isOn: boolean) => void
  className: string
  children: ReactNode
}

/** 再按一次取消的篩選條件 */
function Toggle({ isOn, onChange, className, children }: ToggleProps) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={() => onChange(!isOn)}
      className={cn(className, isOn ? 'bg-selected font-medium' : 'hover:bg-selected/50')}
    >
      {children}
    </button>
  )
}
