import type { ReactNode } from 'react'

interface SettingsSectionProps {
  title: string
  /** 最下方的說明 */
  note?: string
  /** 操作完成的訊息 */
  message?: string | null
  error?: string | false | null
  children: ReactNode
}

/** 一組設定，例如「備份」 */
export function SettingsSection({ title, note, message, error, children }: SettingsSectionProps) {
  return (
    <section className="mt-8">
      <h2 className="mb-1 font-bold">{title}</h2>
      <ul>{children}</ul>
      {note && <p className="mt-2.5 text-label text-muted">{note}</p>}
      {/* 先放在畫面上，內容出現時螢幕閱讀器才會朗讀 */}
      <output className="block text-label font-medium break-all">
        {message && <span className="mt-2.5 block">{message}</span>}
      </output>
      {error && (
        <p role="alert" className="mt-2.5 text-label font-medium">
          {error}
        </p>
      )}
    </section>
  )
}

interface SettingsRowProps {
  title: ReactNode
  description?: ReactNode
  /** 右側的輸入框、按鈕或狀態 */
  children: ReactNode
}

export function SettingsRow({ title, description, children }: SettingsRowProps) {
  return (
    <li className="flex min-h-16 items-center justify-between gap-6 border-b border-line py-3">
      <div className="min-w-0">
        <div>{title}</div>
        {description && <p className="text-label text-muted">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  )
}
