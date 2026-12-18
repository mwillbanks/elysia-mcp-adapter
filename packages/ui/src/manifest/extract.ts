import type { ExtractedList, ManifestEntity } from './types.js'
import { isRecord } from '../shared.js'

type EntityRef = Pick<ManifestEntity, 'collectionKey'>

/**
 * Canonical list extraction shared by all transports (payload is already
 * normalized: structuredContent → text-JSON → raw body, handled by callers).
 * Accepts bare arrays, `{items}`, `{<collectionKey>}`, and bare objects
 * (degraded to a single-item list). Pagination values pass through opaquely.
 */
export function extractList(entity: EntityRef, payload: unknown): ExtractedList {
  if (Array.isArray(payload)) return { items: payload }
  if (!isRecord(payload)) return { items: [] }

  const keyed = (entity.collectionKey ? payload[entity.collectionKey] : undefined) ?? payload.items
  const items = Array.isArray(keyed) ? keyed : [payload]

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
  if (!isRecord(payload)) return payload
  return unwrapRecord(entity, payload) ?? payload
}

function unwrapRecord(entity: EntityRef, payload: Record<string, unknown>): unknown {
  for (const key of [entity.collectionKey, 'item', 'record'] as const) {
    if (!key) continue
    if (isRecord(payload[key])) return payload[key]
    if (Array.isArray(payload[key])) return payload[key][0]
  }
  // `{ items: [record] }` is a list envelope. A record with its own `items`
  // array (order line items) is not.
  if (Array.isArray(payload.items) && isListEnvelope(payload)) return payload.items[0]
  return undefined
}

const ENVELOPE_KEYS = new Set(['items', 'page', 'total', 'nextCursor', 'cursor'])

function isListEnvelope(payload: Record<string, unknown>): boolean {
  return Object.keys(payload).every((key) => ENVELOPE_KEYS.has(key))
}
