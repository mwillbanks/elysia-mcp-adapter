import type { ExtractedList, ManifestEntity } from './manifest/types.js'
import type { McpUiClient } from './runtime/client.js'
import { schemaProp, schemaProperties, stableStringify } from './shared.js'
import { McpUiError } from './errors.js'

/**
 * List paging contracts: detection from the list query schema, next-page
 * advancement (cursor/page/offset/limit escalation), and `fetchAllRows`.
 * The /data surface re-exports the public pieces via data/table.ts and
 * data/hooks.ts; internal callers import this module directly.
 */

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
  const knownNames = new Set(names)
  const pick = (candidates: readonly string[]) => candidates.find((c) => knownNames.has(c))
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
  const filterArgs = new Set(support.filterArgs)
  for (const filter of state.columnFilters) {
    if (filterArgs.has(filter.id)) args[filter.id] = filter.value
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
function cursorAdvance(input: {
  cursorArg: string
  currentArgs: Record<string, unknown>
  lastPage: PageResultLike
  seenCursors?: ReadonlySet<string>
}): Record<string, unknown> | undefined {
  // No progress: server repeated the cursor we just sent (or any cursor
  // already used in this walk) — stop instead of paging over identical
  // rows forever.
  const nextKey = stableStringify(input.lastPage.nextCursor)
  if (nextKey === stableStringify(input.currentArgs[input.cursorArg])) return undefined
  if (input.seenCursors?.has(nextKey)) return undefined
  return { ...input.currentArgs, [input.cursorArg]: input.lastPage.nextCursor }
}

function pageHasMore(input: {
  support: ListSupport
  currentArgs: Record<string, unknown>
  lastPage: PageResultLike
  fetched: number
  firstPageSize?: number
}): boolean {
  const items = input.lastPage.items ?? []
  if (items.length === 0) return false
  if (input.lastPage.total !== undefined) return input.fetched < input.lastPage.total
  // Observed first-page size wins over the requested size: servers may cap
  // or ignore the declared size arg, and fullness is relative to what came back.
  const expected =
    input.firstPageSize ??
    (input.support.pageSizeArg && typeof input.currentArgs[input.support.pageSizeArg] === 'number'
      ? (input.currentArgs[input.support.pageSizeArg] as number)
      : undefined)
  return expected !== undefined && items.length >= expected
}

function limitAdvance(input: {
  support: ListSupport
  currentArgs: Record<string, unknown>
  lastPage: PageResultLike
  fetched: number
}): Record<string, unknown> | undefined {
  const sizeArg = input.support.pageSizeArg!
  const sizeSent = input.currentArgs[sizeArg]
  if (typeof sizeSent !== 'number') return undefined
  const items = input.lastPage.items ?? []
  // Server may clamp below the requested size: if total says more rows
  // exist, escalate toward it in one jump (limit-only walks replace rows
  // per call, so re-fetching the prefix is safe).
  if (input.lastPage.total !== undefined && input.fetched < input.lastPage.total) {
    const target = Math.max(input.lastPage.total, sizeSent * 10)
    return target > sizeSent ? { ...input.currentArgs, [sizeArg]: target } : undefined
  }
  return items.length >= sizeSent ? { ...input.currentArgs, [sizeArg]: sizeSent * 10 } : undefined
}

function pageAdvance(input: {
  support: ListSupport
  currentArgs: Record<string, unknown>
  lastPage: PageResultLike
  fetched: number
  firstPageSize?: number
}): Record<string, unknown> | undefined {
  const { support, currentArgs } = input
  if (!pageHasMore(input)) return undefined
  if (support.pageArg === 'offset') return { ...currentArgs, offset: input.fetched }
  const current =
    typeof currentArgs[support.pageArg!] === 'number'
      ? (currentArgs[support.pageArg!] as number)
      : 1
  return { ...currentArgs, [support.pageArg!]: current + 1 }
}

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
    return cursorAdvance({ cursorArg, currentArgs, lastPage, seenCursors: opts?.seenCursors })
  }
  // Cursor mode engaged (we sent a cursor) but the server returned no next
  // cursor: exhausted — do not fall through to page/offset re-fetches.
  if (cursorArg && currentArgs[cursorArg] !== undefined) return undefined
  if (support.pageArg) {
    return pageAdvance({ support, currentArgs, lastPage, fetched, firstPageSize })
  }
  return support.limitOnly ? limitAdvance({ support, currentArgs, lastPage, fetched }) : undefined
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
function truncatedError(message: string): McpUiError {
  return new McpUiError(message, 'fetch-truncated')
}

function repeatedPageMessage(entity: ManifestEntity): string {
  return `fetchAllRows: server repeated a page of "${entity.key}" rows — results would be duplicated or truncated`
}

/** Non-limit walks must never see a verbatim page or an all-seen id page. */
function assertPageFresh(
  entity: ManifestEntity,
  items: Record<string, unknown>[],
  seenPageSignatures: Set<string>,
  seenIds: Set<string>
): void {
  const signature = pageSignature(items)
  if (seenPageSignatures.has(signature)) {
    throw truncatedError(repeatedPageMessage(entity))
  }
  seenPageSignatures.add(signature)
  const ids = items
    .map((item) => item?.[entity.idField])
    .filter((v) => v !== undefined)
    .map(String)
  if (ids.length > 0 && ids.every((id) => seenIds.has(id))) {
    throw truncatedError(repeatedPageMessage(entity))
  }
  for (const id of ids) seenIds.add(id)
}

/** A repeated response cursor (immediate or cycling) is a typed throw here,
 * a silent stop in the shared advance step. */
function assertCursorFresh(
  support: ListSupport,
  res: ExtractedList,
  seenCursors: Set<string>
): void {
  if (!support.cursorArg || res?.nextCursor == null) return
  const cursorKey = stableStringify(res.nextCursor)
  if (seenCursors.has(cursorKey)) {
    throw truncatedError(
      `fetchAllRows: server repeated cursor ${cursorKey} — results would be truncated or duplicated`
    )
  }
  seenCursors.add(cursorKey)
}

/** No progress while escalating means the server caps the size arg:
 * returning the prefix would silently truncate relation options. */
function assertLimitProgress(
  support: ListSupport,
  itemsLength: number,
  prevReturnedCount: number
): void {
  if (itemsLength !== prevReturnedCount) return
  throw truncatedError(
    `fetchAllRows: server appears to cap "${support.pageSizeArg}" at ${itemsLength} rows while more are reported — results would be truncated`
  )
}

function advanceStep(input: {
  entity: ManifestEntity
  support: ListSupport
  args: Record<string, unknown>
  res: ExtractedList
  itemsLength: number
  limitOnly: boolean
  fetchedBefore: number
  firstPageSize: number | undefined
  seenCursors: Set<string>
  prevReturnedCount: number
}): {
  next: Record<string, unknown> | undefined
  fetchedBefore: number
  prevReturnedCount: number
} {
  const next = advanceListArgs(
    input.entity,
    input.args,
    input.res,
    input.limitOnly ? 0 : input.fetchedBefore,
    input.firstPageSize,
    { seenCursors: input.seenCursors }
  )
  assertCursorFresh(input.support, input.res, input.seenCursors)
  let prevReturnedCount = input.prevReturnedCount
  if (input.limitOnly && next) {
    assertLimitProgress(input.support, input.itemsLength, prevReturnedCount)
    prevReturnedCount = input.itemsLength
  }
  return {
    next,
    fetchedBefore: input.limitOnly ? input.fetchedBefore : input.fetchedBefore + input.itemsLength,
    prevReturnedCount
  }
}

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
    if (!limitOnly && items.length > 0) assertPageFresh(entity, items, seenPageSignatures, seenIds)
    firstPageSize ??= items.length
    // Limit-escalation calls return the full prefix each time: replace, don't append.
    if (limitOnly) rows = items
    else rows.push(...items)
    // Advance against the cursors sent for earlier pages, then record this
    // response's cursor.
    const step = advanceStep({
      entity,
      support,
      args,
      res,
      itemsLength: items.length,
      limitOnly,
      fetchedBefore,
      firstPageSize,
      seenCursors,
      prevReturnedCount
    })
    fetchedBefore = step.fetchedBefore
    prevReturnedCount = step.prevReturnedCount
    const next = step.next
    pendingNext = next
    if (!next) break
    args = next
  }
  if (pendingNext !== undefined) {
    throw truncatedError(
      `fetchAllRows: stopped at the ${maxPages}-page cap for "${entity.key}" while more rows are reported — results would be truncated`
    )
  }
  return rows
}
