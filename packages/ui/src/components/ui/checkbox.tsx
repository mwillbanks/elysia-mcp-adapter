import type { InputHTMLAttributes } from 'react'

export interface CheckboxProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'checked' | 'onChange'
> {
  checked?: boolean
  onCheckedChange?(checked: boolean): void
}

/** Minimal checkbox. Click toggles via `onCheckedChange` so controlled state stays the source of truth. */
export function Checkbox({
  checked = false,
  onCheckedChange,
  className = '',
  ...props
}: CheckboxProps) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-checked={checked}
      className={`h-4 w-4 rounded border border-input ${className}`}
      {...props}
      onClick={(event) => {
        event.preventDefault()
        onCheckedChange?.(!checked)
      }}
      onChange={() => {}}
    />
  )
}
