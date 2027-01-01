import { PlaceholderPage } from '@/components/page'

/** `noteId` 為 null 代表新筆記 */
export function NotePage({ noteId }: { noteId: number | null }) {
  return <PlaceholderPage title={noteId === null ? '寫筆記' : '編輯筆記'} />
}
