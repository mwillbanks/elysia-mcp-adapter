import type { ManifestEntity, Verb } from './types.js'

/**
 * Argument key carrying the record id for a verb: the route op's first param
 * name (`/orders/:orderId` → `orderId`) when the manifest carries route ops,
 * else the record's `idField`. Record identity and argument key differ when
 * the route param is not literally `id` but rows carry an `id` field.
 */
export function idArgKey(entity: ManifestEntity, verb: Verb = 'get'): string {
  for (const v of [verb, 'get'] as const) {
    const props = entity.routeOps?.[v]?.paramsSchema?.properties
    if (props && typeof props === 'object') {
      const first = Object.keys(props)[0]
      if (first) return first
    }
  }
  // No params schema (valid Elysia): derive from the path template itself.
  for (const v of [verb, 'get'] as const) {
    const path = entity.routeOps?.[v]?.path
    const param = path?.match(/:([A-Za-z0-9_]+)/)?.[1]
    if (param) return param
  }
  return entity.idField
}
