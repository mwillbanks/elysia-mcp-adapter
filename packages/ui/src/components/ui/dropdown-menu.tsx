import { useState, type ReactNode } from 'react'
import { Button } from './button.js'

export function DropdownMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="relative inline-block">
      <Button
        variant="ghost"
        size="sm"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        ...
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-1 min-w-36 rounded-md border border-input bg-background p-1 shadow-md"
        >
          {children}
        </div>
      ) : null}
    </span>
  )
}

export function DropdownMenuItem({
  children,
  onSelect
}: {
  children: ReactNode
  onSelect(): void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className="flex w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
      onClick={onSelect}
    >
      {children}
    </button>
  )
}
