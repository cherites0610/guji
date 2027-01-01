import { ChevronDown } from 'lucide-react'
import { type ComponentProps, createContext, type ReactNode, use, useId } from 'react'
import { cn } from '@/lib/utils'

interface FieldProps {
  label: string
  hint?: ReactNode
  /** 有值時欄位標示為錯誤 */
  error?: string | null
  className?: string
  /** 一個 Input、Textarea 或 Select */
  children: ReactNode
}

const FieldContext = createContext<{
  id?: string
  'aria-invalid'?: true
  'aria-describedby'?: string
}>({})

/** 欄位名稱、說明與錯誤訊息，自動與裡面的輸入框關聯 */
export function Field({ label, hint, error, className, children }: FieldProps) {
  const id = useId()
  const message = error ?? hint
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-label text-muted">
        {label}
      </label>
      <FieldContext
        value={{
          id,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': message ? `${id}-message` : undefined,
        }}
      >
        {children}
      </FieldContext>
      {message && (
        <p
          id={`${id}-message`}
          role={error ? 'alert' : undefined}
          className={cn('text-label', error ? 'font-medium text-ink' : 'text-muted')}
        >
          {message}
        </p>
      )}
    </div>
  )
}

const control =
  'w-full min-w-0 rounded-item bg-subtle px-4 text-note aria-invalid:ring-2 aria-invalid:ring-ink disabled:opacity-50'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input {...use(FieldContext)} className={cn(control, 'h-11', className)} {...props} />
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      {...use(FieldContext)}
      className={cn(control, 'min-h-24 resize-none py-3', className)}
      {...props}
    />
  )
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select
        {...use(FieldContext)}
        className={cn(control, 'h-11 appearance-none pr-10', className)}
        {...props}
      />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2"
      />
    </div>
  )
}
