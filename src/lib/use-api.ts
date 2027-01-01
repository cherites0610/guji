import { useEffect, useEffectEvent, useState } from 'react'
import { type ApiError, toApiError } from '@/api'

const reloads = new Set<() => void>()

/** 寫入資料後呼叫，讓畫面上所有資料重新讀取 */
export function refreshData() {
  reloads.forEach((reload) => reload())
}

interface Result<T> {
  /** 第一次讀取完成前為 undefined；重新讀取時保留舊資料，避免閃爍 */
  data: T | undefined
  error: ApiError | null
}

/** 讀取資料。`key` 改變或呼叫 `refreshData()` 時重新讀取 */
export function useApi<T>(key: string, load: () => Promise<T>): Result<T> {
  const [result, setResult] = useState<Result<T> & { key: string }>()
  const run = useEffectEvent(load)

  useEffect(() => {
    // 只採用最後一次讀取的結果，避免較慢的舊結果蓋掉新的
    let latest = 0
    function reload() {
      latest += 1
      const request = latest
      function finish(next: Result<T>) {
        if (request === latest) setResult({ key, ...next })
      }
      run().then(
        (data) => finish({ data, error: null }),
        (error: unknown) => finish({ data: undefined, error: toApiError(error) }),
      )
    }
    reload()
    reloads.add(reload)
    return () => {
      latest += 1
      reloads.delete(reload)
    }
  }, [key])

  return result?.key === key ? result : { data: undefined, error: null }
}
