import { useRef, useState } from 'react'
import { api, toApiError } from '@/api'
import { refreshData } from '@/lib/use-api'

/** 立即更新收盤價與股票清單。單一市場失敗的原因在 `MarketStatus`，這裡只有系統錯誤 */
export function useMarketUpdate() {
  const [isUpdating, setIsUpdating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isLocked = useRef(false)

  async function update() {
    if (isLocked.current) return
    isLocked.current = true
    setIsUpdating(true)
    setError(null)
    try {
      await api.updateMarket()
    } catch (cause) {
      setError(toApiError(cause).message)
    }
    refreshData()
    setIsUpdating(false)
    isLocked.current = false
  }

  return { isUpdating, error, update }
}
