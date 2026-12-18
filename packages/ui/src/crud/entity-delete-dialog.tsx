import { useState, type ReactNode } from 'react'
import { McpUiProvider, useMcpMutation } from '../data/hooks.js'
import { Button } from '../components/ui/button.js'
import { PresentationChrome } from './presentation.js'
import { entityViewKey, type EntityDeleteDialogProps } from './registry-parts.js'
import { idArgKey } from '../args.js'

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
      await mutation.mutateAsync({ [idArgKey(entity, 'delete')]: record[entity.idField] })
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
  return (
    <PresentationChrome
      presentation={presentation}
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${entity.title}`}
      heading
      showCloseButton={false}
    >
      {body}
    </PresentationChrome>
  )
}

export function EntityDeleteDialog(props: EntityDeleteDialogProps) {
  const dialogKey = entityViewKey(props.entity.key, 'delete', props.record?.[props.entity.idField])
  if (!props.client) return <EntityDeleteDialogInner key={dialogKey} {...props} />
  return (
    <McpUiProvider client={props.client}>
      <EntityDeleteDialogInner key={dialogKey} {...props} />
    </McpUiProvider>
  )
}
