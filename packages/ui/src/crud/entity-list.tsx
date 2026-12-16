import {
  useTable,
  type ColumnFiltersState,
  type OnChangeFn,
  type PaginationState,
  type SortingState,
  type Updater
} from '@tanstack/react-table'
import { useMemo, useState } from 'react'
import { McpUiProvider, useMcpQuery } from '../data/hooks.js'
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
import { Dialog } from '../components/ui/dialog.js'
import { Input } from '../components/ui/input.js'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '../components/ui/table.js'
import { EntityDeleteDialog } from './entity-delete-dialog.js'
import { EntityDetailView } from './entity-detail.js'
import { EntityFormView } from './entity-form.js'
import { EntityEmpty, EntityError, EntityLoading } from './states.js'
import type { EntityListViewProps } from './registry-parts.js'

function applyUpdater<T>(set: (updater: (prev: T) => T) => void, updater: Updater<T>): void {
  set((prev) => (typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater))
}

function EntityListInner({ entity, entities, navigate }: EntityListViewProps) {
  const support = useMemo(() => listSupport(entity), [entity])
  const server = support.server
  const [pagination, setPaginationState] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE
  })
  const [sorting, setSortingState] = useState<SortingState>([])
  const [columnFilters, setColumnFiltersState] = useState<ColumnFiltersState>([])
  const [search, setSearch] = useState('')
  const [formState, setFormState] = useState<{ mode: 'create' | 'update'; record?: Row } | null>(
    null
  )
  const [deleteRecord, setDeleteRecord] = useState<Row | null>(null)
  const [detailRecord, setDetailRecord] = useState<Row | null>(null)

  const args = useMemo(
    () =>
      server
        ? serverListArgs(entity, { ...pagination, sorting, columnFilters, search })
        : undefined,
    [entity, server, pagination, sorting, columnFilters, search]
  )
  const query = useMcpQuery(entity, 'list', args)
  const data = query.data as ExtractedList | undefined
  const items = useMemo(() => (data?.items ?? []) as Row[], [data])
  const total = data?.total
  const pageCount =
    total !== undefined ? Math.max(1, Math.ceil(total / pagination.pageSize)) : undefined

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
              {entity.views.detail ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    navigate
                      ? navigate({ view: 'detail', entity, id: record[entity.idField] })
                      : setDetailRecord(record)
                  }
                >
                  View
                </Button>
              ) : null}
              {entity.views.update ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    navigate
                      ? navigate({ view: 'update', entity, id: record[entity.idField] })
                      : setFormState({ mode: 'update', record })
                  }
                >
                  Edit
                </Button>
              ) : null}
              {entity.views.delete ? (
                <Button variant="ghost" size="sm" onClick={() => setDeleteRecord(record)}>
                  Delete
                </Button>
              ) : null}
            </span>
          )
        }
      }
    ],
    [baseColumns, entity, navigate]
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
    manualPagination: server,
    manualSorting: server,
    manualFiltering: server,
    rowCount: total
  })

  const toggleSort = (fieldName: string) => {
    setSortingState((prev) => {
      const current = prev[0]
      if (!current || current.id !== fieldName) return [{ id: fieldName, desc: false }]
      if (!current.desc) return [{ id: fieldName, desc: true }]
      return []
    })
  }

  const canNext = server
    ? pageCount !== undefined
      ? pagination.pageIndex + 1 < pageCount
      : data?.nextCursor !== undefined && data?.nextCursor !== null
    : table.getCanNextPage()

  const openCreate = () => {
    if (navigate) navigate({ view: 'create', entity })
    else setFormState({ mode: 'create' })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{entity.title}</h2>
        <div className="flex items-center gap-2">
          {support.searchArg ? (
            <Input
              aria-label="Filter"
              placeholder="Filter…"
              value={search}
              onInput={(e) => {
                setSearch(e.currentTarget.value)
                setPaginationState((p) => ({ ...p, pageIndex: 0 }))
              }}
              className="w-48"
            />
          ) : null}
          {entity.views.create ? (
            <Button size="sm" onClick={openCreate}>
              Create
            </Button>
          ) : null}
        </div>
      </div>

      {query.isPending ? <EntityLoading /> : null}
      {query.error ? <EntityError error={query.error} /> : null}
      {!query.isPending && !query.error && items.length === 0 ? <EntityEmpty /> : null}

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
            : server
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
            onClick={() => setPaginationState((p) => ({ ...p, pageIndex: p.pageIndex + 1 }))}
          >
            Next
          </Button>
        </span>
      </div>

      {detailRecord ? (
        <EntityDetailView
          entity={entity}
          entities={entities}
          record={detailRecord}
          navigate={navigate}
        />
      ) : null}

      <Dialog
        open={formState !== null}
        onOpenChange={(open) => {
          if (!open) setFormState(null)
        }}
        title={formState?.mode === 'create' ? `Create ${entity.title}` : `Edit ${entity.title}`}
      >
        {formState ? (
          <EntityFormView
            entity={entity}
            entities={entities}
            mode={formState.mode}
            record={formState.record}
            onSuccess={() => setFormState(null)}
          />
        ) : null}
      </Dialog>

      {deleteRecord ? (
        <EntityDeleteDialog
          entity={entity}
          entities={entities}
          record={deleteRecord}
          open={deleteRecord !== null}
          onOpenChange={(open) => {
            if (!open) setDeleteRecord(null)
          }}
          onSuccess={() => setDeleteRecord(null)}
        />
      ) : null}
    </div>
  )
}

export function EntityListView(props: EntityListViewProps) {
  if (!props.client) return <EntityListInner {...props} />
  return (
    <McpUiProvider client={props.client}>
      <EntityListInner {...props} />
    </McpUiProvider>
  )
}
