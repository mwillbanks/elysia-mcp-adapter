import type { ReactNode } from 'react'
import { Dialog } from '../components/ui/dialog.js'
import { Sheet } from '../components/ui/sheet.js'
import type { ViewPresentation } from './registry-parts.js'

/**
 * The one dialog/sheet/page chrome switch for generated CRUD presentations.
 * `navigate`/`none` render nothing (callers branch on those before mounting).
 * Page mode optionally repeats the title as a visible heading (`heading`),
 * for form surfaces whose content carries no heading of its own.
 */
export function PresentationChrome({
  presentation,
  open = true,
  onOpenChange,
  title,
  heading = false,
  showCloseButton,
  children
}: {
  presentation: ViewPresentation
  open?: boolean
  onOpenChange?(open: boolean): void
  title?: string
  heading?: boolean
  showCloseButton?: boolean
  children: ReactNode
}) {
  if (presentation === 'sheet') {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title={title}>
        {children}
      </Sheet>
    )
  }
  if (presentation === 'page') {
    if (!open) return null
    return (
      <section aria-label={title} className="rounded-md border border-border p-4">
        {heading && title ? <h3 className="mb-4 font-semibold">{title}</h3> : null}
        {children}
      </section>
    )
  }
  if (presentation === 'dialog') {
    return (
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        showCloseButton={showCloseButton}
      >
        {children}
      </Dialog>
    )
  }
  return null
}
