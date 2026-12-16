import type { ExtractedList, ManifestEntity } from './types.js'

type EntityRef = Pick<ManifestEntity, 'collectionKey'>

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Canonical list extraction shared by all transports (payload is already
 * normalized: structuredContent → text-JSON → raw body, handled by callers).
 * Accepts bare arrays, `{items}`, `{<collectionKey>}`, and bare objects
 * (degraded to a single-item list). Pagination values pass through opaquely.
 */
export function extractList(entity: EntityRef, payload: unknown): ExtractedList {
  if (Array.isArray(payload)) return { items: payload }
  if (!isRecord(payload)) return { items: [] }

  let items: unknown[] | undefined
  const keyed = (entity.collectionKey ? payload[entity.collectionKey] : undefined) ?? payload.items
  if (Array.isArray(keyed)) {
    items = keyed
  } else {
    const arrayProp = Object.values(payload).find(Array.isArray)
    items = arrayProp ?? [payload]
  }

  const result: ExtractedList = { items }
  if (typeof payload.page === 'number') result.page = payload.page
  if (typeof payload.total === 'number') result.total = payload.total
  const cursor = payload.nextCursor ?? payload.cursor
  if (cursor !== undefined && cursor !== null) result.nextCursor = cursor
  return result
}

/** Canonical record extraction: unwraps item/record envelopes, else the payload itself. */
export function extractRecord(entity: EntityRef, payload: unknown): unknown {
  if (Array.isArray(payload)) return payload[0]
  if (isRecord(payload)) {
    for (const key of [entity.collectionKey, 'item', 'record'] as const) {
      if (key && isRecord(payload[key])) return payload[key]
    }
    if (Array.isArray(payload.items)) return payload.items[0]
  }
  return payload
}
