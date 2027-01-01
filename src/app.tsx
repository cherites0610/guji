import type { ReactNode } from 'react'
import { api } from '@/api'
import { ErrorPage } from '@/components/page'
import { Sidebar } from '@/components/sidebar'
import { type AppDialog, useAppDialog } from '@/dialogs'
import { FirstRunPage } from '@/features/first-run/first-run-page'
import { NotePage } from '@/features/notes/note-page'
import { NotesPage } from '@/features/notes/notes-page'
import { OverviewPage } from '@/features/overview/overview-page'
import { SearchBox } from '@/features/search/search-box'
import { SecurityDialog } from '@/features/securities/security-dialog'
import { SettingsPage } from '@/features/settings/settings-page'
import { StockList } from '@/features/stock/stock-list'
import { StockPage } from '@/features/stock/stock-page'
import { TransactionDialog } from '@/features/transactions/transaction-dialog'
import { WatchDialog } from '@/features/watch/watch-dialog'
import { useApi } from '@/lib/use-api'
import { type Route, toHref, useRoute } from '@/router'

export function App() {
  const route = useRoute()
  const dialog = useAppDialog()
  const info = useApi('app-info', () => api.getAppInfo())

  // 已經開啟過就不因重新讀取失敗而換掉整個畫面，以免輸入到一半的內容不見
  const error = info.data ? info.data.startupError : info.error?.message
  if (error) {
    return (
      <Window>
        <ErrorPage title="無法開啟資料" message={error} />
      </Window>
    )
  }
  if (!info.data) return null

  return (
    <Window>
      <Sidebar route={route} search={<SearchBox />}>
        <StockList activeId={route.page === 'stock' ? route.securityId : null} />
      </Sidebar>
      {/* 換頁時重新建立，捲動位置與輸入內容才不會留到下一頁 */}
      <CurrentPage key={toHref(route)} route={route} />
      {dialog && <CurrentDialog key={JSON.stringify(dialog)} {...dialog} />}
    </Window>
  )
}

function Window({ children }: { children: ReactNode }) {
  return <div className="flex h-dvh gap-3 p-3">{children}</div>
}

function CurrentPage({ route }: { route: Route }) {
  switch (route.page) {
    case 'overview':
      return <Home />
    case 'stock':
      return <StockPage securityId={route.securityId} />
    case 'notes':
      return <NotesPage />
    case 'note':
      return <NotePage noteId={route.noteId} />
    case 'settings':
      return <SettingsPage />
  }
}

function Home() {
  const { data, error } = useApi('home', () => api.listMySecurities())
  if (error) return <ErrorPage title="無法讀取資料" message={error.message} />
  if (!data) return null
  return data.length === 0 ? <FirstRunPage /> : <OverviewPage />
}

function CurrentDialog(dialog: AppDialog) {
  switch (dialog.name) {
    case 'transaction':
      return <TransactionDialog {...dialog} />
    case 'watch':
      return <WatchDialog {...dialog} />
    case 'security':
      return <SecurityDialog {...dialog} />
  }
}
