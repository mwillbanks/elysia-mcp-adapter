import type { McpRouteMetadata } from '@mwillbanks/elysia-mcp-adapter'
import type { ExtractedList, ManifestEntity, Verb } from './manifest/types.js'
import type { McpUiClient } from './runtime/client.js'
import { isRecord, isScalarId, schemaProp, schemaProperties, stableStringify } from './shared.js'

/**
 * The single home for transport argument placement and pagination contracts.
 * MCP envelope wrapping, REST placement, list args, infinite queries, and
 * `fetchAllRows` all classify args and advance pages through here, so a
 * contract behaves identically on every transport.
 */

export class McpUiError extends Error {
  readonly code: string
  constructor(message: string, code = 'mcp-ui-error') {
    super(message)
    this.name = new.target.name
    this.code = code
  }
}

/** The bridge app is not connected yet (or never connected). */
export class McpUiConnectionError extends McpUiError {
  constructor(message = 'MCP host app is not connected') {
    super(message, 'not-connected')
  }
}

/** The manifest transport for an entity verb cannot be served by this client. */
export class McpUiTransportError extends McpUiError {
  readonly entity?: string
  readonly verb?: string
  constructor(message: string, opts: { entity?: string; verb?: string } = {}) {
    super(message, 'transport-unsupported')
    this.entity = opts.entity
    this.verb = opts.verb
  }
}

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
function wrapEnvelopeArgsForOp(
  op: RouteOp,
  entityKey: string,
  verb: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  const params: Record<string, unknown> = {}
  const query: Record<string, unknown> = {}
  const body: Record<string, unknown> = {}
  const anyDefined = hasSlotSchemas(op)
  for (const [key, value] of Object.entries(args)) {
    const slot = classifySlot(op, key)
    if (slot === 'params') params[key] = value
    else if (slot === 'query') query[key] = value
    else if (slot === 'body') body[key] = value
    else if (anyDefined) {
      throw new McpUiTransportError(
        `Entity "${entityKey}" verb "${verb}" argument "${key}" is not declared in any slot schema (params/query/body)`,
        { entity: entityKey, verb }
      )
    } else if (QUERY_METHODS.has(String(op.method).toUpperCase())) query[key] = value
    else body[key] = value
  }
  const wrapped: Record<string, unknown> = {}
  if (Object.keys(params).length) wrapped.params = params
  if (Object.keys(query).length) wrapped.query = query
  if (Object.keys(body).length) wrapped.body = body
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

// --- List contract detection and paging ---------------------------------

export interface ListSupport {
  /** True when the only sizing arg is a page-size (`limit`-only): no page/cursor to walk. */
  limitOnly: boolean
  serverPagination: boolean
  serverSorting: boolean
  serverFiltering: boolean
  pageArg?: string
  pageSizeArg?: string
  cursorArg?: string
  sortArg?: string
  searchArg?: string
  filterArgs: string[]
  /** Declared filter args typed `string` in the query schema (toolbar inputs). */
  stringFilterArgs: string[]
}

const PAGE_NAMES = ['page', 'pageIndex', 'offset'] as const
const PAGE_SIZE_NAMES = ['pageSize', 'perPage', 'limit', 'size'] as const
const CURSOR_NAMES = ['cursor', 'nextCursor'] as const
const SORT_NAMES = ['sort', 'orderBy', 'order', 'sortBy'] as const
const SEARCH_NAMES = ['search', 'q', 'query'] as const

/**
 * Detected list-contract conventions (from the manifest list query schema):
 * - page args are 1-based (`pageIndex + 1` is sent); `offset` is rows-to-skip;
 * - descending sort is encoded as `-field` (ascending is bare `field`);
 * - cursor args are opaque: the extracted `nextCursor` is passed back
 *   untouched under the declared cursor arg name;
 * - page-size-only (`limit`) contracts are NOT server-paginated: there is no
 *   page/cursor to advance with, so the size arg is omitted from list args
 *   (server default governs) and `fetchAllRows` escalates it instead.
 */
export function listSupport(entity: ManifestEntity): ListSupport {
  const props = schemaProperties(entity.routeOps?.list?.querySchema)
  const names = Object.keys(props)
  const pick = (candidates: readonly string[]) => candidates.find((c) => names.includes(c))
  const reserved = new Set<string>([
    ...PAGE_NAMES,
    ...PAGE_SIZE_NAMES,
    ...CURSOR_NAMES,
    ...SORT_NAMES,
    ...SEARCH_NAMES
  ])
  const pageArg = pick(PAGE_NAMES)
  const pageSizeArg = pick(PAGE_SIZE_NAMES)
  const cursorArg = pick(CURSOR_NAMES)
  const sortArg = pick(SORT_NAMES)
  const searchArg = pick(SEARCH_NAMES)
  const filterArgs = names.filter((n) => !reserved.has(n))
  const serverPagination = Boolean(pageArg || cursorArg)
  const support: ListSupport = {
    limitOnly: Boolean(pageSizeArg && !pageArg && !cursorArg),
    serverPagination,
    serverSorting: Boolean(sortArg),
    serverFiltering: Boolean(searchArg) || filterArgs.length > 0,
    filterArgs,
    stringFilterArgs: filterArgs.filter((n) => schemaProp(props[n], 'type') === 'string')
  }
  if (pageArg) support.pageArg = pageArg
  if (pageSizeArg) support.pageSizeArg = pageSizeArg
  if (cursorArg) support.cursorArg = cursorArg
  if (sortArg) support.sortArg = sortArg
  if (searchArg) support.searchArg = searchArg
  return support
}

export interface TableStateArgs {
  pageIndex: number
  pageSize: number
  sorting: readonly { id: string; desc: boolean }[]
  columnFilters: readonly { id: string; value: unknown }[]
  search?: string
  /** Opaque cursor for the current page (from the previous page's nextCursor). */
  cursor?: unknown
}

/** Map table state to list-tool args using only args the manifest exposes. */
export function listPageArgs(
  entity: ManifestEntity,
  state: TableStateArgs
): Record<string, unknown> {
  const support = listSupport(entity)
  const args: Record<string, unknown> = {}
  if (support.pageArg === 'offset') args[support.pageArg] = state.pageIndex * state.pageSize
  else if (support.pageArg) args[support.pageArg] = state.pageIndex + 1
  if (support.pageSizeArg && support.serverPagination) args[support.pageSizeArg] = state.pageSize
  if (support.cursorArg && state.cursor !== undefined) args[support.cursorArg] = state.cursor
  if (support.sortArg && state.sorting[0]) {
    const { id, desc } = state.sorting[0]
    args[support.sortArg] = desc ? `-${id}` : id
  }
  if (support.searchArg && state.search) args[support.searchArg] = state.search
  for (const filter of state.columnFilters) {
    if (support.filterArgs.includes(filter.id)) args[filter.id] = filter.value
  }
  return args
}

/** First-page args for a paging walk at the given page size. */
export function initialListArgs(entity: ManifestEntity, pageSize: number): Record<string, unknown> {
  const support = listSupport(entity)
  const args: Record<string, unknown> = {}
  if (support.pageArg === 'offset') args[support.pageArg] = 0
  else if (support.pageArg) args[support.pageArg] = 1
  if (support.pageSizeArg && (support.serverPagination || support.pageArg)) {
    args[support.pageSizeArg] = pageSize
  } else if (support.limitOnly) {
    // Limit-only: the escalation ladder starts here.
    args[support.pageSizeArg!] = pageSize
  }
  return args
}

export interface PageResultLike {
  items?: readonly unknown[]
  total?: number
  nextCursor?: unknown
}

/** Seen-cursor/signature sets for advanceListArgs from the list view's
 * per-page stores: cursors up to and including the current page, signatures
 * strictly before it. */
export function seenVisitorState(
  cursors: Record<number, unknown>,
  pageSignatures: Record<number, string>,
  pageIndex: number
): { seenCursors: Set<string>; seenPageSignatures: Set<string> } {
  return {
    seenCursors: new Set(
      Object.entries(cursors)
        .filter(([index]) => Number(index) <= pageIndex)
        .map(([, c]) => stableStringify(c))
    ),
    seenPageSignatures: new Set(
      Object.entries(pageSignatures)
        .filter(([index]) => Number(index) < pageIndex)
        .map(([, s]) => s)
    )
  }
}

/**
 * Next-page args after a fetched page, or `undefined` when exhausted.
 * `fetchedBefore` is the row count fetched before `lastPage`;
 * `firstPageSize` is the first page's size (fullness reference when the
 * caller sent no size arg).
 */
export function advanceListArgs(
  entity: ManifestEntity,
  currentArgs: Record<string, unknown>,
  lastPage: PageResultLike,
  fetchedBefore: number,
  firstPageSize?: number,
  opts?: {
    seenCursors?: ReadonlySet<string>
    cursorArgOverride?: string
    seenPageSignatures?: ReadonlySet<string>
  }
): Record<string, unknown> | undefined {
  const support = listSupport(entity)
  const items = lastPage.items ?? []
  const fetched = fetchedBefore + items.length
  if (opts?.seenPageSignatures?.has(pageSignature(items))) return undefined
  const cursorArg = support.cursorArg ?? opts?.cursorArgOverride
  if (cursorArg && lastPage.nextCursor != null) {
    // No progress: server repeated the cursor we just sent (or any cursor
    // already used in this walk) — stop instead of paging over identical
    // rows forever.
    const nextKey = stableStringify(lastPage.nextCursor)
    if (nextKey === stableStringify(currentArgs[cursorArg]) || opts?.seenCursors?.has(nextKey))
      return undefined
    return { ...currentArgs, [cursorArg]: lastPage.nextCursor }
  }
  // Cursor mode engaged (we sent a cursor) but the server returned no next
  // cursor: exhausted — do not fall through to page/offset re-fetches.
  if (cursorArg && currentArgs[cursorArg] !== undefined) return undefined
  const pageHasMore = () => {
    if (items.length === 0) return false
    if (lastPage.total !== undefined) return fetched < lastPage.total
    // Observed first-page size wins over the requested size: servers may cap
    // or ignore the declared size arg, and fullness is relative to what came back.
    const expected =
      firstPageSize ??
      (support.pageSizeArg && typeof currentArgs[support.pageSizeArg] === 'number'
        ? (currentArgs[support.pageSizeArg] as number)
        : undefined)
    return expected !== undefined && items.length >= expected
  }
  if (support.pageArg === 'offset') {
    return pageHasMore() ? { ...currentArgs, offset: fetched } : undefined
  }
  if (support.pageArg) {
    if (!pageHasMore()) return undefined
    const current =
      typeof currentArgs[support.pageArg] === 'number'
        ? (currentArgs[support.pageArg] as number)
        : 1
    return { ...currentArgs, [support.pageArg]: current + 1 }
  }
  if (support.limitOnly) {
    const sizeArg = support.pageSizeArg!
    const sizeSent = currentArgs[sizeArg]
    if (typeof sizeSent === 'number') {
      // Server may clamp below the requested size: if total says more rows
      // exist, escalate toward it in one jump (limit-only walks replace rows
      // per call, so re-fetching the prefix is safe).
      if (lastPage.total !== undefined && fetched < lastPage.total) {
        const target = Math.max(lastPage.total, sizeSent * 10)
        return target > sizeSent ? { ...currentArgs, [sizeArg]: target } : undefined
      }
      if (items.length >= sizeSent) {
        return { ...currentArgs, [sizeArg]: sizeSent * 10 }
      }
    }
  }
  return undefined
}

/** Stable signature of a fetched page, for verbatim-repeat detection. */
export function pageSignature(items: readonly unknown[] | undefined): string {
  return stableStringify(items ?? [])
}

/**
 * Fetch every row of an entity's list by walking its declared contract
 * (cursor chain, page/offset increments, or limit escalation), capped at
 * `maxPages` requests. Relations need the full set — one page silently
 * truncates valid foreign-key values.
 */
export async function fetchAllRows(
  client: McpUiClient,
  entity: ManifestEntity,
  maxPages = 25,
  baseArgs: Record<string, unknown> = {}
): Promise<Record<string, unknown>[]> {
  const support = listSupport(entity)
  const limitOnly = support.limitOnly
  let rows: Record<string, unknown>[] = []
  let fetchedBefore = 0
  let firstPageSize: number | undefined
  let args = { ...baseArgs, ...initialListArgs(entity, 100) }
  const seenCursors = new Set<string>()
  const seenIds = new Set<string>()
  const seenPageSignatures = new Set<string>()
  let prevReturnedCount = -1
  let pendingNext: Record<string, unknown> | undefined
  for (let i = 0; i < maxPages; i++) {
    const res = (await client.callEntity(entity, 'list', args)) as ExtractedList
    const items = (res?.items ?? []) as Record<string, unknown>[]
    if (!limitOnly && items.length > 0) {
      const signature = pageSignature(items)
      if (seenPageSignatures.has(signature)) {
        throw new McpUiError(
          `fetchAllRows: server repeated a page of "${entity.key}" rows — results would be duplicated or truncated`,
          'fetch-truncated'
        )
      }
      seenPageSignatures.add(signature)
      const ids = items
        .map((item) => item?.[entity.idField])
        .filter((v) => v !== undefined)
        .map(String)
      if (ids.length > 0 && ids.every((id) => seenIds.has(id))) {
        throw new McpUiError(
          `fetchAllRows: server repeated a page of "${entity.key}" rows — results would be duplicated or truncated`,
          'fetch-truncated'
        )
      }
      for (const id of ids) seenIds.add(id)
    }
    if (firstPageSize === undefined) firstPageSize = items.length
    // Limit-escalation calls return the full prefix each time: replace, don't append.
    if (limitOnly) rows = items
    else rows.push(...items)
    // Advance against the cursors sent for earlier pages, then record this
    // response's cursor: a repeat (immediate or cycling) is a typed throw
    // here, a silent stop in the shared advance step.
    const next = advanceListArgs(entity, args, res, limitOnly ? 0 : fetchedBefore, firstPageSize, {
      seenCursors
    })
    if (support.cursorArg && res?.nextCursor != null) {
      const cursorKey = stableStringify(res.nextCursor)
      if (seenCursors.has(cursorKey)) {
        throw new McpUiError(
          `fetchAllRows: server repeated cursor ${cursorKey} — results would be truncated or duplicated`,
          'fetch-truncated'
        )
      }
      seenCursors.add(cursorKey)
    }
    if (limitOnly && next) {
      // No progress while escalating means the server caps the size arg:
      // returning the prefix would silently truncate relation options.
      if (items.length === prevReturnedCount) {
        throw new McpUiError(
          `fetchAllRows: server appears to cap "${support.pageSizeArg}" at ${items.length} rows while more are reported — results would be truncated`,
          'fetch-truncated'
        )
      }
      prevReturnedCount = items.length
    }
    if (!limitOnly) fetchedBefore += items.length
    pendingNext = next
    if (!next) break
    args = next
  }
  if (pendingNext !== undefined) {
    throw new McpUiError(
      `fetchAllRows: stopped at the ${maxPages}-page cap for "${entity.key}" while more rows are reported — results would be truncated`,
      'fetch-truncated'
    )
  }
  return rows
}
