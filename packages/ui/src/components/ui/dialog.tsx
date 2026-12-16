import type { ReactNode } from 'react'

export interface DialogProps {
  open: boolean
  onOpenChange?(open: boolean): void
  title?: string
  children: ReactNode
}

/** Minimal dialog: overlay panel below the host app's theme root. No portal/radix dependency in v1. */
export function Dialog({ open, onOpenChange, title, children }: DialogProps) {
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-lg rounded-lg border border-border bg-popover p-6 text-popover-foreground shadow-lg"
      >
        {title ? <h2 className="mb-4 text-lg font-semibold">{title}</h2> : null}
        {children}
        <button
          type="button"
          className="mt-4 text-sm text-muted-foreground hover:text-foreground"
          onClick={() => onOpenChange?.(false)}
        >
          Close
        </button>
      </div>
    </div>
  )
}
