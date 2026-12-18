import {
  Fragment,
  createElement,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode
} from 'react'
import { useDebouncedValue } from '../data/hooks.js'
import { PresentationChrome } from './presentation.js'
import { EntityDeleteDialog } from './entity-delete-dialog.js'
import { EntityDetailView } from './entity-detail.js'
import { EntityFormView } from './entity-form.js'
import { EntityEmpty, EntityError, EntityLoading } from './states.js'
import type { EntityListViewProps, ViewPresentation } from './registry-parts.js'
import type { ManifestEntity } from '../manifest/index.js'
import { formatCellValue, resolveTableOptions, type ListSupport, type Row } from '../data/table.js'
import { Button } from '../components/ui/button.js'
import { Checkbox } from '../components/ui/checkbox.js'
import { DropdownMenu, DropdownMenuItem } from '../components/ui/dropdown-menu.js'
import { useOptionalMcpUiClient } from '../data/hooks.js'
import type { ListChrome } from './entity-list-hooks.js'
import { Input } from '../components/ui/input.js'
import { idArgKey } from '../args.js'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '../components/ui/table.js'
import type { ColumnFiltersState, SortingState } from '@tanstack/react-table'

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

export interface ListActions {
  onView(record: Row): void
  onEdit(record: Row): void
  onDelete(record: Row): void
}

function RowMenuItems({
  entity,
  record,
  allows,
  actions
}: {
  entity: ManifestEntity
  record: Row
  allows(action: 'get' | 'update' | 'delete', record?: Row): boolean
  actions: ListActions
}) {
  const client = useOptionalMcpUiClient()
  const custom = resolveTableOptions(entity.table).customActions
  return (
    <>
      {entity.views.detail && allows('get', record) ? (
        <DropdownMenuItem onSelect={() => actions.onView(record)}>View</DropdownMenuItem>
      ) : null}
      {entity.views.update && allows('update', record) ? (
        <DropdownMenuItem onSelect={() => actions.onEdit(record)}>Edit</DropdownMenuItem>
      ) : null}
      {entity.views.delete && allows('delete', record) ? (
        <DropdownMenuItem onSelect={() => actions.onDelete(record)}>Delete</DropdownMenuItem>
      ) : null}
      {custom.map((action) => (
        <DropdownMenuItem
          key={action.id}
          onSelect={() => {
            void client?.call(action.tool, {
              [idArgKey(entity, action.tool)]: record[entity.idField]
            })
          }}
        >
          {action.label}
        </DropdownMenuItem>
      ))}
    </>
  )
}

/** Per-row View/Edit/Delete actions, each gated by view config + client `can`. */
export function ListActionsCell({
  entity,
  record,
  allows,
  actions
}: {
  entity: ManifestEntity
  record: Row
  allows(action: 'get' | 'update' | 'delete', record?: Row): boolean
  actions: ListActions
}) {
  if (resolveTableOptions(entity.table).rowMenu === 'menu') {
    return (
      <DropdownMenu label="Row actions">
        <RowMenuItems entity={entity} record={record} allows={allows} actions={actions} />
      </DropdownMenu>
    )
  }
  return (
    <span className="flex gap-1">
      {entity.views.detail && allows('get', record) ? (
        <Button variant="ghost" size="sm" onClick={() => actions.onView(record)}>
          View
        </Button>
      ) : null}
      {entity.views.update && allows('update', record) ? (
        <Button variant="ghost" size="sm" onClick={() => actions.onEdit(record)}>
          Edit
        </Button>
      ) : null}
      {entity.views.delete && allows('delete', record) ? (
        <Button variant="ghost" size="sm" onClick={() => actions.onDelete(record)}>
          Delete
        </Button>
      ) : null}
    </span>
  )
}

export function ListToolbar({
  entity,
  support,
  searchInput,
  onSearchInput,
  columnFilters,
  onFilterCommit,
  onFilterInput,
  canCreate,
  onCreate
}: {
  entity: ManifestEntity
  support: ListSupport
  searchInput: string
  onSearchInput(value: string): void
  columnFilters: ColumnFiltersState
  onFilterCommit(arg: string, value: string): void
  onFilterInput(): void
  canCreate: boolean
  onCreate(): void
}) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-semibold">{entity.title}</h2>
      <div className="flex flex-wrap items-center gap-2">
        {support.searchArg ? (
          <Input
            aria-label="Filter"
            placeholder="Filter…"
            value={searchInput}
            onInput={(e) => onSearchInput(e.currentTarget.value)}
            className="w-48"
          />
        ) : null}
        {support.stringFilterArgs.map((arg) => (
          <DebouncedFilterInput
            key={arg}
            arg={arg}
            value={String(columnFilters.find((f) => f.id === arg)?.value ?? '')}
            onCommit={(value) => onFilterCommit(arg, value)}
            onInput={onFilterInput}
          />
        ))}
        {canCreate ? (
          <Button size="sm" onClick={onCreate}>
            Create
          </Button>
        ) : null}
      </div>
    </div>
  )
}

interface TableLike {
  listChrome?: ListChrome
  getHeaderGroups(): Array<{
    id: string
    headers: Array<{ id: string; column: { id: string; columnDef: { header?: unknown } } }>
  }>
  getRowModel(): {
    rows: Array<{
      id: string
      original: Row
      getAllCells(): Array<{ id: string; column: { id: string } }>
    }>
  }
  FlexRender: ComponentType<never>
}

function nestedEntries(record: Row): Array<[string, unknown]> {
  return Object.entries(record).filter(([, value]) => Array.isArray(value))
}

function nestedText(value: unknown): string {
  if (!Array.isArray(value)) return formatCellValue(value)
  return value
    .map((item) =>
      item && typeof item === 'object' && 'label' in item
        ? String((item as { label: unknown }).label)
        : formatCellValue(item)
    )
    .join(', ')
}

export function ListTable({
  table,
  entity,
  sorting,
  onToggleSort
}: {
  table: TableLike
  entity: ManifestEntity
  sorting: SortingState
  onToggleSort(fieldName: string): void
}) {
  const chrome = table.listChrome
  const hidden = chrome?.hidden
  const visible = (id: string) => !hidden?.has(id)
  const sortSuffix = (fieldName: string): string => {
    if (sorting[0]?.id !== fieldName) return ''
    return sorting[0].desc ? ' ↓' : ' ↑'
  }
  const columnMenu = chrome?.columnCustomization ? (
    <DropdownMenu label="Customize columns">
      {entity.fields.map((field) => (
        <label key={field.name} className="flex items-center gap-2 px-2 py-1 text-sm">
          <Checkbox
            aria-label={field.label}
            checked={!hidden?.has(field.name)}
            onCheckedChange={() => chrome.toggleHidden(field.name)}
          />
          {field.label}
        </label>
      ))}
    </DropdownMenu>
  ) : null
  return (
    <Table>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {chrome?.expandable ? <TableHead /> : null}
            {group.headers.map((header) => {
              if (!visible(header.id)) return null
              const field = entity.fields.find((f) => f.name === header.id)
              const def = header.column.columnDef.header
              return (
                <TableHead key={header.id}>
                  {field ? (
                    <button type="button" onClick={() => onToggleSort(field.name)}>
                      {field.label}
                      {sortSuffix(field.name)}
                    </button>
                  ) : typeof def === 'string' ? (
                    <span className="inline-flex items-center gap-1">
                      {def}
                      {header.id === 'actions' ? columnMenu : null}
                    </span>
                  ) : (
                    createElement(table.FlexRender as ComponentType<{ header: unknown }>, {
                      header
                    })
                  )}
                </TableHead>
              )
            })}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <ListTableRow
            key={row.id}
            row={row}
            entity={entity}
            chrome={chrome}
            visible={visible}
            renderCell={(cell) =>
              createElement(table.FlexRender as ComponentType<{ cell: unknown }>, { cell })
            }
          />
        ))}
      </TableBody>
    </Table>
  )
}

interface ListTableRowModel {
  id: string
  original: Row
  getAllCells(): Array<{ id: string; column: { id: string } }>
}

/** One body row plus its expanded nested-items row. Split out so the table
 * render stays under the complexity gate. */
function ListTableRow({
  row,
  entity,
  chrome,
  visible,
  renderCell
}: {
  row: ListTableRowModel
  entity: ManifestEntity
  chrome: ListChrome | undefined
  visible(id: string): boolean
  renderCell(cell: { id: string }): ReactNode
}) {
  const recordId = String(row.original?.[entity.idField] ?? row.id)
  const nested = chrome?.expandable ? nestedEntries(row.original ?? {}) : []
  const open = chrome?.expanded.has(recordId) ?? false
  const cells = row.getAllCells().filter((cell) => visible(cell.column.id))
  const expandCell = expandableCell(chrome, nested.length > 0, open, recordId)
  const detail = open ? nestedDetail(cells.length, nested) : null
  return (
    <Fragment>
      <TableRow>
        {expandCell}
        {cells.map((cell) => (
          <TableCell key={cell.id}>{renderCell(cell)}</TableCell>
        ))}
      </TableRow>
      {detail}
    </Fragment>
  )
}

function expandableCell(
  chrome: ListChrome | undefined,
  hasNested: boolean,
  open: boolean,
  recordId: string
) {
  if (!chrome?.expandable) return null
  return (
    <TableCell>
      {hasNested ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label={open ? 'Collapse row' : 'Expand row'}
          onClick={() => chrome.toggleExpanded(recordId)}
        >
          {open ? '▾' : '▸'}
        </Button>
      ) : null}
    </TableCell>
  )
}

function nestedDetail(span: number, nested: Array<[string, unknown]>) {
  return (
    <TableRow>
      <TableCell colSpan={span + 1}>
        {nested.map(([key, value]) => (
          <div key={key}>{nestedText(value)}</div>
        ))}
      </TableCell>
    </TableRow>
  )
}

export type FormOverlayState = {
  mode: 'create' | 'update'
  record?: Row
  presentation: Exclude<ViewPresentation, 'navigate' | 'none'>
}
export type DetailOverlayState = { record: Row; presentation: FormOverlayState['presentation'] }
export type DeleteOverlayState = {
  record: Row
  presentation: 'dialog' | 'sheet' | 'page'
}

/** Pending/error/empty feedback for the list body. */
export function ListStatus({
  entity,
  isPending,
  error,
  itemsLength
}: {
  entity: ManifestEntity
  isPending: boolean
  error: unknown
  itemsLength: number
}) {
  if (isPending) return <EntityLoading entity={entity} />
  if (error) return <EntityError entity={entity} error={error as Error} />
  if (itemsLength === 0) return <EntityEmpty entity={entity} />
  return null
}

type OverlayProps = Pick<EntityListViewProps, 'entity' | 'entities' | 'navigate'>

export function DetailOverlay({
  entity,
  entities,
  navigate,
  state,
  onClose
}: OverlayProps & { state: DetailOverlayState | null; onClose(): void }) {
  if (!state) return null
  return (
    <PresentationChrome
      presentation={state.presentation}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={entity.title}
    >
      <EntityDetailView
        entity={entity}
        entities={entities}
        record={state.record}
        navigate={navigate}
      />
    </PresentationChrome>
  )
}

export function FormOverlay({
  entity,
  entities,
  state,
  onClose
}: Pick<EntityListViewProps, 'entity' | 'entities'> & {
  state: FormOverlayState | null
  onClose(): void
}) {
  if (!state) return null
  return (
    <PresentationChrome
      presentation={state.presentation}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={state.mode === 'create' ? `Create ${entity.title}` : `Edit ${entity.title}`}
      heading
    >
      <EntityFormView
        entity={entity}
        entities={entities}
        mode={state.mode}
        record={state.record}
        onSuccess={onClose}
        onCancel={onClose}
      />
    </PresentationChrome>
  )
}

export function DeleteOverlay({
  entity,
  entities,
  state,
  onClose
}: Pick<EntityListViewProps, 'entity' | 'entities'> & {
  state: DeleteOverlayState | null
  onClose(): void
}) {
  if (!state) return null
  return (
    <EntityDeleteDialog
      entity={entity}
      entities={entities}
      record={state.record}
      presentation={state.presentation}
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onSuccess={onClose}
    />
  )
}

export function PaginationFooter({
  pageIndex,
  pageCount,
  serverPagination,
  clientPageCount,
  canNext,
  onPrevious,
  onNext
}: {
  pageIndex: number
  pageCount: number | undefined
  serverPagination: boolean
  clientPageCount: number
  canNext: boolean
  onPrevious(): void
  onNext(): void
}) {
  const label =
    pageCount !== undefined ? ` of ${pageCount}` : serverPagination ? '' : ` of ${clientPageCount}`
  return (
    <div className="flex items-center justify-between text-sm">
      <span>
        Page {pageIndex + 1}
        {label}
      </span>
      <span className="flex gap-2">
        <Button variant="outline" size="sm" disabled={pageIndex === 0} onClick={onPrevious}>
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={!canNext} onClick={onNext}>
          Next
        </Button>
      </span>
    </div>
  )
}
