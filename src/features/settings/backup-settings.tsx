import { useRef, useState } from 'react'
import { api, type IsoDate, toApiError } from '@/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { formatDate } from '@/lib/format'
import { refreshData } from '@/lib/use-api'
import { SettingsRow, SettingsSection } from './settings-section'

interface BackupSettingsProps {
  lastBackupDate: IsoDate | null
  onRestored: () => void
}

export function BackupSettings({ lastBackupDate, onRestored }: BackupSettingsProps) {
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** 選好、等待確認的備份檔 */
  const [path, setPath] = useState<string | null>(null)
  const isLocked = useRef(false)

  /** 選檔視窗開啟期間不執行其他操作。不停用按鈕，關閉視窗後焦點才能回到原處 */
  async function run(action: () => Promise<void>) {
    if (isLocked.current) return
    isLocked.current = true
    setMessage(null)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(toApiError(cause).message)
    }
    isLocked.current = false
  }

  const backUp = () =>
    run(async () => {
      const saved = await api.createBackup()
      if (saved === null) return
      refreshData()
      setMessage(`已備份到 ${saved}`)
    })
  const choose = () => run(async () => setPath(await api.chooseBackup()))

  return (
    <SettingsSection title="備份" message={message} error={error}>
      <SettingsRow
        title="備份到檔案"
        description={lastBackupDate ? `上次備份：${formatDate(lastBackupDate)}` : '還沒有備份過'}
      >
        <Button variant="outline" onClick={backUp}>
          立即備份
        </Button>
      </SettingsRow>
      <SettingsRow title="從備份還原" description="會取代目前所有資料，還原前會先自動備份一次">
        <Button variant="outline" onClick={choose}>
          選擇檔案
        </Button>
      </SettingsRow>
      {path !== null && (
        <RestoreDialog
          path={path}
          onClose={() => setPath(null)}
          onRestored={() => {
            setPath(null)
            onRestored()
            setMessage(`已從 ${path} 還原`)
          }}
        />
      )}
    </SettingsSection>
  )
}

interface RestoreDialogProps {
  path: string
  onClose: () => void
  onRestored: () => void
}

function RestoreDialog({ path, onClose, onRestored }: RestoreDialogProps) {
  const [error, setError] = useState<string | null>(null)
  const [isRestoring, setIsRestoring] = useState(false)
  const isLocked = useRef(false)

  async function restore() {
    if (isLocked.current) return
    isLocked.current = true
    setIsRestoring(true)
    setError(null)
    try {
      await api.restoreBackup(path)
      refreshData()
      onRestored()
    } catch (cause) {
      setError(toApiError(cause).message)
      setIsRestoring(false)
      isLocked.current = false
    }
  }

  return (
    <Dialog
      title="從備份還原"
      // 還原無法中途取消
      onClose={() => isLocked.current || onClose()}
      className="max-w-105"
    >
      <p>目前所有的交易、筆記、觀察與設定，都會換成這個備份的內容。還原前會先自動備份一次。</p>
      <p className="mt-4 rounded-section bg-subtle px-4.5 py-3 break-all">{path}</p>
      {error && (
        <p role="alert" className="mt-4 font-medium">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" disabled={isRestoring} onClick={onClose}>
          取消
        </Button>
        <Button disabled={isRestoring} onClick={restore}>
          {isRestoring ? '還原中…' : '還原'}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
