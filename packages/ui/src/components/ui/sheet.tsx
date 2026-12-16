import { useRef, type ReactNode } from 'react'
import { useOverlayA11y } from './dialog.js'

export interface SheetProps {
  open: boolean
  onOpenChange?(open: boolean): void
  title?: string
  children: ReactNode
}

/** Minimal right-side sheet sharing the dialog overlay a11y behavior. */
export function Sheet({ open, onOpenChange, title, children }: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const close = onOpenChange ? () => onOpenChange(false) : undefined
  useOverlayA11y(panelRef, open, close)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-black/50" role="presentation">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-slot="sheet"
        className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col overflow-y-auto border-l border-border bg-popover p-6 text-popover-foreground shadow-lg focus:outline-none"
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
