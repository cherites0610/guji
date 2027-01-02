// 原生的 datalist 無法限制只能選清單中的項目，因此自行實作；鍵盤操作由輸入框處理
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/click-events-have-key-events */
import { type KeyboardEvent, useId, useState } from 'react'
import { api, type Security } from '@/api'
import { Field, Input } from '@/components/ui/field'
import { useApi } from '@/lib/use-api'
import { cn } from '@/lib/utils'

const LIMIT = 20

interface StockPickerProps {
  value: Security | null
  onChange: (security: Security) => void
  /** 還沒輸入關鍵字時列出的股票 */
  mine: Security[]
  error?: string | null
}

const labelOf = ({ name, symbol }: Security) => `${name} ${symbol}`

/** 輸入代號或名稱選擇股票 */
export function StockPicker({ value, onChange, mine, error }: StockPickerProps) {
  const listId = useId()
  // null 代表沒有在輸入，顯示已選擇的股票
  const [query, setQuery] = useState<string | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [active, setActive] = useState(0)
  // 注音選字途中的內容不用來搜尋
  const [keyword, setKeyword] = useState('')
  const found = useApi(`pick-${keyword}`, async () =>
    keyword === '' ? mine : api.searchSecurities(keyword, LIMIT),
  )
  const options = found.data ?? []

  function close() {
    setQuery(null)
    setKeyword('')
    setIsOpen(false)
    setActive(0)
  }

  function search(text: string) {
    setKeyword(text.trim())
    setActive(0)
    setIsOpen(true)
  }

  function pick(security: Security) {
    onChange(security)
    close()
  }

  function onKeyDown(event: KeyboardEvent) {
    // 選字中的按鍵屬於輸入法
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!isOpen) setIsOpen(true)
      else if (options.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive((active + step + options.length) % options.length)
      }
    } else if (event.key === 'Enter' && isOpen) {
      event.preventDefault()
      const option = options[active]
      if (option) pick(option)
    } else if (event.key === 'Escape') close()
  }

  const current = options[active]
  return (
    <div className="relative">
      <Field label="股票" error={error}>
        <Input
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={isOpen && current ? `${listId}-${current.id}` : undefined}
          autoComplete="off"
          placeholder="輸入代號或名稱"
          value={query ?? (value ? labelOf(value) : '')}
          onChange={(event) => {
            setQuery(event.target.value)
            if (!(event.nativeEvent as InputEvent).isComposing) search(event.target.value)
          }}
          onCompositionEnd={(event) => search(event.currentTarget.value)}
          onFocus={(event) => event.target.select()}
          onClick={() => setIsOpen(true)}
          onBlur={close}
          onKeyDown={onKeyDown}
        />
      </Field>
      {isOpen && found.error && (
        <p role="alert" className="mt-1.5 text-label font-medium">
          無法搜尋：{found.error.message}
        </p>
      )}
      {isOpen && found.data && (
        <div
          // 點選項目時焦點留在輸入框，才不會先關閉
          onMouseDown={(event) => event.preventDefault()}
          role="presentation"
          className="absolute top-17.5 right-0 left-0 z-10 max-h-60 overflow-y-auto rounded-section border border-line bg-page p-1.5 shadow-popup"
        >
          {options.length === 0 && (
            <p className="px-3 py-1.5 text-muted">
              {keyword === '' ? '輸入代號或名稱來搜尋。' : `找不到「${keyword}」。`}
            </p>
          )}
          <div id={listId} role="listbox" aria-label="股票">
            {options.map((security, index) => (
              <div
                key={security.id}
                id={`${listId}-${security.id}`}
                ref={(element) => {
                  if (index === active) element?.scrollIntoView({ block: 'nearest' })
                }}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                onClick={() => pick(security)}
                onMouseMove={() => setActive(index)}
                className={cn('rounded-item px-3 py-1.5', index === active && 'bg-subtle')}
              >
                {security.name} <span className="text-muted">{security.symbol}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
