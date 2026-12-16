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
import type { ManifestEntity } from '../manifest/types.js'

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

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Query-arg names the manifest list route exposes (from its query schema). */
export interface ListSupport {
  server: boolean
  pageArg?: string
  pageSizeArg?: string
  cursorArg?: string
  sortArg?: string
  searchArg?: string
  filterArgs: string[]
}

const PAGE_NAMES = ['page', 'pageIndex'] as const
const PAGE_SIZE_NAMES = ['pageSize', 'perPage', 'limit', 'size'] as const
const CURSOR_NAMES = ['cursor', 'nextCursor'] as const
const SORT_NAMES = ['sort', 'orderBy', 'order', 'sortBy'] as const
const SEARCH_NAMES = ['search', 'q', 'query'] as const

export function listSupport(entity: ManifestEntity): ListSupport {
  const props = entity.routeOps?.list?.querySchema?.properties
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
  const support: ListSupport = {
    server: names.length > 0,
    filterArgs: names.filter((n) => !reserved.has(n))
  }
  if (pageArg) support.pageArg = pageArg
  if (pageSizeArg) support.pageSizeArg = pageSizeArg
  const cursorArg = pick(CURSOR_NAMES)
  if (cursorArg) support.cursorArg = cursorArg
  const sortArg = pick(SORT_NAMES)
  if (sortArg) support.sortArg = sortArg
  const searchArg = pick(SEARCH_NAMES)
  if (searchArg) support.searchArg = searchArg
  return support
}

export interface TableStateArgs {
  pageIndex: number
  pageSize: number
  sorting: SortingState
  columnFilters: ColumnFiltersState
  search?: string
}

/** Map table state to list-tool args using only args the manifest exposes. */
export function serverListArgs(entity: ManifestEntity, state: TableStateArgs): Row {
  const support = listSupport(entity)
  const args: Row = {}
  if (support.pageArg) args[support.pageArg] = state.pageIndex + 1
  if (support.pageSizeArg) args[support.pageSizeArg] = state.pageSize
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
