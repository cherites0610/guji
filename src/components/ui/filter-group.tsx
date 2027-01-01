import { ToggleGroup } from 'radix-ui'

interface FilterGroupProps<T extends string> {
  /** 給螢幕閱讀器的名稱，例如「筆記類型」 */
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}

/** 膠囊形的單選按鈕，用於篩選與切換類型 */
export function FilterGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: FilterGroupProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      // 再按一次已選的項目會傳回空字串，維持原本的選擇
      onValueChange={(next) => next && onChange(next as T)}
      className="flex flex-wrap gap-1"
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className="h-8 rounded-full px-3.5 text-body text-muted hover:text-ink data-[state=on]:bg-selected data-[state=on]:font-medium data-[state=on]:text-ink"
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}
