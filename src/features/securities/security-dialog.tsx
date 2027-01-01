import { Dialog } from '@/components/ui/dialog'
import { type AppDialog, closeDialog } from '@/dialogs'

type Props = Extract<AppDialog, { name: 'security' }>

export function SecurityDialog({ securityId }: Props) {
  return (
    <Dialog title={securityId === undefined ? '手動新增股票' : '修改股票'} onClose={closeDialog}>
      <p className="text-muted">這個畫面還在製作。</p>
    </Dialog>
  )
}
