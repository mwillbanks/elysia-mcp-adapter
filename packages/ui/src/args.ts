import type { McpRouteMetadata } from '@mwillbanks/elysia-mcp-adapter'
import type { ExtractedList, ManifestEntity, Verb } from './manifest/types.js'
import type { McpUiClient } from './runtime/client.js'
import { isRecord, isScalarId, schemaProp, schemaProperties, stableStringify } from './shared.js'

import { McpUiTransportError } from './errors.js'
export { McpUiConnectionError, McpUiError, McpUiTransportError } from './errors.js'
export {
  advanceListArgs,
  fetchAllRows,
  initialListArgs,
  listPageArgs,
  listSupport,
  pageSignature,
  seenVisitorState,
  type ListSupport,
  type PageResultLike,
  type TableStateArgs
} from './paging.js'

/**
 * The single home for transport argument placement and pagination contracts.
 * MCP envelope wrapping, REST placement, list args, infinite queries, and
 * `fetchAllRows` all classify args and advance pages through here, so a
 * contract behaves identically on every transport.
 */

export type RouteOp = McpRouteMetadata

/** Declared slot property names per slot; `undefined` when the slot schema is absent. */
interface SlotNames {
  params: string[] | undefined
  query: string[] | undefined
  body: string[] | undefined
}

const slotProps = (schema: unknown): string[] | undefined =>
  isRecord(schema) ? Object.keys(schemaProperties(schema)) : undefined

function slotNames(op: RouteOp): SlotNames {
  return {
    params: slotProps(op.paramsSchema),
    query: slotProps(op.querySchema),
    body: slotProps(op.bodySchema)
  }
}

export function hasSlotSchemas(op: RouteOp): boolean {
  const slots = slotNames(op)
  return slots.params !== undefined || slots.query !== undefined || slots.body !== undefined
}

export function pathParamNames(path: string | undefined): string[] {
  return path ? [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!) : []
}

/**
 * Substitute every `:param` in a path template from `values`, or return
 * `undefined` when any param is missing/non-scalar. The one path builder
 * shared by view routing and REST placement.
 */
export function fillPathTemplate(
  path: string,
  values: Record<string, unknown>
): string | undefined {
  const params = pathParamNames(path)
  if (params.some((name) => !isScalarId(values[name]))) return undefined
  return path.replace(/:([A-Za-z0-9_]+)/g, (_m, name: string) =>
    encodeURIComponent(String(values[name]))
  )
}

/**
 * Classify one flat arg into its slot: params (schema, else path template)
 * → query → body, the one precedence shared by MCP envelope and REST.
 * Returns `undefined` when no slot schema declares the key.
 */
export function classifySlot(op: RouteOp, key: string): 'params' | 'query' | 'body' | undefined {
  const slots = slotNames(op)
  const params = slots.params?.length ? slots.params : pathParamNames(op.path)
  if (params.includes(key)) return 'params'
  if (slots.query?.includes(key)) return 'query'
  if (slots.body?.includes(key)) return 'body'
  return undefined
}

export const QUERY_METHODS = new Set(['GET', 'HEAD', 'DELETE'])

/**
 * Wrap flat entity args into the core envelope shape (`{params, query, body}`)
 * for route-backed verbs whose route op declares `inputMode: 'envelope'`
 * (the core default). Unknown keys reject typed when any slot schema is
 * defined; with no slot schemas, placement falls back by method
 * (GET/HEAD/DELETE → query, else body).
 */
function slotBucket(
  op: RouteOp,
  entityKey: string,
  verb: string,
  key: string,
  anyDefined: boolean
): 'params' | 'query' | 'body' {
  const slot = classifySlot(op, key)
  if (slot) return slot
  if (anyDefined) {
    throw new McpUiTransportError(
      `Entity "${entityKey}" verb "${verb}" argument "${key}" is not declared in any slot schema (params/query/body)`,
      { entity: entityKey, verb }
    )
  }
  return QUERY_METHODS.has(String(op.method).toUpperCase()) ? 'query' : 'body'
}

function wrapEnvelopeArgsForOp(
  op: RouteOp,
  entityKey: string,
  verb: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  const buckets: Record<'params' | 'query' | 'body', Record<string, unknown>> = {
    params: {},
    query: {},
    body: {}
  }
  const anyDefined = hasSlotSchemas(op)
  for (const [key, value] of Object.entries(args)) {
    buckets[slotBucket(op, entityKey, verb, key, anyDefined)][key] = value
  }
  const wrapped: Record<string, unknown> = {}
  if (Object.keys(buckets.params).length) wrapped.params = buckets.params
  if (Object.keys(buckets.query).length) wrapped.query = buckets.query
  if (Object.keys(buckets.body).length) wrapped.body = buckets.body
  return wrapped
}

/** Wrap flat args for an entity verb when its route op is envelope-mode; else pass through. */
export function wrapEntityArgs(
  entity: ManifestEntity,
  verb: string,
  args?: Record<string, unknown>
): Record<string, unknown> | undefined {
  const op = entity.routeOps?.[verb as keyof ManifestEntity['routeOps']]
  if (!args || !op || op.inputMode !== 'envelope') return args
  return wrapEnvelopeArgsForOp(op, entity.key, verb, args)
}

/** Wrap flat widget `call(tool, args)` args when the tool's route op is envelope-mode. */
export function wrapToolArgs(
  manifest: { entities: readonly ManifestEntity[] } | undefined | null,
  tool: string,
  args?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!manifest || !args) return args
  for (const entity of manifest.entities) {
    for (const [verb, op] of Object.entries(entity.routeOps ?? {})) {
      if (op?.toolName === tool && op.inputMode === 'envelope') {
        return wrapEnvelopeArgsForOp(op, entity.key, verb, args)
      }
    }
  }
  return args
}

/**
 * Argument key carrying the record id for a verb: the route op's first param
 * name (`/orders/:orderId` → `orderId`, from params schema or the path
 * template) when the manifest carries route ops, else the record's `idField`.
 */
export function idArgKey(entity: ManifestEntity, verb: Verb = 'get'): string {
  for (const v of [verb, 'get'] as const) {
    const first = Object.keys(schemaProperties(entity.routeOps?.[v]?.paramsSchema))[0]
    if (first) return first
  }
  for (const v of [verb, 'get'] as const) {
    const param = pathParamNames(entity.routeOps?.[v]?.path)[0]
    if (param) return param
  }
  return entity.idField
}
