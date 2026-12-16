import { useState } from 'react'
import { McpUiProvider, useMcpAllRows, useMcpQuery } from '../data/hooks.js'
import type { ExtractedList, ManifestEntity, ManifestRelation } from '../manifest/index.js'
import { formatCellValue, type Row } from '../data/table.js'
import { Button } from '../components/ui/button.js'
import { PresentationChrome } from './presentation.js'
import { useClientCan } from './client-can.js'
import { EntityDeleteDialog } from './entity-delete-dialog.js'
import { EntityFormView } from './entity-form.js'
import { EntityError, EntityLoading } from './states.js'
import {
  entityViewKey,
  presentationFor,
  type EntityDetailViewProps,
  type ViewPresentation
} from './registry-parts.js'
import { idArgKey } from '../args.js'

function RelationValue({
  related,
  relation,
  value
}: {
  related: ManifestEntity
  relation: ManifestRelation
  value: unknown
}) {
  const query = useMcpAllRows(related, {
    enabled: value !== null && value !== undefined && typeof value !== 'object'
  })
  if (typeof value === 'object' && value !== null) {
    const labelField = relation.labelField ?? 'name'
    const rec = value as Row
    return <>{formatCellValue(rec[labelField] ?? rec.name ?? rec.title ?? value)}</>
  }
  const items = (query.data ?? []) as Row[]
  // Absent FK (undefined) matches nothing — not even id-less rows that
  // arrive via the shared list cache despite the disabled query above.
  const found =
    value === undefined
      ? undefined
      : (items.find((i) => i[relation.targetField] === value) ??
        items.find((i) => String(i[relation.targetField]) === String(value)))
  if (!found) return <>{formatCellValue(value)}</>
  const labelField = relation.labelField ?? 'name'
  return <>{formatCellValue(found[labelField] ?? found.name ?? found.title ?? value)}</>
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
  const [editPresentation, setEditPresentation] = useState<ViewPresentation>('none')
  const [deletePresentation, setDeletePresentation] = useState<'dialog' | 'sheet' | 'page' | null>(
    null
  )

  if (needsFetch && query.isPending) return <EntityLoading entity={entity} />
  if (needsFetch && query.error) return <EntityError entity={entity} error={query.error} />
  const record = (recordProp ?? query.data) as Row | undefined
  if (!record) {
    // A fetch that settled with no record is not-found, not perpetual loading
    // (mirrors the shell's EditRoute guard).
    if (needsFetch && !query.isPending && !query.error) {
      return <EntityError entity={entity} error={new Error(`Record ${id} not found`)} />
    }
    return <EntityLoading entity={entity} label="No record" />
  }

  const canUpdate = Boolean(entity.views.update) && allows('update', record)
  const canDelete = Boolean(entity.views.delete) && allows('delete', record)

  const openEdit = () => {
    const presentation = presentationFor(entity.views.update, navigate)
    if (presentation === 'navigate') {
      navigate!({ view: 'update', entity, id: record[entity.idField] })
    } else if (presentation !== 'none') {
      setEditPresentation(presentation)
    }
  }

  const openDelete = () => {
    const presentation = presentationFor(entity.views.delete, navigate)
    if (presentation === 'navigate') {
      navigate!({ view: 'delete', entity, id: record[entity.idField] })
    } else if (presentation !== 'none') {
      setDeletePresentation(presentation)
    }
  }

  const editForm = (
    <EntityFormView
      entity={entity}
      entities={entities}
      mode="update"
      record={record}
      onSuccess={() => setEditPresentation('none')}
    />
  )
  const editChrome =
    editPresentation !== 'none' ? (
      <PresentationChrome
        presentation={editPresentation}
        onOpenChange={(open) => {
          if (!open) setEditPresentation('none')
        }}
        title={`Edit ${entity.title}`}
        heading
      >
        {editForm}
      </PresentationChrome>
    ) : null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{entity.title}</h2>
        <div className="flex gap-2">
          {canUpdate ? (
            <Button variant="outline" size="sm" onClick={openEdit}>
              Edit
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="outline" size="sm" onClick={openDelete}>
              Delete
            </Button>
          ) : null}
        </div>
      </div>
      <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
        {entity.fields.map((field) => {
          const value = record[field.name]
          const relation = entity.relations.find((r) => r.field === field.name)
          const related = relation ? entities?.find((e) => e.key === relation.entity) : undefined
          return (
            <div key={field.name} className="contents">
              <dt className="font-medium text-muted-foreground">{field.label}</dt>
              <dd>
                {related && relation ? (
                  <RelationValue related={related} relation={relation} value={value} />
                ) : (
                  formatCellValue(value)
                )}
              </dd>
            </div>
          )
        })}
      </dl>
      {editChrome}
      {canDelete && deletePresentation ? (
        <EntityDeleteDialog
          entity={entity}
          entities={entities}
          record={record}
          presentation={deletePresentation}
          open
          onOpenChange={(open) => {
            if (!open) setDeletePresentation(null)
          }}
          onSuccess={() => setDeletePresentation(null)}
        />
      ) : null}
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
