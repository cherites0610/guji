import { X } from 'lucide-react'
import { Dialog as Radix } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** 開啟對話框之前的焦點。從對話框直接開啟另一個時，沿用最初的位置 */
let opener: Element | null = null

interface DialogProps {
  title: string
  /** 按 `Esc` 或右上角關閉時呼叫 */
  onClose: () => void
  className?: string
  children: ReactNode
}

/**
 * 顯示期間焦點只會在對話框內移動，關閉後回到原本的位置。
 * 點擊外側不會關閉，避免輸入到一半的內容不見
 */
export function Dialog({ title, onClose, className, children }: DialogProps) {
  return (
    <Radix.Root open onOpenChange={(open) => open || onClose()}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 grid place-items-center bg-scrim p-6">
          <Radix.Content
            aria-describedby={undefined}
            // Radix 只會還原到自己的 Trigger，這裡從任何地方都能開啟，所以自行記住
            onOpenAutoFocus={() => {
              // 前一個對話框已經移除，焦點落在 body
              if (document.activeElement !== document.body) opener = document.activeElement
            }}
            onCloseAutoFocus={() => {
              if (opener instanceof HTMLElement) opener.focus()
            }}
            // 裡面有展開的選單時，Esc 只收起選單；選字中的 Esc 則是取消選字
            onEscapeKeyDown={(event) => {
              const isExpanded = document.activeElement?.ariaExpanded === 'true'
              if (isExpanded || event.isComposing) event.preventDefault()
            }}
            onInteractOutside={(event) => event.preventDefault()}
            className={cn(
              'relative flex max-h-full w-full max-w-193 flex-col overflow-hidden rounded-page bg-page outline-none',
              className,
            )}
          >
            <div className="overflow-y-auto p-6">
              <Radix.Title className="mb-4 pr-12 text-dialog font-bold">{title}</Radix.Title>
              {children}
            </div>
            <Radix.Close
              aria-label="關閉"
              className="absolute top-5 right-5 grid size-9 place-items-center rounded-full bg-page hover:bg-subtle"
            >
              <X aria-hidden className="size-5" />
            </Radix.Close>
          </Radix.Content>
        </Radix.Overlay>
      </Radix.Portal>
    </Radix.Root>
  )
}

/** 對話框最下方的按鈕，靠右排列 */
export function DialogFooter({ children }: { children: ReactNode }) {
  return <div className="mt-6 flex justify-end gap-2">{children}</div>
}
