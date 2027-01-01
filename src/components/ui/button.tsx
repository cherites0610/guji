import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** 連結要做成按鈕外觀時，直接套用在 `<a>` 上 */
export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center rounded-full font-medium whitespace-nowrap disabled:opacity-40',
  {
    variants: {
      variant: {
        primary: 'bg-ink text-on-ink not-disabled:hover:opacity-85',
        outline: 'border border-line bg-page not-disabled:hover:bg-subtle',
        link: 'rounded-none font-normal text-muted underline underline-offset-4 not-disabled:hover:text-ink',
      },
      size: { default: 'h-9 px-5 text-body', small: 'h-7 px-3 text-label' },
    },
    compoundVariants: [{ variant: 'link', class: 'h-auto px-0 text-label' }],
    defaultVariants: { variant: 'primary', size: 'default' },
  },
)

export function Button({
  className,
  variant,
  size,
  type = 'button',
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants>) {
  return (
    // oxlint-disable-next-line react/button-has-type
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
}
