import { useState, type ReactNode } from 'react'
import { McpUiProvider, useMcpAllRows, useMcpQuery } from '../data/hooks.js'
import type { ManifestEntity, ManifestField, ManifestRelation } from '../manifest/index.js'
import { formatCellValue, type Row } from '../data/table.js'
import { widgetForField } from './field-widgets.js'
import { Button } from '../components/ui/button.js'
import { PresentationChrome } from './presentation.js'
import { useClientCan } from './client-can.js'
import { EntityDeleteDialog } from './entity-delete-dialog.js'
import { EntityFormView } from './entity-form.js'
import { EntityError, EntityLoading } from './states.js'
import {
  entityViewKey,
  presentationFor,
  type CrudNavigateAction,
  type EntityDetailViewProps,
  type ViewPresentation
} from './registry-parts.js'
import { idArgKey } from '../args.js'

function labelOfRecord(rec: Row, relation: ManifestRelation, fallback: unknown): unknown {
  const labelField = relation.labelField ?? 'name'
  return rec[labelField] ?? rec.name ?? rec.title ?? fallback
}

const isEmbeddedRecord = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null

/** Absent FK (undefined) matches nothing — not even id-less rows that
 * arrive via the shared list cache despite the disabled query. */
function findRelated(
  items: readonly Row[],
  relation: ManifestRelation,
  value: unknown
): Row | undefined {
  if (value === undefined) return undefined
  return (
    items.find((i) => i[relation.targetField] === value) ??
    items.find((i) => String(i[relation.targetField]) === String(value))
  )
}

function RelationValue({
  related,
  relation,
  value,
  navigate
}: {
  related: ManifestEntity
  relation: ManifestRelation
  value: unknown
  navigate?: (action: CrudNavigateAction) => void
}) {
  const query = useMcpAllRows(related, {
    enabled: value !== null && value !== undefined && typeof value !== 'object'
  })
  if (isEmbeddedRecord(value)) {
    return <>{formatCellValue(labelOfRecord(value, relation, value))}</>
  }
  const found = findRelated((query.data ?? []) as Row[], relation, value)
  if (!found) return <>{formatCellValue(value)}</>
  const label = formatCellValue(labelOfRecord(found, relation, value))
  if (!navigate) return <>{label}</>
  return (
    <Button
      variant="ghost"
      className="px-0 text-left underline"
      onClick={() => navigate({ view: 'detail', entity: related, id: found[relation.targetField] })}
    >
      {label}
    </Button>
  )
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function detailText(field: ManifestField, value: unknown): string {
  if ((field.name === 'total' || field.name === 'price') && typeof value === 'number') {
    return usd.format(value)
  }
  if (field.name === 'placedAt' || field.format === 'date-time') {
    const date = new Date(String(value))
    if (!Number.isNaN(date.getTime())) return date.toLocaleString()
  }
  if (field.name === 'status' && typeof value === 'string') {
    return value.charAt(0).toUpperCase() + value.slice(1)
  }
  return formatCellValue(value)
}

function DetailItems({ items }: { items: unknown[] }) {
  const rows = items.filter((item) => item !== null && typeof item === 'object') as Row[]
  const keys = Object.keys(rows[0] ?? {}).filter((key) => key !== 'id')
  if (!rows.length || !keys.length) return <>{formatCellValue(items)}</>
  return (
    <table className="text-sm">
      <thead>
        <tr>
          {keys.map((key) => (
            <th key={key} className="px-2 py-1 text-left text-xs capitalize text-muted-foreground">
              {key}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={String(row.id ?? index)}>
            {keys.map((key) => (
              <td key={key} className="px-2 py-1">
                {formatCellValue(row[key])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DetailFieldRow({
  entity,
  entities,
  field,
  value,
  navigate
}: {
  entity: ManifestEntity
  entities: readonly ManifestEntity[] | undefined
  field: ManifestField
  value: unknown
  navigate?: (action: CrudNavigateAction) => void
}) {
  const Widget = widgetForField(field)
  const relation = entity.relations.find((r) => r.field === field.name)
  const related = relation ? entities?.find((e) => e.key === relation.entity) : undefined
  const rendered =
    related && relation ? (
      <RelationValue related={related} relation={relation} value={value} navigate={navigate} />
    ) : Widget ? (
      <Widget entity={entity} field={field} value={value} />
    ) : Array.isArray(value) ? (
      <DetailItems items={value} />
    ) : (
      detailText(field, value)
    )
  return (
    <div className="contents">
      <dt className="font-medium text-muted-foreground">{field.label}</dt>
      <dd>{rendered}</dd>
    </div>
  )
}

function isSettledNotFound(needsFetch: boolean, query: ReturnType<typeof useMcpQuery>): boolean {
  return needsFetch && !query.isPending && !query.error
}

function detailRecordState(
  entity: ManifestEntity,
  recordProp: Row | undefined,
  id: unknown,
  needsFetch: boolean,
  query: ReturnType<typeof useMcpQuery>
): { record?: Row; early?: ReactNode } {
  if (needsFetch && query.isPending) return { early: <EntityLoading entity={entity} /> }
  if (needsFetch && query.error)
    return { early: <EntityError entity={entity} error={query.error} /> }
  const record = (recordProp ?? query.data) as Row | undefined
  if (record) return { record }
  // A fetch that settled with no record is not-found, not perpetual loading
  // (mirrors the shell's EditRoute guard).
  if (isSettledNotFound(needsFetch, query)) {
    return {
      early: <EntityError entity={entity} error={new Error(`Record ${String(id)} not found`)} />
    }
  }
  return { early: <EntityLoading entity={entity} label="No record" /> }
}

function openSurface(input: {
  view: 'update' | 'delete'
  viewMode: ReturnType<typeof presentationFor> extends never
    ? never
    : Parameters<typeof presentationFor>[0]
  navigate: EntityDetailViewProps['navigate']
  entity: ManifestEntity
  recordId: unknown
  show(presentation: 'dialog' | 'sheet' | 'page'): void
}): void {
  const presentation = presentationFor(input.viewMode, input.navigate)
  if (presentation === 'navigate') {
    input.navigate!({ view: input.view, entity: input.entity, id: input.recordId })
  } else if (presentation !== 'none') {
    input.show(presentation)
  }
}

function EditChrome({
  entity,
  entities,
  record,
  presentation,
  onClose
}: {
  entity: ManifestEntity
  entities: readonly ManifestEntity[] | undefined
  record: Row
  presentation: ViewPresentation
  onClose(): void
}) {
  if (presentation === 'none') return null
  return (
    <PresentationChrome
      presentation={presentation}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={`Edit ${entity.title}`}
      heading
    >
      <EntityFormView
        entity={entity}
        entities={entities}
        mode="update"
        record={record}
        onSuccess={onClose}
        onCancel={onClose}
      />
    </PresentationChrome>
  )
}

function DetailHeader({
  entity,
  canUpdate,
  canDelete,
  onEdit,
  onDelete
}: {
  entity: ManifestEntity
  canUpdate: boolean
  canDelete: boolean
  onEdit(): void
  onDelete(): void
}) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-semibold">{entity.title}</h2>
      <div className="flex gap-2">
        {canUpdate ? (
          <Button variant="outline" size="sm" onClick={onEdit}>
            Edit
          </Button>
        ) : null}
        {canDelete ? (
          <Button variant="outline" size="sm" onClick={onDelete}>
            Delete
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function DetailDeleteDialog({
  entity,
  entities,
  record,
  presentation,
  onClose
}: {
  entity: ManifestEntity
  entities: readonly ManifestEntity[] | undefined
  record: Row
  presentation: 'dialog' | 'sheet' | 'page' | null
  onClose(): void
}) {
  if (!presentation) return null
  return (
    <EntityDeleteDialog
      entity={entity}
      entities={entities}
      record={record}
      presentation={presentation}
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onSuccess={onClose}
    />
  )
}

function EntityDetailInner({
  entity,
  entities,
  record: recordProp,
  id,
  navigate,
  client
}: EntityDetailViewProps) {
  const { allows } = useClientCan(entity.key, client)
  const needsFetch = !recordProp && id !== undefined
  const query = useMcpQuery(
    entity,
    'get',
    { [idArgKey(entity, 'get')]: id },
    { enabled: needsFetch }
  )
  const { record, early } = detailRecordState(entity, recordProp, id, needsFetch, query)
  const [editPresentation, setEditPresentation] = useState<ViewPresentation>('none')
  const [deletePresentation, setDeletePresentation] = useState<'dialog' | 'sheet' | 'page' | null>(
    null
  )
  if (early || !record) return early

  const canUpdate = Boolean(entity.views.update) && allows('update', record)
  const canDelete = Boolean(entity.views.delete) && allows('delete', record)

  return (
    <div className="flex flex-col gap-4">
      <DetailHeader
        entity={entity}
        canUpdate={canUpdate}
        canDelete={canDelete}
        onEdit={() =>
          openSurface({
            view: 'update',
            viewMode: entity.views.update,
            navigate,
            entity,
            recordId: record[entity.idField],
            show: setEditPresentation
          })
        }
        onDelete={() =>
          openSurface({
            view: 'delete',
            viewMode: entity.views.delete,
            navigate,
            entity,
            recordId: record[entity.idField],
            show: setDeletePresentation
          })
        }
      />
      <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
        {entity.fields.map((field) => (
          <DetailFieldRow
            key={field.name}
            entity={entity}
            entities={entities}
            field={field}
            value={record[field.name]}
            navigate={navigate}
          />
        ))}
      </dl>
      <EditChrome
        entity={entity}
        entities={entities}
        record={record}
        presentation={editPresentation}
        onClose={() => setEditPresentation('none')}
      />
      <DetailDeleteDialog
        entity={entity}
        entities={entities}
        record={record}
        presentation={canDelete ? deletePresentation : null}
        onClose={() => setDeletePresentation(null)}
      />
    </div>
  )
}

export function EntityDetailView(props: EntityDetailViewProps) {
  const detailKey = entityViewKey(
    props.entity.key,
    'detail',
    props.record?.[props.entity.idField] ?? props.id
  )
  if (!props.client) return <EntityDetailInner key={detailKey} {...props} />
  return (
    <McpUiProvider client={props.client}>
      <EntityDetailInner key={detailKey} {...props} />
    </McpUiProvider>
  )
}
