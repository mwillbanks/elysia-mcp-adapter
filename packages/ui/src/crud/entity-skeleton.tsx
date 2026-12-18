import { createElement } from 'react'
import type { ManifestEntity } from '../manifest/index.js'

/**
 * Default skeleton loading state for an entity: one pulse block per
 * entity field plus one for the list's actions column, three rows.
 * Without an entity, falls back to the plain loading text.
 */
export function EntitySkeleton({ entity }: { entity?: ManifestEntity }) {
  if (!entity) {
    return createElement(
      'div',
      { role: 'status', className: 'py-8 text-center text-sm text-muted-foreground' },
      'Loading…'
    )
  }
  const cellCount = entity.fields.length + 1 // + actions column
  return (
    <div role="status" className="py-8" aria-label={`${entity.title} loading`}>
      {Array.from({ length: 3 }, (_, row) => (
        <div key={row} className="flex gap-4">
          {Array.from({ length: cellCount }, (_, col) => (
            <div key={col} className="h-4 flex-1 animate-pulse rounded bg-muted" />
          ))}
        </div>
      ))}
    </div>
  )
}
