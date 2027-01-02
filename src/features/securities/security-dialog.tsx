import { useState } from 'react'
import { api, type Security } from '@/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { type AppDialog, closeDialog, openDialog } from '@/dialogs'
import { useApi } from '@/lib/use-api'
import { focus } from '@/lib/utils'
import { SecurityForm } from './security-form'

type Props = Extract<AppDialog, { name: 'security' }>

export function SecurityDialog({ securityId }: Props) {
  return securityId === undefined ? <AddSecurity /> : <EditSecurity securityId={securityId} />
}

function AddSecurity() {
  const [added, setAdded] = useState<Security | null>(null)
  if (!added) {
    return (
      <Dialog title="手動新增股票" onClose={closeDialog} className="max-w-140">
        <SecurityForm security={null} onSaved={setAdded} />
      </Dialog>
    )
  }
  const securityId = added.id
  return (
    <Dialog title={`已新增${added.name}`} onClose={closeDialog} className="max-w-140">
      <p>有交易、筆記或觀察之後，才會出現在左側清單。</p>
      <DialogFooter>
        <Button variant="outline" onClick={closeDialog}>
          先不用
        </Button>
        <Button
          variant="outline"
          onClick={() => openDialog({ name: 'transaction', securityId, transactionType: 'buy' })}
        >
          記一筆買進
        </Button>
        <Button ref={focus} onClick={() => openDialog({ name: 'watch', securityId })}>
          加入觀察
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

function EditSecurity({ securityId }: { securityId: number }) {
  const { data, error } = useApi('security-dialog', () => api.getSecurity(securityId))
  if (data) {
    return (
      <Dialog title="修改股票" onClose={closeDialog} className="max-w-140">
        <SecurityForm security={data} onSaved={closeDialog} />
      </Dialog>
    )
  }
  if (!error) return null
  return (
    <Dialog title="無法修改股票" onClose={closeDialog} className="max-w-105">
      <p role="alert">{error.message}</p>
    </Dialog>
  )
}
