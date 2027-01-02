import { useState } from 'react'
import { type NoteInput, type NoteType, toApiError, type Transaction } from '@/api'
import { Card } from '@/components/card'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/field'
import { StockPicker } from '@/features/transactions/stock-picker'
import { formatDate, formatDecimal } from '@/lib/format'
import { noteTypeLabels, transactionTypeLabels } from '@/lib/labels'
import { refreshData } from '@/lib/use-api'
import { navigate } from '@/router'
import type { NoteData } from './note-page'
import type { NoteSession, NoteState } from './note-session'

const types = Object.entries(noteTypeLabels) as [NoteType, string][]

/** 右側的類型、日期、股票、相關交易與標籤 */
export function NoteFields({ data, state }: { data: NoteData; state: NoteState }) {
  const { session, mine, transactions } = data
  const { draft } = state
  const [security, setSecurity] = useState(data.security)
  // 輸入到一半的日期與標籤不一定完整，另外保留輸入的文字
  const [date, setDate] = useState(draft.noteDate)
  const [tags, setTags] = useState(draft.tags.join('、'))
  const linkable = transactions.filter((row) => canLink(row, draft))

  /** 換了類型或股票後，原本連結的交易可能不再適用 */
  function change(changes: Pick<Partial<NoteInput>, 'type' | 'securityId'>) {
    const next = { ...draft, ...changes }
    const linked = transactions.find((row) => row.id === draft.transactionId)
    const isKept = linked && canLink(linked, next)
    session.change({ ...changes, transactionId: isKept ? linked.id : null })
  }

  return (
    <>
      <Card>
        <div className="flex flex-col gap-3">
          <Field label="類型">
            <Select
              value={draft.type}
              onChange={(event) => change({ type: event.target.value as NoteType })}
            >
              {types.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="日期"
            error={date === '' ? `請填寫日期，目前仍是 ${formatDate(draft.noteDate)}` : null}
          >
            <Input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value)
                if (event.target.value) session.change({ noteDate: event.target.value })
              }}
            />
          </Field>
          <div>
            <StockPicker
              value={security}
              mine={mine}
              onChange={(picked) => {
                setSecurity(picked)
                change({ securityId: picked.id })
              }}
            />
            {security && (
              <Button
                variant="link"
                className="mt-1.5"
                onClick={() => {
                  setSecurity(null)
                  change({ securityId: null })
                }}
              >
                改為不屬於個股
              </Button>
            )}
          </div>
          <Field label="相關交易">
            <Select
              disabled={linkable.length === 0}
              value={draft.transactionId ?? ''}
              onChange={(event) =>
                session.change({ transactionId: Number(event.target.value) || null })
              }
            >
              <option value="">{linkable.length === 0 ? '沒有可連結的交易' : '不連結'}</option>
              {linkable.map((row) => (
                <option key={row.id} value={row.id}>
                  {describe(row)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="標籤" hint="多個標籤以「、」分開">
            <Input
              value={tags}
              autoComplete="off"
              onChange={(event) => {
                setTags(event.target.value)
                session.change({ tags: parseTags(event.target.value) })
              }}
            />
          </Field>
        </div>
      </Card>
      {state.id !== null && <RemoveNote session={session} />}
    </>
  )
}

/** 買進理由只能連到買進，賣出檢討只能連到賣出 */
function canLink({ securityId, type }: Transaction, note: NoteInput) {
  if (securityId !== note.securityId) return false
  if (note.type === 'buy_reason') return type === 'buy'
  if (note.type === 'sell_review') return type === 'sell'
  return true
}

function describe({ eventDate, type, sharesDelta }: Transaction) {
  const shares = sharesDelta === 0 ? '' : ` ${formatDecimal(String(Math.abs(sharesDelta)))} 股`
  return `${formatDate(eventDate)} ${transactionTypeLabels[type]}${shares}`
}

/** 以頓號、逗號或換行分開，可加上 # */
function parseTags(text: string) {
  const names = text.split(/[、,，\n]/).map((name) => name.trim().replace(/^[#＃]+\s*/, ''))
  return [...new Set(names.filter(Boolean))]
}

function RemoveNote({ session }: { session: NoteSession }) {
  const [isOpen, setIsOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isRemoving, setIsRemoving] = useState(false)

  async function remove() {
    setIsRemoving(true)
    setError(null)
    try {
      await session.remove()
      navigate({ page: 'notes' })
      refreshData()
    } catch (cause) {
      setError(toApiError(cause).message)
      setIsRemoving(false)
    }
  }

  return (
    <Card>
      <Button variant="link" onClick={() => setIsOpen(true)}>
        刪除這則筆記
      </Button>
      {isOpen && (
        <Dialog
          title="刪除筆記"
          // 刪除中不能離開，否則刪除後會從別的頁面跳回清單
          onClose={() => isRemoving || setIsOpen(false)}
          className="max-w-105"
        >
          <p>刪除後無法復原。</p>
          {error && (
            <p role="alert" className="mt-3 font-medium">
              無法刪除：{error}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={isRemoving}
              onClick={() => setIsOpen(false)}
            >
              取消
            </Button>
            <Button disabled={isRemoving} onClick={remove}>
              刪除
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </Card>
  )
}
