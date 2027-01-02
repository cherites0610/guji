import { useState } from 'react'
import { api, type Security, validationError } from '@/api'
import { Dialog } from '@/components/ui/dialog'
import { type AppDialog, closeDialog } from '@/dialogs'
import { useApi } from '@/lib/use-api'
import { RemoveTransaction } from './remove-transaction'
import { SoldOut } from './sold-out'
import { TransactionForm } from './transaction-form'

type Props = Extract<AppDialog, { name: 'transaction' }>

/** 開啟對話框時的資料 */
export type TransactionData = Awaited<ReturnType<typeof load>>

export function TransactionDialog(props: Props) {
  const { data, error } = useApi('transaction-dialog', () => load(props))
  if (data) return <Loaded data={data} transactionType={props.transactionType} />
  if (!error) return null
  return (
    <Dialog title="無法開啟交易" onClose={closeDialog} className="max-w-105">
      <p role="alert">{error.message}</p>
    </Dialog>
  )
}

async function load({ transactionId, securityId }: Props) {
  const [info, [firstAccount, ...otherAccounts], mine, transactions, notes, watchEntries] =
    await Promise.all([
      api.getAppInfo(),
      api.listAccounts(),
      api.listMySecurities(),
      api.listTransactions(),
      api.listNotes(),
      api.listWatchEntries(),
    ])
  const editing = transactions.find((row) => row.id === transactionId) ?? null
  if (transactionId !== undefined && !editing) {
    throw validationError('not_found', '這筆交易不存在，可能已被刪除')
  }
  if (!firstAccount) throw validationError('not_found', '沒有可以記帳的帳戶')
  const stockId = editing?.securityId ?? securityId
  return {
    today: info.today,
    account: otherAccounts.find((account) => account.id === editing?.accountId) ?? firstAccount,
    /** 持有過、觀察過或寫過筆記的股票 */
    mine,
    /** 一開始選擇的股票 */
    security: stockId === undefined ? null : await api.getSecurity(stockId),
    transactions,
    notes,
    watchEntries,
    editing,
  }
}

interface LoadedProps extends Pick<Props, 'transactionType'> {
  data: TransactionData
}

function Loaded({ data: latest, transactionType }: LoadedProps) {
  // 儲存後畫面會重新讀取，對話框仍以開啟時的資料為準
  const [data] = useState(latest)
  const [isRemoving, setIsRemoving] = useState(false)
  const [soldOut, setSoldOut] = useState<Security>()
  const { editing, security } = data

  if (soldOut) {
    const { name, id } = soldOut
    const watch = data.watchEntries.find((row) => row.securityId === id && row.endedDate === null)
    return (
      <Dialog title={`${name}已全部賣出`} onClose={closeDialog} className="max-w-105">
        <SoldOut security={soldOut} watch={watch ?? null} />
      </Dialog>
    )
  }
  const title = editing ? '修改交易' : '新增交易'
  return (
    <Dialog
      title={isRemoving ? '刪除交易' : title}
      onClose={closeDialog}
      className={isRemoving ? 'max-w-120' : undefined}
    >
      {/* 取消刪除後回到原本的表單，輸入到一半的內容要保留 */}
      <div hidden={isRemoving}>
        <TransactionForm
          data={data}
          transactionType={transactionType}
          onRemove={() => setIsRemoving(true)}
          onSoldOut={setSoldOut}
        />
      </div>
      {isRemoving && editing && security && (
        <RemoveTransaction
          data={data}
          transaction={editing}
          security={security}
          onCancel={() => setIsRemoving(false)}
        />
      )}
    </Dialog>
  )
}
