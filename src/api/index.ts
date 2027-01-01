import { createMockApi } from './mock'
import type { Api } from './types'

export * from './errors'
export type * from './types'

/** 網址加上 `?data=empty` 可查看完全空白的情境 */
const scenario = new URLSearchParams(globalThis.location?.search).get('data')

// 任務 20 接上 Tauri 之前，一律使用假資料
export const api: Api = createMockApi(scenario === 'empty' ? 'empty' : 'sample')
