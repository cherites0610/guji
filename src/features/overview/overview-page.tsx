import { PlaceholderPage } from '@/components/page'
import { Button } from '@/components/ui/button'
import { openDialog } from '@/dialogs'

export function OverviewPage() {
  return (
    <PlaceholderPage
      title="總覽"
      action={<Button onClick={() => openDialog({ name: 'transaction' })}>新增交易</Button>}
    />
  )
}
