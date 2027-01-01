import { Dialog } from '@/components/ui/dialog'
import { type AppDialog, closeDialog } from '@/dialogs'

type Props = Extract<AppDialog, { name: 'transaction' }>

export function TransactionDialog({ transactionId }: Props) {
  return (
    <Dialog title={transactionId === undefined ? '新增交易' : '修改交易'} onClose={closeDialog}>
      <p className="text-muted">這個畫面還在製作。</p>
    </Dialog>
  )
}
