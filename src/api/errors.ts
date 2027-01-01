/** 資料不合規則：使用者改正輸入後可再試 */
export type ValidationCode =
  /** 格式或內容錯誤 */
  | 'invalid'
  /** 已有相同資料 */
  | 'duplicate'
  /** 資料不存在，可能已被刪除 */
  | 'not_found'

/** Rust 與假資料共用的錯誤格式 */
export type ApiErrorData =
  | {
      kind: 'validation'
      code: ValidationCode
      message: string
      /** 對應的輸入欄位，例如 `eventDate` */
      field: string | null
    }
  /** 系統錯誤：例如磁碟空間不足、資料庫損毀 */
  | { kind: 'system'; message: string }

export class ApiError extends Error {
  override name = 'ApiError'

  constructor(readonly data: ApiErrorData) {
    super(data.message)
  }
}

export function validationError(
  code: ValidationCode,
  message: string,
  field: string | null = null,
) {
  return new ApiError({ kind: 'validation', code, message, field })
}

/** 把任何錯誤轉成固定格式；無法辨識的一律視為系統錯誤 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (isApiErrorData(error)) return new ApiError(error)
  const message = error instanceof Error ? error.message : String(error)
  return new ApiError({ kind: 'system', message })
}

function isApiErrorData(value: unknown): value is ApiErrorData {
  if (typeof value !== 'object' || value === null) return false
  if (!('kind' in value && 'message' in value && typeof value.message === 'string')) return false
  return (
    value.kind === 'system' || (value.kind === 'validation' && 'code' in value && 'field' in value)
  )
}
