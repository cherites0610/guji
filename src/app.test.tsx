import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { App } from './app'

it('不需要 Tauri 就能開啟畫面', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () => root.render(<App />))
  expect(container.querySelector('main')).not.toBeNull()
  await act(async () => root.unmount())
})
