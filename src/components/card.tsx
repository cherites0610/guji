import type { ReactNode } from 'react'

interface CardProps {
  title?: string
  /** 標題右側的操作，例如「編輯」 */
  action?: ReactNode
  children: ReactNode
}

/** 右側欄的卡片 */
export function Card({ title, action, children }: CardProps) {
  return (
    <section className="rounded-card bg-page p-4.5">
      {title && (
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="font-bold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export interface SummaryRow {
  label: string
  value: ReactNode
}

/** 名稱在左、數值靠右的摘要列 */
export function SummaryList({ rows }: { rows: SummaryRow[] }) {
  return (
    <dl className="flex flex-col gap-1.5">
      {rows.map(({ label, value }) => (
        <div key={label} className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">{label}</dt>
          <dd className="text-right">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
