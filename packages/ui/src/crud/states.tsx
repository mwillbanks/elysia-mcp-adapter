import { createElement } from 'react'
import { useOptionalMcpUiRegistry } from '../registry-context.js'
import { EntitySkeleton } from './entity-skeleton.js'
import type { ErrorStateProps, EmptyStateProps, LoadingStateProps } from './registry-parts.js'

export function EntityLoading({ label = 'Loading…', entity }: LoadingStateProps) {
  const ctx = useOptionalMcpUiRegistry()
  const Comp = entity && ctx ? ctx.forEntity(entity).LoadingState : ctx?.registry.LoadingState
  if (Comp && Comp !== EntityLoading) return createElement(Comp, { label, entity })
  if (entity) return createElement(EntitySkeleton, { entity })
  return (
    <div role="status" className="py-8 text-center text-sm text-muted-foreground">
      {label}
    </div>
  )
}

export function EntityError({ error, entity }: ErrorStateProps) {
  const ctx = useOptionalMcpUiRegistry()
  const Comp = entity && ctx ? ctx.forEntity(entity).ErrorState : ctx?.registry.ErrorState
  if (Comp && Comp !== EntityError) return createElement(Comp, { error, entity })
  const message = error instanceof Error ? error.message : 'Something went wrong'
  return (
    <div
      role="alert"
      className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive"
    >
      {message}
    </div>
  )
}

export function EntityEmpty({ label = 'No records yet', entity }: EmptyStateProps) {
  const ctx = useOptionalMcpUiRegistry()
  const Comp = entity && ctx ? ctx.forEntity(entity).EmptyState : ctx?.registry.EmptyState
  if (Comp && Comp !== EntityEmpty) return createElement(Comp, { label, entity })
  return <div className="py-8 text-center text-sm text-muted-foreground">{label}</div>
}
