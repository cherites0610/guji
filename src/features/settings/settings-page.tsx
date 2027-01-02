import { useState } from 'react'
import { api } from '@/api'
import { ErrorPage, Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import { useApi } from '@/lib/use-api'
import { BackupSettings } from './backup-settings'
import { FeeSettings } from './fee-settings'
import { MarketSettings } from './market-settings'
import { SettingsRow, SettingsSection } from './settings-section'

export function SettingsPage() {
  const { data, error } = useApi('settings', load)
  const [restoreCount, setRestoreCount] = useState(0)
  if (error && !data) return <ErrorPage title="無法顯示設定" message={error.message} />
  if (!data) return null
  const { info, account, markets } = data
  return (
    <Page>
      <div className="max-w-166">
        <h1 className="text-title font-bold">設定</h1>
        {error && (
          <p role="alert" className="mt-4">
            無法更新畫面：{error.message}
          </p>
        )}
        {account && <FeeSettings account={account} restoreCount={restoreCount} />}
        <MarketSettings markets={markets} />
        <BackupSettings
          lastBackupDate={info.lastBackupDate}
          onRestored={() => setRestoreCount((count) => count + 1)}
        />
        <About version={info.version} />
      </div>
    </Page>
  )
}

async function load() {
  const [info, [account], markets] = await Promise.all([
    api.getAppInfo(),
    api.listAccounts(),
    api.getMarketStatus(),
  ])
  return { info, account, markets }
}

function About({ version }: { version: string }) {
  const [hasFailed, setHasFailed] = useState(false)
  return (
    <SettingsSection
      title="關於"
      note="股價資料來自臺灣證券交易所與證券櫃檯買賣中心，依政府資料開放授權條款第 1 版使用。"
      error={hasFailed && '無法開啟瀏覽器，原始碼在 https://github.com/cherites0610/guji'}
    >
      <SettingsRow title={`股記 ${version}`} description="以 GPL-3.0 授權的開源軟體">
        <Button
          variant="outline"
          onClick={() =>
            api.openSourceCode().then(
              () => setHasFailed(false),
              () => setHasFailed(true),
            )
          }
        >
          查看原始碼
        </Button>
      </SettingsRow>
    </SettingsSection>
  )
}
