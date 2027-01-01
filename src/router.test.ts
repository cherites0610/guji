import { expect, it } from 'vitest'
import { parseRoute, type Route, toHref } from './router'

it('每個畫面的網址可以來回轉換', () => {
  const routes: Route[] = [
    { page: 'overview' },
    { page: 'stock', securityId: 12 },
    { page: 'notes' },
    { page: 'note', noteId: 3 },
    { page: 'note', noteId: null },
    { page: 'settings' },
  ]
  for (const route of routes) expect(parseRoute(toHref(route))).toEqual(route)
})

it('無法辨識的網址回到總覽', () => {
  for (const hash of ['', '#', '#/stocks', '#/stocks/abc', '#/stocks/1/2', '#/notes/0', '#/x']) {
    expect(parseRoute(hash)).toEqual({ page: 'overview' })
  }
})
