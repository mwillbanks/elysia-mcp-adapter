import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures
} from '@tanstack/react-table'
import type { ColumnFiltersState, SortingState } from '@tanstack/react-table'
import type { ExtractedList, ManifestEntity } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import { isRecord, schemaProp, schemaProperties } from '../shared.js'

export type Row = Record<string, unknown>

export const entityTableFeatures = tableFeatures({
  rowPaginationFeature,
  columnFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel()
})

export const DEFAULT_PAGE_SIZE = 10

/**
 * Detected list-contract conventions (from the manifest list query schema):
 * - page args are 1-based (`pageIndex + 1` is sent);
 * - descending sort is encoded as `-field` (ascending is bare `field`);
 * - cursor args are opaque: the extracted `nextCursor` is passed back
 *   untouched under the declared cursor arg name.
 * Capabilities are independent: server pagination requires a declared
 * pagination arg (page/pageSize/cursor); filter-only or sort-only contracts
 * still send their declared args but keep client-side pagination/sorting.
 * Non-string filter args have no toolbar control in v1 (they can still be
 * sent via columnFilters); string filter args get a text input each.
 */
export interface ListSupport {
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

export function listSupport(entity: ManifestEntity): ListSupport {
  const props = schemaProperties(entity.routeOps?.list?.querySchema) as
    Record<string, { type?: unknown }> | undefined
  const names = isRecord(props) ? Object.keys(props) : []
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
    serverPagination,
    serverSorting: Boolean(sortArg),
    serverFiltering: Boolean(searchArg) || filterArgs.length > 0,
    filterArgs,
    stringFilterArgs: filterArgs.filter((n) => schemaProp(props?.[n], 'type') === 'string')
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
  sorting: SortingState
  columnFilters: ColumnFiltersState
  search?: string
  /** Opaque cursor for the current page (from the previous page's nextCursor). */
  cursor?: unknown
}

/** Map table state to list-tool args using only args the manifest exposes. */
export function serverListArgs(entity: ManifestEntity, state: TableStateArgs): Row {
  const support = listSupport(entity)
  const args: Row = {}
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

/**
 * Fetch every row of a related entity's list by paging through the declared
 * contract (cursor chain, else page increments while pages stay full),
 * capped at `maxPages` requests. Relation selects/labels need the full set —
 * a single first page silently truncates valid foreign-key values.
 */
export async function fetchAllRows(
  client: McpUiClient,
  entity: ManifestEntity,
  maxPages = 25
): Promise<Row[]> {
  const support = listSupport(entity)
  const rows: Row[] = []
  let cursor: unknown
  let page = 1
  let firstPageSize: number | undefined
  // Limit-only contracts have no page/cursor to walk: escalate the declared
  // size arg until a short page proves the full set arrived.
  let limitValue = 100
  for (let i = 0; i < maxPages; i++) {
    const args: Record<string, unknown> = {}
    if (support.cursorArg && cursor !== undefined) args[support.cursorArg] = cursor
    else if (support.pageArg === 'offset' && page > 1 && firstPageSize !== undefined) {
      args[support.pageArg] = (page - 1) * firstPageSize
    } else if (support.pageArg && support.pageArg !== 'offset' && page > 1) {
      args[support.pageArg] = page
    } else if (support.pageSizeArg && !support.pageArg && !support.cursorArg) {
      args[support.pageSizeArg] = limitValue
    }
    const res = (await client.callEntity(entity, 'list', args)) as ExtractedList
    const items = (res?.items ?? []) as Row[]
    // Limit-escalation calls return the full prefix each time: replace, don't append.
    if (!support.pageArg && !support.cursorArg && support.pageSizeArg) rows.length = 0
    rows.push(...items)
    if (support.cursorArg && res?.nextCursor) {
      cursor = res.nextCursor
    } else if (support.pageArg) {
      if (items.length === 0) break
      if (firstPageSize === undefined) firstPageSize = items.length
      else if (items.length < firstPageSize) break
      page++
    } else if (
      support.pageSizeArg &&
      !support.pageArg &&
      !support.cursorArg &&
      items.length >= limitValue
    ) {
      limitValue *= 10
    } else break
  }
  return rows
}

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

const columnHelper = createColumnHelper<typeof entityTableFeatures, Row>()

export function entityColumns(entity: ManifestEntity) {
  return columnHelper.columns(
    entity.fields.map((field) =>
      columnHelper.accessor(field.name, {
        header: field.label,
        cell: (ctx) => formatCellValue(ctx.getValue())
      })
    )
  )
}
