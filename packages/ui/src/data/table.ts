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
import { listPageArgs, type TableStateArgs } from '../paging.js'
import type { CustomRowAction, TableOptions } from '../config.js'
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

// List-contract detection, arg building, and row fetching live in
// ../paging.ts and are re-exported here as the /data table surface.
export { fetchAllRows, listSupport, type ListSupport } from '../paging.js'
export type { TableStateArgs } from '../paging.js'

/** Map table state to list-tool args using only args the manifest exposes. */
export function serverListArgs(entity: ManifestEntity, state: TableStateArgs): Row {
  return listPageArgs(entity, state)
}

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

const columnHelper = createColumnHelper<typeof entityTableFeatures, Row>()

export interface ResolvedTableOptions {
  rowMenu: 'buttons' | 'menu'
  bulkSelect: boolean
  columnCustomization: boolean
  expandable: boolean
  customActions: readonly CustomRowAction[]
}

/**
 * Absent `table` keeps the button row so existing lists stay unchanged.
 * A present fragment fills omitted keys from the documented defaults.
 */
export function resolveTableOptions(table: TableOptions | undefined): ResolvedTableOptions {
  if (!table) {
    return {
      rowMenu: 'buttons',
      bulkSelect: false,
      columnCustomization: false,
      expandable: false,
      customActions: []
    }
  }
  return {
    rowMenu: table.rowMenu ?? 'menu',
    bulkSelect: table.bulkSelect ?? true,
    columnCustomization: table.columnCustomization ?? true,
    expandable: table.expandable ?? false,
    customActions: table.customActions ?? []
  }
}

/** One line for a table cell. Arrays and objects are not dumped as JSON;
 * the detail view and the expanded row show the real value. */
export function listCellText(value: unknown): string {
  if (Array.isArray(value)) return value.length === 1 ? '1 item' : `${value.length} items`
  if (value !== null && typeof value === 'object') return ''
  const text = formatCellValue(value)
    .replace(/[#*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 72 ? `${text.slice(0, 69)}…` : text
}

export function entityColumns(
  entity: ManifestEntity,
  render?: (field: ManifestEntity['fields'][number], value: unknown, row: Row) => unknown
) {
  return columnHelper.columns(
    entity.fields
      .filter((field) => field.list !== false)
      .map((field) =>
        columnHelper.accessor(field.name, {
          header: field.label,
          cell: (ctx) =>
            render ? render(field, ctx.getValue(), ctx.row.original) : listCellText(ctx.getValue())
        })
      )
  )
}
