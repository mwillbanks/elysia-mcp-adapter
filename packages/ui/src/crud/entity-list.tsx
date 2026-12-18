import { useState } from 'react'
import { McpUiProvider } from '../data/hooks.js'
import type { Row } from '../data/table.js'
import { useClientCan } from './client-can.js'
import type { EntityViewMode } from '../manifest/index.js'
import {
  entityViewKey,
  presentationFor,
  type EntityListViewProps,
  type ViewPresentation
} from './registry-parts.js'
import {
  computeCanNext,
  nextSorting,
  useEntityListData,
  useEntityListTable
} from './entity-list-hooks.js'
import {
  DeleteOverlay,
  DetailOverlay,
  FormOverlay,
  ListStatus,
  ListTable,
  ListToolbar,
  PaginationFooter,
  type DeleteOverlayState,
  type DetailOverlayState,
  type FormOverlayState
} from './entity-list-parts.js'

type FormPresentation = Exclude<ViewPresentation, 'navigate' | 'none'>

function EntityListInner({ entity, entities, navigate, client }: EntityListViewProps) {
  const { can: declaredCan, allows } = useClientCan(entity.key, client)
  const list = useEntityListData(entity)
  const { support, pagination, sorting, columnFilters, items, pageCount, limitOnly, total } = list
  const [formState, setFormState] = useState<FormOverlayState | null>(null)
  const [deleteState, setDeleteState] = useState<DeleteOverlayState | null>(null)
  const [detailState, setDetailState] = useState<DetailOverlayState | null>(null)

  /** Shared opener: navigate when the shell owns routing, else show inline chrome. */
  const openRecord = (
    viewMode: boolean | EntityViewMode | undefined,
    view: 'create' | 'update' | 'detail' | 'delete',
    record: Row | undefined,
    show: (presentation: ViewPresentation) => void
  ) => {
    const presentation = presentationFor(viewMode, navigate)
    if (presentation === 'none') return
    if (presentation === 'navigate') {
      navigate!({ view, entity, id: record?.[entity.idField] })
      return
    }
    show(presentation)
  }

  const openForm = (mode: 'create' | 'update', record?: Row) =>
    openRecord(mode === 'create' ? entity.views.create : entity.views.update, mode, record, (p) =>
      setFormState({ mode, record, presentation: p as FormPresentation })
    )
  const openDelete = (record: Row) =>
    openRecord(entity.views.delete, 'delete', record, (p) =>
      setDeleteState({ record, presentation: p as 'dialog' | 'sheet' | 'page' })
    )
  const openDetail = (record: Row) =>
    openRecord(entity.views.detail, 'detail', record, (p) =>
      setDetailState({ record, presentation: p as FormPresentation })
    )

  const table = useEntityListTable({
    entity,
    items,
    pagination,
    sorting,
    columnFilters,
    support,
    limitOnly,
    total,
    setPaginationState: list.setPaginationState,
    setSortingState: list.setSortingState,
    setColumnFiltersState: list.setColumnFiltersState,
    allows,
    entities,
    navigate,
    actions: {
      onView: openDetail,
      onEdit: (record) => openForm('update', record),
      onDelete: openDelete
    },
    columnsDeps: [declaredCan, navigate, client?.host.scopes, client?.host.user]
  })

  const canNext = computeCanNext({
    serverPagination: support.serverPagination,
    tableCanNext: table.getCanNextPage(),
    isFetching: list.isFetching,
    pageCount,
    pageIndex: pagination.pageIndex,
    entity,
    args: list.args,
    data: list.data,
    offset: pagination.pageIndex * pagination.pageSize,
    effectivePageSize: list.effectivePageSize,
    cursors: list.cursors,
    pageSignatures: list.pageSignatures
  })

  const toggleSort = (fieldName: string) => {
    list.setSortingState((prev) => nextSorting(prev, fieldName))
    list.resetToFirstPage()
  }

  const setFilterArg = (arg: string, value: string) => {
    list.setColumnFiltersState((prev) => {
      const rest = prev.filter((f) => f.id !== arg)
      return value ? [...rest, { id: arg, value }] : rest
    })
    list.resetToFirstPage()
  }

  return (
    <div className="flex flex-col gap-4">
      <ListToolbar
        entity={entity}
        support={support}
        items={items}
        searchInput={list.searchInput}
        onOpen={openDetail}
        onSearchInput={(value) => {
          list.setSearchInput(value)
          list.resetToFirstPage()
        }}
        columnFilters={columnFilters}
        onFilterCommit={setFilterArg}
        onFilterInput={list.resetToFirstPage}
        canCreate={Boolean(entity.views.create && allows('create'))}
        onCreate={() => openForm('create')}
      />

      <ListStatus
        entity={entity}
        isPending={list.isPending}
        error={list.error}
        itemsLength={items.length}
      />

      {items.length ? (
        <ListTable table={table} entity={entity} sorting={sorting} onToggleSort={toggleSort} />
      ) : null}

      <PaginationFooter
        pageIndex={pagination.pageIndex}
        pageCount={pageCount}
        serverPagination={support.serverPagination}
        clientPageCount={table.getPageCount()}
        canNext={canNext}
        onPrevious={() =>
          list.setPaginationState((p) => ({ ...p, pageIndex: Math.max(0, p.pageIndex - 1) }))
        }
        onNext={() => {
          if (canNext) list.setPaginationState((p) => ({ ...p, pageIndex: p.pageIndex + 1 }))
        }}
      />

      <DetailOverlay
        entity={entity}
        entities={entities}
        navigate={navigate}
        state={detailState}
        onClose={() => setDetailState(null)}
      />
      <FormOverlay
        entity={entity}
        entities={entities}
        state={formState}
        onClose={() => setFormState(null)}
      />
      <DeleteOverlay
        entity={entity}
        entities={entities}
        state={deleteState}
        onClose={() => setDeleteState(null)}
      />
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
