import { useState } from 'react'
import { api, validationError } from '@/api'
import { Dialog } from '@/components/ui/dialog'
import { type AppDialog, closeDialog } from '@/dialogs'
import { useApi } from '@/lib/use-api'
import { EndWatch } from './end-watch'
import { WatchForm } from './watch-form'

type Props = Extract<AppDialog, { name: 'watch' }>

/** 開啟對話框時的資料 */
export type WatchData = Awaited<ReturnType<typeof load>>

export function WatchDialog(props: Props) {
  const { data, error } = useApi('watch-dialog', () => load(props))
  if (data) return <Loaded data={data} />
  if (!error) return null
  return (
    <Dialog title="無法開啟觀察" onClose={closeDialog} className="max-w-105">
      <p role="alert">{error.message}</p>
    </Dialog>
  )
}

async function load({ watchEntryId, securityId }: Props) {
  const [{ today }, mine, entries] = await Promise.all([
    api.getAppInfo(),
    api.listMySecurities(),
    api.listWatchEntries(),
  ])
  const editing = entries.find((entry) => entry.id === watchEntryId) ?? null
  if (watchEntryId !== undefined && !editing) {
    throw validationError('not_found', '這筆觀察不存在')
  }
  const stockId = editing?.securityId ?? securityId
  return {
    today,
    /** 持有過、觀察過或寫過筆記的股票 */
    mine,
    editing,
    security: stockId === undefined ? null : await api.getSecurity(stockId),
  }
}

function Loaded({ data: latest }: { data: WatchData }) {
  // 儲存後畫面會重新讀取，對話框仍以開啟時的資料為準
  const [data] = useState(latest)
  const [isEnding, setIsEnding] = useState(false)
  const { editing, security, today } = data
  const title = editing ? '編輯觀察' : '加入觀察'
  return (
    <Dialog
      title={isEnding ? '結束觀察' : title}
      onClose={closeDialog}
      className={isEnding ? 'max-w-105' : 'max-w-140'}
    >
      {/* 取消結束後回到原本的表單，輸入到一半的內容要保留 */}
      <div hidden={isEnding}>
        <WatchForm data={data} onEnd={() => setIsEnding(true)} />
      </div>
      {isEnding && editing && security && (
        <EndWatch
          watch={editing}
          security={security}
          today={today}
          onCancel={() => setIsEnding(false)}
        />
      )}
    </Dialog>
  )
}
