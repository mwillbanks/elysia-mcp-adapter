import { useEffect, useRef, type ReactNode, type RefObject } from 'react'

export interface DialogProps {
  open: boolean
  onOpenChange?(open: boolean): void
  title?: string
  children: ReactNode
  /** Hide the built-in bottom Close button (e.g. when the content already
   * provides Cancel/Confirm actions). Escape and overlay close still work. */
  showCloseButton?: boolean
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusablesWithin(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('disabled')
  )
}

/**
 * Minimal overlay a11y: focus moves into the panel on open and back to the
 * previously focused element on close, Escape closes, Tab is trapped inside.
 */
export function useOverlayA11y(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: (() => void) | undefined
): void {
  // Latest callback via ref so parent re-renders (inline onClose identities)
  // don't retrigger the effect's cleanup/focus-restore cycle.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const panel = ref.current
    if (!panel) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const first = focusablesWithin(panel)[0]
    ;(first ?? panel).focus()

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current?.()
        return
      }
      if (e.key !== 'Tab') return
      const items = focusablesWithin(panel)
      if (!items.length) {
        e.preventDefault()
        return
      }
      const firstItem = items[0]!
      const lastItem = items[items.length - 1]!
      if (e.shiftKey && document.activeElement === firstItem) {
        e.preventDefault()
        lastItem.focus()
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault()
        firstItem.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus()
    }
  }, [open, ref])
}

/** Minimal dialog: overlay panel below the host app's theme root. No portal/radix dependency in v1. */
export function Dialog({ open, onOpenChange, title, children, showCloseButton }: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const close = onOpenChange ? () => onOpenChange(false) : undefined
  useOverlayA11y(panelRef, open, close)
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4"
      role="presentation"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-lg rounded-lg border border-border bg-popover p-6 text-popover-foreground shadow-lg focus:outline-none"
      >
        {title ? <h2 className="mb-4 text-lg font-semibold">{title}</h2> : null}
        {children}
        {showCloseButton !== false ? (
          <button
            type="button"
            className="mt-4 text-sm text-muted-foreground hover:text-foreground"
            onClick={() => onOpenChange?.(false)}
          >
            Close
          </button>
        ) : null}
      </div>
    </div>
  )
}
