import { type FormEvent, useRef, useState } from 'react'
import { type AppDialog, openDialog } from '@/dialogs'
import { navigate } from '@/router'
import { SearchResults } from './search-results'

export function SearchBox() {
  const [query, setQuery] = useState('')
  const [isActive, setIsActive] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // 注音選字途中的內容不用來搜尋
  const [keyword, setKeyword] = useState('')

  /** 焦點先回到搜尋框，對話框關閉後才有地方可以回去 */
  function close() {
    setQuery('')
    setKeyword('')
    input.current?.focus()
  }

  function openStock(securityId: number) {
    close()
    navigate({ page: 'stock', securityId })
  }

  function open(dialog: AppDialog) {
    close()
    openDialog(dialog)
  }

  return (
    // 接收裡面輸入框與按鈕的事件，表單本身不互動
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      onSubmit={submit}
      onFocus={() => setIsActive(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsActive(false)
      }}
      onKeyDown={(event) => {
        // 選字中的 Esc 是取消選字
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) close()
      }}
      className="relative"
    >
      <input
        ref={input}
        type="search"
        aria-label="搜尋股票"
        placeholder="搜尋代號或名稱"
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          const { isComposing } = event.nativeEvent as InputEvent
          if (!isComposing) setKeyword(event.target.value.trim())
        }}
        onCompositionEnd={(event) => setKeyword(event.currentTarget.value.trim())}
        className="h-9.5 w-full rounded-full bg-page px-4 text-label"
      />
      {isActive && keyword !== '' && (
        <SearchResults keyword={keyword} onOpenStock={openStock} onOpenDialog={open} />
      )}
    </form>
  )
}

/** 按 Enter 等於點第一個結果 */
function submit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  event.currentTarget.querySelector<HTMLButtonElement>('[data-result]')?.click()
}
