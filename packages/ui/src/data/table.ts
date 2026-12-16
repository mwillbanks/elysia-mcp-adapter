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
import { listPageArgs, type TableStateArgs } from '../args.js'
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

// List-contract detection, arg building, and row fetching live in ../args.ts
// (shared with MCP envelope wrapping, REST placement, and infinite queries).
export { fetchAllRows, listSupport, type ListSupport } from '../args.js'
export type { TableStateArgs } from '../args.js'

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
