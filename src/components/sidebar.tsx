import type { ReactNode } from 'react'
import { type Route, toHref } from '@/router'
import { cn } from '@/lib/utils'

const pages = [
  { label: '總覽', route: { page: 'overview' } },
  { label: '所有筆記', route: { page: 'notes' } },
  { label: '設定', route: { page: 'settings' } },
] as const satisfies { label: string; route: Route }[]

interface SidebarProps {
  route: Route
  search: ReactNode
  /** 股票清單 */
  children: ReactNode
}

export function Sidebar({ route, search, children }: SidebarProps) {
  const currentPage = route.page === 'note' ? 'notes' : route.page
  return (
    <div className="flex w-48 shrink-0 flex-col gap-3">
      {/* 放在捲動範圍外，搜尋結果才能超出左側欄 */}
      {search}
      <nav aria-label="主選單" className="-m-1 min-h-0 flex-1 overflow-y-auto p-1">
        <ul>
          {pages.map(({ label, route: target }) => (
            <li key={label}>
              <SidebarLink route={target} active={target.page === currentPage}>
                {label}
              </SidebarLink>
            </li>
          ))}
        </ul>
        {children}
      </nav>
    </div>
  )
}

/** 一組股票，例如「持有中」。沒有股票時不顯示 */
export function SidebarGroup({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: ReactNode
}) {
  if (count === 0) return null
  return (
    <section className="mt-4">
      <h2 className="flex justify-between px-3 py-1 text-label text-muted">
        {title}
        <span>{count}</span>
      </h2>
      <ul>{children}</ul>
    </section>
  )
}

interface SidebarStockProps {
  securityId: number
  name: string
  symbol: string
  active: boolean
  /** 右側的數值，例如報酬率或距離目標價 */
  detail?: ReactNode
}

export function SidebarStock({ securityId, name, symbol, active, detail }: SidebarStockProps) {
  return (
    <li>
      <SidebarLink route={{ page: 'stock', securityId }} active={active}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          <span className="block text-label text-muted">{symbol}</span>
        </span>
        <span className="text-label text-muted">{detail}</span>
      </SidebarLink>
    </li>
  )
}

function SidebarLink({
  route,
  active,
  children,
}: {
  route: Route
  active: boolean
  children: ReactNode
}) {
  return (
    <a
      href={toHref(route)}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2 rounded-item px-3 py-2',
        active ? 'bg-selected font-medium' : 'hover:bg-selected/50',
      )}
    >
      {children}
    </a>
  )
}
