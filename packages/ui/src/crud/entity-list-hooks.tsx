import { createElement, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  useTable,
  type ColumnFiltersState,
  type OnChangeFn,
  type PaginationState,
  type SortingState,
  type Updater
} from '@tanstack/react-table'
import { idArgKey } from '../args.js'
import {
  invalidateEntityQueries,
  useDebouncedValue,
  useMcpAllRows,
  useMcpQuery,
  useOptionalMcpUiClient
} from '../data/hooks.js'
import { stableStringify } from '../shared.js'
import type { ExtractedList, ManifestEntity } from '../manifest/index.js'
import {
  DEFAULT_PAGE_SIZE,
  entityColumns,
  entityTableFeatures,
  listSupport,
  resolveTableOptions,
  serverListArgs,
  type ListSupport,
  type Row
} from '../data/table.js'
import { Button } from '../components/ui/button.js'
import { Checkbox } from '../components/ui/checkbox.js'
import { ListActionsCell, ListFieldCell, type ListActions } from './entity-list-parts.js'
import { advanceListArgs, pageSignature, seenVisitorState } from '../paging.js'

/** Servers may cap the requested size: once page 1 settles, the observed
 * size is the effective one for pageCount and offset derivation. */
function useObservedFirstPageSize(
  data: ExtractedList | undefined,
  isFetching: boolean,
  pageIndex: number,
  pageSize: number,
  setObserved: (size: number) => void
): void {
  useEffect(() => {
    if (
      pageIndex === 0 &&
      !isFetching &&
      data?.items?.length &&
      data.items.length < pageSize &&
      data.total !== undefined &&
      data.total > data.items.length
    ) {
      setObserved(data.items.length)
    }
  }, [data, pageIndex, isFetching, pageSize, setObserved])
}

/** Record each settled page's signature (verbatim-repeat guard for Next). */
function usePageSignatures(
  data: ExtractedList | undefined,
  isFetching: boolean,
  pageIndex: number,
  setSignatures: (updater: (prev: Record<number, string>) => Record<number, string>) => void
): void {
  useEffect(() => {
    if (isFetching || !data) return
    const sig = pageSignature(data.items)
    setSignatures((prev) => (prev[pageIndex] === sig ? prev : { ...prev, [pageIndex]: sig }))
  }, [data, pageIndex, isFetching, setSignatures])
}

/** Settled past the end (last row deleted, or rows removed externally):
 * step back instead of stranding on a phantom empty page. Server-paged:
 * only when the fetched page itself is empty. Client-paged: whenever the
 * index fell off the end of the full fetched set. */
function clientClampTarget(pageIndex: number, itemsLength: number, effectivePageSize: number) {
  const clientPages = Math.max(0, Math.ceil(itemsLength / effectivePageSize))
  return pageIndex >= clientPages ? Math.max(0, clientPages - 1) : undefined
}

function serverClampTarget(args: {
  pageIndex: number
  itemsLength: number
  total: number | undefined
  pageCount: number | undefined
}) {
  if (args.itemsLength > 0 || args.total === 0) return undefined
  const target = args.pageCount !== undefined ? args.pageCount - 1 : args.pageIndex - 1
  return target >= 0 && target !== args.pageIndex ? target : undefined
}

function clampTarget(args: {
  isFetching: boolean
  pageIndex: number
  itemsLength: number
  total: number | undefined
  pageCount: number | undefined
  serverPagination: boolean
  effectivePageSize: number
}): number | undefined {
  if (args.isFetching || args.pageIndex === 0) return undefined
  return args.serverPagination
    ? serverClampTarget(args)
    : clientClampTarget(args.pageIndex, args.itemsLength, args.effectivePageSize)
}

function useSettledPageClamp(args: {
  isFetching: boolean
  pageIndex: number
  itemsLength: number
  total: number | undefined
  pageCount: number | undefined
  serverPagination: boolean
  effectivePageSize: number
  setPagination: (updater: (p: PaginationState) => PaginationState) => void
}): void {
  const { setPagination } = args
  useEffect(() => {
    const target = clampTarget(args)
    if (target !== undefined) setPagination((p) => ({ ...p, pageIndex: target }))
  }, [
    args.isFetching,
    args.itemsLength,
    args.pageIndex,
    args.pageCount,
    args.total,
    args.serverPagination,
    args.effectivePageSize,
    setPagination
  ])
}

/** Remember the cursor that fetches the next page. Guarded while fetching:
 * during a page transition `data` still holds the previous page, and
 * storing its cursor under the new index would poison the next fetch. */
function useNextCursor(
  isFetching: boolean,
  nextCursor: unknown,
  pageIndex: number,
  setCursors: (updater: (prev: Record<number, unknown>) => Record<number, unknown>) => void
): void {
  useEffect(() => {
    if (isFetching) return
    if (nextCursor === undefined || nextCursor === null) return
    setCursors((prev) =>
      Object.values(prev).some((c) => stableStringify(c) === stableStringify(nextCursor))
        ? prev
        : { ...prev, [pageIndex + 1]: nextCursor }
    )
  }, [nextCursor, pageIndex, isFetching, setCursors])
}

export interface EntityListData {
  support: ListSupport
  pagination: PaginationState
  setPaginationState: (updater: (p: PaginationState) => PaginationState) => void
  sorting: SortingState
  setSortingState: (updater: (p: SortingState) => SortingState) => void
  columnFilters: ColumnFiltersState
  setColumnFiltersState: (updater: (p: ColumnFiltersState) => ColumnFiltersState) => void
  searchInput: string
  setSearchInput: (value: string) => void
  resetToFirstPage: () => void
  args: Record<string, unknown> | undefined
  limitOnly: boolean
  isPending: boolean
  isFetching: boolean
  error: unknown
  items: Row[]
  total: number | undefined
  pageCount: number | undefined
  effectivePageSize: number
  cursors: Record<number, unknown>
  pageSignatures: Record<number, string>
  data: ExtractedList | undefined
}

/** Server-args derivation for the table query (undefined without server args). */
function buildListArgs(input: {
  hasServerArgs: boolean
  entity: ManifestEntity
  pagination: PaginationState
  effectivePageSize: number
  sorting: SortingState
  columnFilters: ColumnFiltersState
  search: string
  cursor: unknown
}): Record<string, unknown> | undefined {
  if (!input.hasServerArgs) return undefined
  return serverListArgs(input.entity, {
    ...input.pagination,
    pageSize: input.effectivePageSize,
    sorting: input.sorting,
    columnFilters: input.columnFilters,
    search: input.search,
    cursor: input.cursor
  })
}

function computePageCount(input: {
  serverPagination: boolean
  limitOnly: boolean
  total: number | undefined
  effectivePageSize: number
}): number | undefined {
  if (!(input.serverPagination || input.limitOnly)) return undefined
  if (input.total === undefined) return undefined
  return Math.max(1, Math.ceil(input.total / input.effectivePageSize))
}

/** Next sorting state for a header click: asc -> desc -> cleared, switching
 * fields restarts at asc; any sort change resets to the first page. */
export function nextSorting(prev: SortingState, fieldName: string): SortingState {
  const current = prev[0]
  if (!current || current.id !== fieldName) return [{ id: fieldName, desc: false }]
  if (!current.desc) return [{ id: fieldName, desc: true }]
  return []
}

/** The two list queries (limit-only full fetch vs table query), merged into
 * the one shape the view reads. Both hooks run unconditionally. */
function useListQueries(
  entity: ManifestEntity,
  args: Record<string, unknown> | undefined,
  limitOnly: boolean
) {
  const allRowsQuery = useMcpAllRows(entity, { enabled: limitOnly, baseArgs: args })
  const listQuery = useMcpQuery(entity, 'list', args, { enabled: !limitOnly })
  if (!limitOnly) return listQuery
  return {
    ...allRowsQuery,
    data: allRowsQuery.data
      ? ({ items: allRowsQuery.data, total: allRowsQuery.data.length } as unknown)
      : undefined
  }
}

function applyUpdater<T>(set: (updater: (prev: T) => T) => void, updater: Updater<T>): void {
  set((prev) => (typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater))
}

/**
 * The TanStack table instance: columns (entity columns + actions cell) and
 * table state wiring. `columnsDeps` is the invalidation key for the columns
 * memo (declared can/host/navigate from the view), preserving the previous
 * memoization contract exactly.
 */
export interface ListChrome {
  bulkError?: string
  expandable: boolean
  expanded: ReadonlySet<string>
  toggleExpanded(id: string): void
  columnCustomization: boolean
  hidden: ReadonlySet<string>
  toggleHidden(name: string): void
}

function toggleSet(set: (updater: (prev: ReadonlySet<string>) => Set<string>) => void, id: string) {
  set((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
}

export function useEntityListTable(input: {
  entity: ManifestEntity
  items: Row[]
  pagination: PaginationState
  sorting: SortingState
  columnFilters: ColumnFiltersState
  support: ListSupport
  limitOnly: boolean
  total: number | undefined
  setPaginationState: (updater: (p: PaginationState) => PaginationState) => void
  setSortingState: (updater: (p: SortingState) => SortingState) => void
  setColumnFiltersState: (updater: (p: ColumnFiltersState) => ColumnFiltersState) => void
  allows(action: 'get' | 'update' | 'delete', record?: Row): boolean
  actions: ListActions
  entities?: readonly ManifestEntity[]
  navigate?: (action: import('./registry-parts.js').CrudNavigateAction) => void
  columnsDeps: readonly unknown[]
}) {
  const { entity, actions, allows } = input
  const options = resolveTableOptions(entity.table)
  const client = useOptionalMcpUiClient()
  const queryClient = useQueryClient()
  // shortcut: selection, expansion, and column visibility live in this list mount, not persisted view state — upgrade when a view-state store exists
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [bulkError, setBulkError] = useState<string | undefined>(undefined)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const baseColumns = useMemo(
    () =>
      entityColumns(entity, (field, value, row) =>
        createElement(ListFieldCell, {
          entity,
          entities: input.entities,
          field,
          value,
          record: row,
          navigate: input.navigate
        })
      ),
    [entity, input.entities, input.navigate]
  )
  const columns = useMemo(
    () => [
      ...(options.bulkSelect
        ? [
            {
              id: 'select',
              header: () =>
                selected.size > 0 && entity.views.delete ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      if (!client) return
                      const pending = input.items.filter((record) => {
                        const id = String(record[entity.idField] ?? '')
                        return selected.has(id) && allows('delete', record)
                      })
                      void (async () => {
                        const deleted: string[] = []
                        try {
                          for (const record of pending) {
                            await client.callEntity(entity, 'delete', {
                              [idArgKey(entity, 'delete')]: record[entity.idField]
                            })
                            deleted.push(String(record[entity.idField] ?? ''))
                          }
                        } catch (error) {
                          setBulkError(error instanceof Error ? error.message : 'Delete failed')
                        }
                        setSelected((prev) => {
                          const next = new Set(prev)
                          for (const id of deleted) next.delete(id)
                          return next
                        })
                        if (deleted.length) await invalidateEntityQueries(queryClient, entity.key)
                      })()
                    }}
                  >
                    Delete selected
                  </Button>
                ) : null,
              cell: ({ row }: { row: { index: number; original: Row } }) => {
                const id = String(row.original[entity.idField] ?? '')
                return (
                  <span className="inline-flex items-center gap-2">
                    <Checkbox
                      aria-label={`Select ${id}`}
                      checked={selected.has(id)}
                      onCheckedChange={() => toggleSet(setSelected, id)}
                    />
                    {bulkError && row.index === 0 ? (
                      <span role="alert" className="text-sm text-destructive">
                        {bulkError}
                      </span>
                    ) : null}
                  </span>
                )
              }
            }
          ]
        : []),
      ...baseColumns,
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }: { row: { original: Row } }) => (
          <ListActionsCell
            entity={entity}
            record={row.original}
            allows={allows}
            actions={actions}
          />
        )
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      baseColumns,
      entity,
      selected,
      bulkError,
      input.items,
      options.bulkSelect,
      ...input.columnsDeps
    ]
  )
  const table = useTable({
    features: entityTableFeatures,
    columns: columns as never,
    data: input.items,
    state: {
      pagination: input.pagination,
      sorting: input.sorting,
      columnFilters: input.columnFilters
    },
    onPaginationChange: ((u: Updater<PaginationState>) =>
      applyUpdater(input.setPaginationState, u)) as OnChangeFn<PaginationState>,
    onSortingChange: ((u: Updater<SortingState>) =>
      applyUpdater(input.setSortingState, u)) as OnChangeFn<SortingState>,
    onColumnFiltersChange: ((u: Updater<ColumnFiltersState>) =>
      applyUpdater(input.setColumnFiltersState, u)) as OnChangeFn<ColumnFiltersState>,
    // Page-index resets are owned by the clamp effect in useEntityListData
    // (both modes); TanStack's default auto-reset would race it to page 0.
    autoResetPageIndex: false,
    manualPagination: input.support.serverPagination,
    manualSorting: input.support.serverSorting,
    manualFiltering: input.support.serverFiltering,
    // rowCount drives pageCount only for server/limit-driven paging; for
    // plain lists the fetched set is the whole dataset (see pageCount).
    rowCount: input.support.serverPagination || input.limitOnly ? input.total : undefined
  })
  const listChrome: ListChrome = {
    bulkError,
    expandable: options.expandable,
    expanded,
    toggleExpanded: (id) => toggleSet(setExpanded, id),
    columnCustomization: options.columnCustomization,
    hidden,
    toggleHidden: (name) => toggleSet(setHidden, name)
  }
  return Object.assign(table, { listChrome })
}

/**
 * All list data state for EntityListView: pagination/sorting/filter state,
 * the server-args derivation, the limit-only full-fetch path, and the
 * settle-time effects (observed page size, page signatures, past-the-end
 * clamp, next-cursor store). Kept apart from rendering so the view component
 * stays a composition over this hook.
 */
function useListTableState() {
  const [pagination, setPaginationState] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE
  })
  const [sorting, setSortingState] = useState<SortingState>([])
  const [columnFilters, setColumnFiltersState] = useState<ColumnFiltersState>([])
  const [searchInput, setSearchInput] = useState('')
  const [observedFirstPageSize, setObservedFirstPageSize] = useState<number | undefined>(undefined)
  /** Cursor stored per page index: cursors[n] is sent when fetching page n (0-based). */
  const [cursors, setCursors] = useState<Record<number, unknown>>({})
  const [pageSignatures, setPageSignatures] = useState<Record<number, string>>({})
  const resetToFirstPage = () => {
    setPaginationState((p) => ({ ...p, pageIndex: 0 }))
    setCursors({})
    setObservedFirstPageSize(undefined)
    setPageSignatures({})
  }
  return {
    pagination,
    setPaginationState,
    sorting,
    setSortingState,
    columnFilters,
    setColumnFiltersState,
    searchInput,
    setSearchInput,
    observedFirstPageSize,
    setObservedFirstPageSize,
    cursors,
    setCursors,
    pageSignatures,
    setPageSignatures,
    resetToFirstPage
  }
}

function useListArgs(
  entity: ManifestEntity,
  support: ListSupport,
  state: ReturnType<typeof useListTableState>,
  effectivePageSize: number,
  search: string
): Record<string, unknown> | undefined {
  const { pagination, sorting, columnFilters, cursors } = state
  const hasServerArgs = support.serverPagination || support.serverSorting || support.serverFiltering
  return useMemo(
    () =>
      buildListArgs({
        hasServerArgs,
        entity,
        pagination,
        effectivePageSize,
        sorting,
        columnFilters,
        search,
        cursor: cursors[pagination.pageIndex]
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      entity,
      hasServerArgs,
      pagination,
      sorting,
      columnFilters,
      search,
      cursors[pagination.pageIndex],
      effectivePageSize
    ]
  )
}

export function useEntityListData(entity: ManifestEntity): EntityListData {
  const support = useMemo(() => listSupport(entity), [entity])
  const state = useListTableState()
  const { pagination } = state
  const search = useDebouncedValue(state.searchInput)
  const effectivePageSize = state.observedFirstPageSize ?? pagination.pageSize
  const args = useListArgs(entity, support, state, effectivePageSize, search)

  // Limit-only contracts have no page/cursor to walk in the table query:
  // fetch the full set (escalating the size arg) and paginate client-side,
  // otherwise the server's default page silently caps the list.
  const limitOnly = support.limitOnly
  const query = useListQueries(entity, args, limitOnly)
  const data = query.data as ExtractedList | undefined
  const items = useMemo(() => (data?.items ?? []) as Row[], [data])
  const total = data?.total
  // Only server/limit-driven paging may trust `total` for the page count:
  // a plain list's total can exceed the fetched set (server default cap),
  // which would advertise unreachable pages. Client paging counts items.
  const pageCount = computePageCount({
    serverPagination: support.serverPagination,
    limitOnly,
    total,
    effectivePageSize
  })

  useObservedFirstPageSize(
    data,
    query.isFetching,
    pagination.pageIndex,
    pagination.pageSize,
    state.setObservedFirstPageSize
  )
  usePageSignatures(data, query.isFetching, pagination.pageIndex, state.setPageSignatures)
  useSettledPageClamp({
    isFetching: query.isFetching,
    pageIndex: pagination.pageIndex,
    itemsLength: items.length,
    total,
    pageCount,
    serverPagination: support.serverPagination,
    effectivePageSize,
    setPagination: state.setPaginationState
  })
  useNextCursor(query.isFetching, data?.nextCursor, pagination.pageIndex, state.setCursors)

  return {
    ...state,
    support,
    args,
    limitOnly,
    isPending: query.isPending,
    isFetching: query.isFetching,
    error: query.error,
    items,
    total,
    pageCount,
    effectivePageSize,
    data
  }
}

/** Whether the Next button is enabled, mirroring the server/client paging split. */
export function computeCanNext(input: {
  serverPagination: boolean
  tableCanNext: boolean
  isFetching: boolean
  pageCount: number | undefined
  pageIndex: number
  entity: ManifestEntity
  args: Record<string, unknown> | undefined
  data: ExtractedList | undefined
  offset: number
  effectivePageSize: number
  cursors: Record<number, unknown>
  pageSignatures: Record<number, string>
}): boolean {
  if (!input.serverPagination) return input.tableCanNext
  if (input.isFetching) return false
  if (input.pageCount !== undefined) return input.pageIndex + 1 < input.pageCount
  return (
    advanceListArgs(
      input.entity,
      input.args ?? {},
      input.data ?? {},
      input.offset,
      input.effectivePageSize,
      seenVisitorState(input.cursors, input.pageSignatures, input.pageIndex)
    ) !== undefined
  )
}
