import {
  useTable,
  type ColumnFiltersState,
  type OnChangeFn,
  type PaginationState,
  type SortingState,
  type Updater
} from '@tanstack/react-table'
import { useEffect, useMemo, useState } from 'react'
import { McpUiProvider, useDebouncedValue, useMcpAllRows, useMcpQuery } from '../data/hooks.js'
import { stableStringify } from '../shared.js'
import type { ExtractedList } from '../manifest/index.js'
import {
  DEFAULT_PAGE_SIZE,
  entityColumns,
  entityTableFeatures,
  listSupport,
  serverListArgs,
  type Row
} from '../data/table.js'
import { Button } from '../components/ui/button.js'
import { PresentationChrome } from './presentation.js'
import { Input } from '../components/ui/input.js'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '../components/ui/table.js'
import { useClientCan } from './client-can.js'
import { EntityDeleteDialog } from './entity-delete-dialog.js'
import { EntityDetailView } from './entity-detail.js'
import { EntityFormView } from './entity-form.js'
import { EntityEmpty, EntityError, EntityLoading } from './states.js'
import { advanceListArgs, pageSignature } from '../args.js'
import {
  entityViewKey,
  presentationFor,
  type EntityListViewProps,
  type ViewPresentation
} from './registry-parts.js'

function applyUpdater<T>(set: (updater: (prev: T) => T) => void, updater: Updater<T>): void {
  set((prev) => (typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater))
}

type FormPresentation = Exclude<ViewPresentation, 'navigate' | 'none'>

/** String-filter input with ~250ms debounce, same as the search box (one list call per pause, not per keystroke). */
function DebouncedFilterInput({
  arg,
  value,
  onCommit,
  onInput
}: {
  arg: string
  value: string
  onCommit(value: string): void
  onInput(): void
}) {
  const [text, setText] = useState(value)
  useEffect(() => {
    setText(value)
  }, [value])
  const debounced = useDebouncedValue(text)
  useEffect(() => {
    if (debounced !== value) onCommit(debounced)
  }, [debounced, value, onCommit])
  return (
    <Input
      aria-label={`Filter ${arg}`}
      placeholder={arg}
      value={text}
      onInput={(e) => {
        setText(e.currentTarget.value)
        onInput()
      }}
      className="w-40"
    />
  )
}

function EntityListInner({ entity, entities, navigate, client }: EntityListViewProps) {
  const { can: declaredCan, allows } = useClientCan(entity.key, client)
  const support = useMemo(() => listSupport(entity), [entity])
  const [pagination, setPaginationState] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE
  })
  const [sorting, setSortingState] = useState<SortingState>([])
  const [columnFilters, setColumnFiltersState] = useState<ColumnFiltersState>([])
  const [searchInput, setSearchInput] = useState('')
  const search = useDebouncedValue(searchInput)
  const [observedFirstPageSize, setObservedFirstPageSize] = useState<number | undefined>(undefined)
  // Servers may cap the requested size: once page 1 settles, the observed
  // size is the effective one for pageCount and offset derivation.
  const effectivePageSize = observedFirstPageSize ?? pagination.pageSize
  /** Cursor stored per page index: cursors[n] is sent when fetching page n (0-based). */
  const [cursors, setCursors] = useState<Record<number, unknown>>({})
  const [formState, setFormState] = useState<{
    mode: 'create' | 'update'
    record?: Row
    presentation: FormPresentation
  } | null>(null)
  const [deleteState, setDeleteState] = useState<{
    record: Row
    presentation: 'dialog' | 'sheet' | 'page'
  } | null>(null)
  const [detailState, setDetailState] = useState<{
    record: Row
    presentation: FormPresentation
  } | null>(null)

  const [pageSignatures, setPageSignatures] = useState<Record<number, string>>({})
  const resetToFirstPage = () => {
    setPaginationState((p) => ({ ...p, pageIndex: 0 }))
    setCursors({})
    setObservedFirstPageSize(undefined)
    setPageSignatures({})
  }

  const hasServerArgs = support.serverPagination || support.serverSorting || support.serverFiltering
  const args = useMemo(
    () =>
      hasServerArgs
        ? serverListArgs(entity, {
            ...pagination,
            pageSize: effectivePageSize,
            sorting,
            columnFilters,
            search,
            cursor: cursors[pagination.pageIndex]
          })
        : undefined,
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
  // Limit-only contracts have no page/cursor to walk in the table query:
  // fetch the full set (escalating the size arg) and paginate client-side,
  // otherwise the server's default page silently caps the list.
  const limitOnly = support.limitOnly
  const allRowsQuery = useMcpAllRows(entity, { enabled: limitOnly, baseArgs: args })
  const listQuery = useMcpQuery(entity, 'list', args, { enabled: !limitOnly })
  const query = limitOnly
    ? {
        ...allRowsQuery,
        data: allRowsQuery.data
          ? ({ items: allRowsQuery.data, total: allRowsQuery.data.length } as unknown)
          : undefined
      }
    : listQuery
  const data = query.data as ExtractedList | undefined
  const items = useMemo(() => (data?.items ?? []) as Row[], [data])
  const total = data?.total
  // Only server/limit-driven paging may trust `total` for the page count:
  // a plain list's total can exceed the fetched set (server default cap),
  // which would advertise unreachable pages. Client paging counts items.
  const pageCount =
    (support.serverPagination || limitOnly) && total !== undefined
      ? Math.max(1, Math.ceil(total / effectivePageSize))
      : undefined

  // Observed first-page size (servers may cap the requested size): the
  // fullness reference for page-mode Next, mirroring fetchAllRows.
  useEffect(() => {
    if (
      pagination.pageIndex === 0 &&
      !query.isFetching &&
      data?.items?.length &&
      data.items.length < pagination.pageSize &&
      data.total !== undefined &&
      data.total > data.items.length
    ) {
      setObservedFirstPageSize(data.items.length)
    }
  }, [data, pagination.pageIndex, query.isFetching])

  // Record each settled page's signature (verbatim-repeat guard for Next).
  useEffect(() => {
    if (query.isFetching || !data) return
    const sig = pageSignature(data.items)
    setPageSignatures((prev) =>
      prev[pagination.pageIndex] === sig ? prev : { ...prev, [pagination.pageIndex]: sig }
    )
  }, [data, pagination.pageIndex, query.isFetching])

  // Settled past the end (last row deleted, or rows removed externally):
  // step back instead of stranding on a phantom empty page. Server-paged:
  // only when the fetched page itself is empty. Client-paged: whenever the
  // index fell off the end of the full fetched set.
  useEffect(() => {
    if (query.isFetching || pagination.pageIndex === 0) return
    if (!support.serverPagination) {
      const clientPages = Math.max(0, Math.ceil(items.length / effectivePageSize))
      if (pagination.pageIndex >= clientPages) {
        setPaginationState((p) => ({ ...p, pageIndex: Math.max(0, clientPages - 1) }))
      }
      return
    }
    if (items.length > 0 || total === 0) return
    const target = pageCount !== undefined ? pageCount - 1 : pagination.pageIndex - 1
    if (target >= 0 && target !== pagination.pageIndex) {
      setPaginationState((p) => ({ ...p, pageIndex: target }))
    }
  }, [
    query.isFetching,
    items.length,
    pagination.pageIndex,
    pageCount,
    total,
    support.serverPagination,
    effectivePageSize
  ])

  // Remember the cursor that fetches the next page. Guarded while fetching:
  // during a page transition `data` still holds the previous page, and
  // storing its cursor under the new index would poison the next fetch.
  useEffect(() => {
    if (query.isFetching) return
    const next = data?.nextCursor
    if (next === undefined || next === null) return
    setCursors((prev) =>
      Object.values(prev).some((c) => stableStringify(c) === stableStringify(next))
        ? prev
        : { ...prev, [pagination.pageIndex + 1]: next }
    )
  }, [data?.nextCursor, pagination.pageIndex, query.isFetching])

  const openForm = (mode: 'create' | 'update', record?: Row) => {
    const viewMode = mode === 'create' ? entity.views.create : entity.views.update
    const presentation = presentationFor(viewMode, navigate)
    if (presentation === 'none') return
    if (presentation === 'navigate') {
      navigate!({ view: mode, entity, id: record?.[entity.idField] })
      return
    }
    setFormState({ mode, record, presentation })
  }

  const openDelete = (record: Row) => {
    const presentation = presentationFor(entity.views.delete, navigate)
    if (presentation === 'none') return
    if (presentation === 'navigate') {
      navigate!({ view: 'delete', entity, id: record[entity.idField] })
      return
    }
    setDeleteState({ record, presentation })
  }

  const openDetail = (record: Row) => {
    const presentation = presentationFor(entity.views.detail, navigate)
    if (presentation === 'none') return
    if (presentation === 'navigate') {
      navigate!({ view: 'detail', entity, id: record[entity.idField] })
      return
    }
    setDetailState({ record, presentation })
  }

  const baseColumns = useMemo(() => entityColumns(entity), [entity])
  const columns = useMemo(
    () => [
      ...baseColumns,
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }: { row: { original: Row } }) => {
          const record = row.original
          return (
            <span className="flex gap-1">
              {entity.views.detail && allows('get', record) ? (
                <Button variant="ghost" size="sm" onClick={() => openDetail(record)}>
                  View
                </Button>
              ) : null}
              {entity.views.update && allows('update', record) ? (
                <Button variant="ghost" size="sm" onClick={() => openForm('update', record)}>
                  Edit
                </Button>
              ) : null}
              {entity.views.delete && allows('delete', record) ? (
                <Button variant="ghost" size="sm" onClick={() => openDelete(record)}>
                  Delete
                </Button>
              ) : null}
            </span>
          )
        }
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseColumns, entity, navigate, declaredCan, client?.host.scopes, client?.host.user]
  )

  const table = useTable({
    features: entityTableFeatures,
    columns: columns as never,
    data: items,
    state: { pagination, sorting, columnFilters },
    onPaginationChange: ((u: Updater<PaginationState>) =>
      applyUpdater(setPaginationState, u)) as OnChangeFn<PaginationState>,
    onSortingChange: ((u: Updater<SortingState>) =>
      applyUpdater(setSortingState, u)) as OnChangeFn<SortingState>,
    onColumnFiltersChange: ((u: Updater<ColumnFiltersState>) =>
      applyUpdater(setColumnFiltersState, u)) as OnChangeFn<ColumnFiltersState>,
    // Page-index resets are owned by the clamp effect above (both modes);
    // TanStack's default auto-reset would race it back to page 0 on refetch.
    autoResetPageIndex: false,
    manualPagination: support.serverPagination,
    manualSorting: support.serverSorting,
    manualFiltering: support.serverFiltering,
    // rowCount drives pageCount only for server/limit-driven paging; for
    // plain lists the fetched set is the whole dataset (see pageCount above).
    rowCount: support.serverPagination || limitOnly ? total : undefined
  })

  const toggleSort = (fieldName: string) => {
    setSortingState((prev) => {
      const current = prev[0]
      if (!current || current.id !== fieldName) return [{ id: fieldName, desc: false }]
      if (!current.desc) return [{ id: fieldName, desc: true }]
      return []
    })
    resetToFirstPage()
  }

  const canNext = support.serverPagination
    ? !query.isFetching &&
      (pageCount !== undefined
        ? pagination.pageIndex + 1 < pageCount
        : advanceListArgs(
            entity,
            args ?? {},
            data ?? {},
            pagination.pageIndex * pagination.pageSize,
            effectivePageSize,
            {
              seenCursors: new Set(
                Object.entries(cursors)
                  .filter(([index]) => Number(index) <= pagination.pageIndex)
                  .map(([, c]) => stableStringify(c))
              ),
              seenPageSignatures: new Set(
                Object.entries(pageSignatures)
                  .filter(([index]) => Number(index) < pagination.pageIndex)
                  .map(([, s]) => s)
              )
            }
          ) !== undefined)
    : table.getCanNextPage()

  const setFilterArg = (arg: string, value: string) => {
    setColumnFiltersState((prev) => {
      const rest = prev.filter((f) => f.id !== arg)
      return value ? [...rest, { id: arg, value }] : rest
    })
    resetToFirstPage()
  }

  const formView = formState ? (
    <EntityFormView
      entity={entity}
      entities={entities}
      mode={formState.mode}
      record={formState.record}
      onSuccess={() => setFormState(null)}
    />
  ) : null
  const formTitle = formState?.mode === 'create' ? `Create ${entity.title}` : `Edit ${entity.title}`
  const formChrome = formState ? (
    <PresentationChrome
      presentation={formState.presentation}
      onOpenChange={(open) => {
        if (!open) setFormState(null)
      }}
      title={formTitle}
      heading
    >
      {formView}
    </PresentationChrome>
  ) : null

  const detailView = detailState ? (
    <EntityDetailView
      entity={entity}
      entities={entities}
      record={detailState.record}
      navigate={navigate}
    />
  ) : null
  const detailChrome = detailState ? (
    <PresentationChrome
      presentation={detailState.presentation}
      onOpenChange={(open) => {
        if (!open) setDetailState(null)
      }}
      title={entity.title}
    >
      {detailView}
    </PresentationChrome>
  ) : null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{entity.title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {support.searchArg ? (
            <Input
              aria-label="Filter"
              placeholder="Filter…"
              value={searchInput}
              onInput={(e) => {
                setSearchInput(e.currentTarget.value)
                resetToFirstPage()
              }}
              className="w-48"
            />
          ) : null}
          {support.stringFilterArgs.map((arg) => (
            <DebouncedFilterInput
              key={arg}
              arg={arg}
              value={String(columnFilters.find((f) => f.id === arg)?.value ?? '')}
              onCommit={(value) => setFilterArg(arg, value)}
              onInput={() => resetToFirstPage()}
            />
          ))}
          {entity.views.create && allows('create') ? (
            <Button size="sm" onClick={() => openForm('create')}>
              Create
            </Button>
          ) : null}
        </div>
      </div>

      {query.isPending ? <EntityLoading entity={entity} /> : null}
      {query.error ? <EntityError entity={entity} error={query.error} /> : null}
      {!query.isPending && !query.error && items.length === 0 ? (
        <EntityEmpty entity={entity} />
      ) : null}

      {items.length ? (
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => {
                  const field = entity.fields.find((f) => f.name === header.id)
                  return (
                    <TableHead key={header.id}>
                      {field ? (
                        <button type="button" onClick={() => toggleSort(field.name)}>
                          {field.label}
                          {sorting[0]?.id === field.name ? (sorting[0].desc ? ' ↓' : ' ↑') : ''}
                        </button>
                      ) : (
                        (header.column.columnDef.header as string)
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      <div className="flex items-center justify-between text-sm">
        <span>
          Page {pagination.pageIndex + 1}
          {pageCount !== undefined
            ? ` of ${pageCount}`
            : support.serverPagination
              ? ''
              : ` of ${table.getPageCount()}`}
        </span>
        <span className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.pageIndex === 0}
            onClick={() =>
              setPaginationState((p) => ({ ...p, pageIndex: Math.max(0, p.pageIndex - 1) }))
            }
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!canNext}
            onClick={() => {
              if (!canNext) return
              setPaginationState((p) => ({ ...p, pageIndex: p.pageIndex + 1 }))
            }}
          >
            Next
          </Button>
        </span>
      </div>

      {detailChrome}

      {formChrome}

      {deleteState ? (
        <EntityDeleteDialog
          entity={entity}
          entities={entities}
          record={deleteState.record}
          presentation={deleteState.presentation}
          open
          onOpenChange={(open) => {
            if (!open) setDeleteState(null)
          }}
          onSuccess={() => setDeleteState(null)}
        />
      ) : null}
    </div>
  )
}

export function EntityListView(props: EntityListViewProps) {
  if (!props.client)
    return <EntityListInner key={entityViewKey(props.entity.key, 'list')} {...props} />
  return (
    <McpUiProvider client={props.client}>
      <EntityListInner key={entityViewKey(props.entity.key, 'list')} {...props} />
    </McpUiProvider>
  )
}
