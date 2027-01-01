import type { ReactNode } from 'react'

interface PageProps {
  /** 右側的摘要卡片，省略則中間內容占滿 */
  aside?: ReactNode
  children: ReactNode
}

/** 左側清單以外的版面：中間內容與右側卡片各自捲動 */
export function Page({ aside, children }: PageProps) {
  return (
    <>
      <main className="min-w-0 flex-1 overflow-hidden rounded-page bg-page">
        <div className="h-full overflow-y-auto p-7">{children}</div>
      </main>
      {aside && (
        <aside className="flex w-63 shrink-0 flex-col gap-2.5 overflow-y-auto rounded-card">
          {aside}
        </aside>
      )}
    </>
  )
}

/** 還沒完成的畫面 */
export function PlaceholderPage({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <Page>
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-title font-bold">{title}</h1>
        {action}
      </div>
      <p className="mt-2 text-muted">這個畫面還在製作。</p>
    </Page>
  )
}

/** 無法顯示內容時的說明 */
export function ErrorPage({ title, message }: { title: string; message: string }) {
  return (
    <Page>
      <div role="alert">
        <h1 className="text-title font-bold">{title}</h1>
        <p className="mt-2 text-note whitespace-pre-wrap">{message}</p>
      </div>
    </Page>
  )
}
