import { Dialog } from '@/components/ui/dialog'
import { type AppDialog, closeDialog } from '@/dialogs'

type Props = Extract<AppDialog, { name: 'watch' }>

export function WatchDialog({ watchEntryId }: Props) {
  return (
    <Dialog title={watchEntryId === undefined ? '加入觀察' : '編輯觀察'} onClose={closeDialog}>
      <p className="text-muted">這個畫面還在製作。</p>
    </Dialog>
  )
}
