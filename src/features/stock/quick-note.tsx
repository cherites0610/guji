import { ChevronDown } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { api, type NoteType, type Security, toApiError } from '@/api'
import { Button } from '@/components/ui/button'
import { noteTypeLabels } from '@/lib/labels'
import { refreshData } from '@/lib/use-api'
import { toMarkdown } from './note-text'

const types = Object.entries(noteTypeLabels) as [NoteType, string][]

export function QuickNote({ security }: { security: Security }) {
  const [body, setBody] = useState('')
  const [type, setType] = useState<NoteType>('general')
  const [error, setError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    setIsSaving(true)
    setError(null)
    try {
      // 開著程式跨日時，畫面上的日期可能還是昨天
      const { today } = await api.getAppInfo()
      await api.createNote({
        securityId: security.id,
        transactionId: null,
        type,
        title: '',
        body: toMarkdown(body),
        noteDate: today,
        tags: [],
      })
      setBody('')
      setType('general')
      refreshData()
    } catch (cause) {
      setError(toApiError(cause).message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="mt-5 rounded-card bg-subtle px-5 py-3.5">
      <textarea
        aria-label="快速筆記"
        placeholder={`今天對${security.name}有什麼想法？`}
        value={body}
        readOnly={isSaving}
        onChange={(event) => setBody(event.target.value)}
        className="field-sizing-content block max-h-80 min-h-7 w-full resize-none text-note outline-none"
      />
      {error && (
        <p role="alert" className="text-label font-medium">
          無法儲存筆記：{error}
        </p>
      )}
      <div className="mt-2 -mr-2 flex items-center justify-between">
        <div className="relative">
          <select
            aria-label="筆記類型"
            value={type}
            onChange={(event) => setType(event.target.value as NoteType)}
            className="appearance-none rounded-item bg-subtle py-1 pr-5 text-label"
          >
            {types.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-0 size-3.5 -translate-y-1/2"
          />
        </div>
        <Button type="submit" disabled={isSaving || body.trim() === ''}>
          記下來
        </Button>
      </div>
    </form>
  )
}
