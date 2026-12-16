import { useState, type ReactNode } from 'react'
import { McpUiProvider, useMcpMutation } from '../data/hooks.js'
import { Button } from '../components/ui/button.js'
import { Dialog } from '../components/ui/dialog.js'
import { Sheet } from '../components/ui/sheet.js'
import type { EntityDeleteDialogProps } from './registry-parts.js'

function EntityDeleteDialogInner({
  entity,
  record,
  open,
  onOpenChange,
  onSuccess,
  presentation = 'dialog'
}: EntityDeleteDialogProps) {
  const mutation = useMcpMutation(entity, 'delete')
  const [error, setError] = useState<string | undefined>(undefined)

  const confirm = async () => {
    setError(undefined)
    try {
      await mutation.mutateAsync({ [entity.idField]: record[entity.idField] })
      onOpenChange(false)
      onSuccess?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed')
    }
  }

  const body: ReactNode = (
    <>
      <p className="text-sm text-muted-foreground">
        Delete this {entity.title.toLowerCase()} record? This cannot be undone.
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button variant="destructive" disabled={mutation.isPending} onClick={() => void confirm()}>
          Confirm delete
        </Button>
      </div>
    </>
  )
  const title = `Delete ${entity.title}`
  if (presentation === 'sheet') {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title={title}>
        {body}
      </Sheet>
    )
  }
  if (presentation === 'page') {
    if (!open) return null
    return (
      <section aria-label={title} className="rounded-md border border-border p-4">
        <h3 className="mb-2 font-semibold">{title}</h3>
        {body}
      </section>
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title}>
      {body}
    </Dialog>
  )
}

export function EntityDeleteDialog(props: EntityDeleteDialogProps) {
  if (!props.client) return <EntityDeleteDialogInner {...props} />
  return (
    <McpUiProvider client={props.client}>
      <EntityDeleteDialogInner {...props} />
    </McpUiProvider>
  )
}
