import { PlaceholderPage } from '@/components/page'
import { buttonVariants } from '@/components/ui/button'
import { toHref } from '@/router'

export function NotesPage() {
  return (
    <PlaceholderPage
      title="所有筆記"
      action={
        <a href={toHref({ page: 'note', noteId: null })} className={buttonVariants()}>
          寫筆記
        </a>
      }
    />
  )
}
