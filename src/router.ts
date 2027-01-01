import { useSyncExternalStore } from 'react'

export type Route =
  | { page: 'overview' }
  | { page: 'stock'; securityId: number }
  | { page: 'notes' }
  /** null 代表新筆記 */
  | { page: 'note'; noteId: number | null }
  | { page: 'settings' }

export function parseRoute(hash: string): Route {
  const [, page, id, ...rest] = hash.replace(/^#/, '').split('/')
  const number = /^[1-9]\d*$/.test(id ?? '') ? Number(id) : null
  if (rest.length > 0) return { page: 'overview' }
  if (page === 'stocks' && number !== null) return { page: 'stock', securityId: number }
  if (page === 'notes' && id === undefined) return { page: 'notes' }
  if (page === 'notes' && id === 'new') return { page: 'note', noteId: null }
  if (page === 'notes' && number !== null) return { page: 'note', noteId: number }
  if (page === 'settings' && id === undefined) return { page: 'settings' }
  return { page: 'overview' }
}

/** 供 `<a href>` 使用 */
export function toHref(route: Route): string {
  switch (route.page) {
    case 'overview':
      return '#/'
    case 'stock':
      return `#/stocks/${route.securityId}`
    case 'notes':
      return '#/notes'
    case 'note':
      return `#/notes/${route.noteId ?? 'new'}`
    case 'settings':
      return '#/settings'
  }
}

export function navigate(route: Route) {
  window.location.hash = toHref(route)
}

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => window.location.hash))
}
