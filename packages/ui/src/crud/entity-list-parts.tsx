import {
  Fragment,
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode
} from 'react'
import { useMcpAllRows } from '../data/hooks.js'
import { PresentationChrome } from './presentation.js'
import { EntityDeleteDialog } from './entity-delete-dialog.js'
import { EntityDetailView } from './entity-detail.js'
import { EntityFormView } from './entity-form.js'
import { EntityEmpty, EntityError, EntityLoading } from './states.js'
import type { EntityListViewProps, ViewPresentation } from './registry-parts.js'
import type { ManifestEntity } from '../manifest/index.js'
import {
  formatCellValue,
  listCellText,
  resolveTableOptions,
  type ListSupport,
  type Row
} from '../data/table.js'
import type { CrudNavigateAction } from './registry-parts.js'
import { Button } from '../components/ui/button.js'
import { Checkbox } from '../components/ui/checkbox.js'
import { DropdownMenu, DropdownMenuItem } from '../components/ui/dropdown-menu.js'
import { useOptionalMcpUiClient } from '../data/hooks.js'
import type { ListChrome } from './entity-list-hooks.js'
import { Input } from '../components/ui/input.js'
import { Select } from '../components/ui/select.js'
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

function knownValues(
  field: ManifestEntity['fields'][number] | undefined
): { value: string; label: string }[] | undefined {
  if (field?.options?.length) {
    return field.options.map((option) => ({ value: String(option.value), label: option.label }))
  }
  if (field?.enum?.length) {
    return field.enum.map((value) => ({ value: String(value), label: String(value) }))
  }
  return undefined
}

function labelFor(arg: string): string {
  return arg.charAt(0).toUpperCase() + arg.slice(1)
}

/** Known values use a dropdown. Free text stays a debounced input. */
function FilterControl({
  entity,
  arg,
  value,
  onCommit,
  onInput
}: {
  entity: ManifestEntity
  arg: string
  value: string
  onCommit(value: string): void
  onInput(): void
}) {
  const choices = knownValues(entity.fields.find((field) => field.name === arg))
  if (choices) {
    return (
      <Select
        aria-label={`Filter ${arg}`}
        className="!w-40 shrink-0"
        value={value}
        onChange={(event) => onCommit(event.currentTarget.value)}
      >
        <option value="">{labelFor(arg)}</option>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </Select>
    )
  }
  return <DebouncedFilterInput arg={arg} value={value} onCommit={onCommit} onInput={onInput} />
}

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
  const [draft, setDraft] = useState({ baseline: value, text: value })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const commit = useRef(onCommit)
  useLayoutEffect(() => {
    commit.current = onCommit
  }, [onCommit])
  useLayoutEffect(() => () => clearTimeout(timer.current), [value])
  if (draft.baseline !== value) setDraft({ baseline: value, text: value })
  return (
    <Input
      aria-label={`Filter ${arg}`}
      placeholder={arg.charAt(0).toUpperCase() + arg.slice(1)}
      value={draft.baseline === value ? draft.text : value}
      onInput={(e) => {
        const text = e.currentTarget.value
        setDraft({ baseline: value, text })
        clearTimeout(timer.current)
        if (text !== value) timer.current = setTimeout(() => commit.current(text), 250)
        onInput()
      }}
      className="!w-40 shrink-0"
    />
  )
}

function sameRelationId(row: Row, field: string, value: unknown) {
  return row[field] === value || String(row[field]) === String(value)
}

function relationLabel(found: Row | undefined, labelField: string | undefined, value: unknown) {
  if (!found) return String(value ?? '')
  return String(found[labelField ?? 'name'] ?? found.name ?? value ?? '')
}

function RelationListLink({
  related,
  relation,
  value,
  navigate
}: {
  related: ManifestEntity
  relation: ManifestEntity['relations'][number]
  value: unknown
  navigate?: (action: CrudNavigateAction) => void
}) {
  const query = useMcpAllRows(related, {
    enabled: value !== null && value !== undefined && typeof value !== 'object'
  })
  const found = ((query.data ?? []) as Row[]).find((row) =>
    sameRelationId(row, relation.targetField, value)
  )
  const label = relationLabel(found, relation.labelField, value)
  if (!navigate || !found) return <>{label}</>
  return (
    <button
      type="button"
      className="underline"
      onClick={() => navigate({ view: 'detail', entity: related, id: found[relation.targetField] })}
    >
      {label}
    </button>
  )
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function money(value: unknown): string | undefined {
  const amount = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(amount)) return undefined
  return usd.format(amount)
}

function statusClass(status: string): string {
  if (status === 'shipped' || status === 'delivered') return 'bg-emerald-500/15 text-emerald-700'
  if (status === 'cancelled') return 'bg-destructive/15 text-destructive'
  return 'bg-amber-500/15 text-amber-800'
}

function listDisplay(field: ManifestEntity['fields'][number], value: unknown): string {
  if (field.name === 'total' || field.name === 'price') return money(value) ?? listCellText(value)
  if (field.name === 'placedAt' || field.format === 'date-time') {
    const date = new Date(String(value))
    if (!Number.isNaN(date.getTime())) return date.toLocaleString()
  }
  return listCellText(value)
}

/** Compact list cell. Code and markdown stay on the detail page; relations are links. */
export function ListFieldCell({
  entity,
  entities,
  field,
  value,
  record,
  navigate
}: {
  entity: ManifestEntity
  entities?: readonly ManifestEntity[]
  field: ManifestEntity['fields'][number]
  value: unknown
  record?: Row
  navigate?: (action: CrudNavigateAction) => void
}) {
  const relation = entity.relations.find((item) => item.field === field.name)
  const related = relation ? entities?.find((item) => item.key === relation.entity) : undefined
  if (related && relation) {
    return (
      <RelationListLink related={related} relation={relation} value={value} navigate={navigate} />
    )
  }
  if (navigate && record && (field.name === entity.idField || field.name === 'reference')) {
    return (
      <button
        type="button"
        className="font-medium underline"
        onClick={() => navigate({ view: 'detail', entity, id: record[entity.idField] })}
      >
        {listDisplay(field, value)}
      </button>
    )
  }
  if (field.name === 'status' && value !== null && value !== undefined) {
    const status = String(value)
    return (
      <span
        className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${statusClass(status)}`}
      >
        {status}
      </span>
    )
  }
  return <span className="block max-w-xs truncate">{listDisplay(field, value)}</span>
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

function searchHits(items: readonly Row[], query: string, fields: ManifestEntity['fields']): Row[] {
  const term = query.trim().toLowerCase()
  if (!term) return []
  return items
    .filter((row) =>
      fields.some((field) =>
        String(row[field.name] ?? '')
          .toLowerCase()
          .includes(term)
      )
    )
    .slice(0, 6)
}

function SearchBox({
  entity,
  items,
  value,
  onChange,
  onOpen
}: {
  entity: ManifestEntity
  items: readonly Row[]
  value: string
  onChange(value: string): void
  onOpen?(record: Row): void
}) {
  const [open, setOpen] = useState(false)
  const hits = searchHits(
    items,
    value,
    entity.fields.filter((field) => field.list !== false)
  )
  return (
    <div className="relative w-64 shrink-0">
      <Input
        aria-label="Filter"
        placeholder="Search reference, customer, city"
        value={value}
        className="!w-64"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onInput={(event) => onChange(event.currentTarget.value)}
      />
      {open && hits.length ? (
        <ul className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover p-1 shadow-md">
          {hits.map((row) => (
            <li key={String(row[entity.idField])}>
              <button
                type="button"
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                onMouseDown={(event) => {
                  event.preventDefault()
                  onOpen?.(row)
                }}
              >
                <span>{String(row.reference ?? row.name ?? row[entity.idField] ?? '')}</span>
                <span className="text-xs text-muted-foreground">
                  {String(row.city ?? row.status ?? '')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export function ListToolbar({
  entity,
  support,
  items = [],
  searchInput,
  onSearchInput,
  onOpen,
  columnFilters,
  onFilterCommit,
  onFilterInput,
  canCreate,
  onCreate
}: {
  entity: ManifestEntity
  support: ListSupport
  items?: readonly Row[]
  searchInput: string
  onSearchInput(value: string): void
  onOpen?(record: Row): void
  columnFilters: ColumnFiltersState
  onFilterCommit(arg: string, value: string): void
  onFilterInput(): void
  canCreate: boolean
  onCreate(): void
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{entity.title}</h2>
        {canCreate ? (
          <Button size="sm" onClick={onCreate}>
            Create
          </Button>
        ) : null}
      </div>
      {support.searchArg || support.stringFilterArgs.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {support.searchArg ? (
            <SearchBox
              entity={entity}
              items={items}
              value={searchInput}
              onChange={onSearchInput}
              onOpen={onOpen}
            />
          ) : null}
          {support.stringFilterArgs.map((arg) => (
            <FilterControl
              key={arg}
              entity={entity}
              arg={arg}
              value={String(columnFilters.find((f) => f.id === arg)?.value ?? '')}
              onCommit={(value) => onFilterCommit(arg, value)}
              onInput={onFilterInput}
            />
          ))}
        </div>
      ) : null}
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
            {chrome?.expandable ? <TableHead className={pinClass('expand')} /> : null}
            {group.headers.map((header) => {
              if (!visible(header.id)) return null
              const field = entity.fields.find((f) => f.name === header.id)
              const def = header.column.columnDef.header
              return (
                <Fragment key={header.id}>
                  {header.id === 'actions' ? <TableHead className="w-full p-0" /> : null}
                  <TableHead className={pinClass(header.id)}>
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
                </Fragment>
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
          <Fragment key={cell.id}>
            {cell.column.id === 'actions' ? <TableCell className="w-full p-0" /> : null}
            <TableCell className={pinClass(cell.column.id)}>{renderCell(cell)}</TableCell>
          </Fragment>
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
    <TableCell className={pinClass('expand')}>
      {hasNested ? (
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent"
          aria-label={open ? 'Collapse row' : 'Expand row'}
          onClick={() => chrome.toggleExpanded(recordId)}
        >
          {open ? '▾' : '▸'}
        </button>
      ) : null}
    </TableCell>
  )
}

function pinClass(id: string): string {
  if (id === 'expand' || id === 'select') return 'w-px whitespace-nowrap px-1 text-left'
  if (id === 'actions') return 'sticky right-0 w-px whitespace-nowrap bg-background px-2 text-right'
  return 'whitespace-nowrap text-left'
}

function itemRecords(value: unknown): Row[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  if (!value.every((item) => item !== null && typeof item === 'object' && !Array.isArray(item))) {
    return undefined
  }
  return value as Row[]
}

function itemColumns(items: Row[]): string[] {
  return Object.keys(items[0] ?? {}).filter((key) => key !== 'id')
}

function itemCell(key: string, value: unknown): string {
  if (key === 'price' || key === 'total') return money(value) ?? formatCellValue(value)
  return formatCellValue(value)
}

function ItemTable({ items }: { items: Row[] }) {
  const keys = itemColumns(items)
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          {keys.map((key) => (
            <th
              key={key}
              className="px-2 py-1 text-left text-xs font-medium capitalize text-muted-foreground"
            >
              {key}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {items.map((item, index) => (
          <tr key={String(item.id ?? index)} className="border-t border-border">
            {keys.map((key) => (
              <td key={key} className="px-2 py-1">
                {itemCell(key, item[key])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function nestedDetail(span: number, nested: Array<[string, unknown]>) {
  return (
    <TableRow>
      <TableCell colSpan={100} className="bg-muted/40">
        {nested.map(([key, value]) => {
          const items = itemRecords(value)
          return (
            <div key={key} className="py-2">
              <p className="mb-1 text-xs font-medium capitalize text-muted-foreground">{key}</p>
              {items ? <ItemTable items={items} /> : <p>{nestedText(value)}</p>}
            </div>
          )
        })}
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
