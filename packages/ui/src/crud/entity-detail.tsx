import { useState } from 'react'
import { McpUiProvider, useMcpQuery } from '../data/hooks.js'
import type { ExtractedList, ManifestEntity, ManifestRelation } from '../manifest/index.js'
import { formatCellValue, type Row } from '../data/table.js'
import { Button } from '../components/ui/button.js'
import { EntityDeleteDialog } from './entity-delete-dialog.js'
import { EntityFormView } from './entity-form.js'
import { EntityError, EntityLoading } from './states.js'
import type { EntityDetailViewProps } from './registry-parts.js'

function RelationValue({
  related,
  relation,
  value
}: {
  related: ManifestEntity
  relation: ManifestRelation
  value: unknown
}) {
  const query = useMcpQuery(related, 'list', undefined, {
    enabled: value !== null && value !== undefined && typeof value !== 'object'
  })
  if (typeof value === 'object' && value !== null) {
    const labelField = relation.labelField ?? 'name'
    const rec = value as Row
    return <>{formatCellValue(rec[labelField] ?? rec.name ?? rec.title ?? value)}</>
  }
  const items = ((query.data as ExtractedList | undefined)?.items ?? []) as Row[]
  const found = items.find((i) => String(i[relation.targetField]) === String(value))
  if (!found) return <>{formatCellValue(value)}</>
  const labelField = relation.labelField ?? 'name'
  return <>{formatCellValue(found[labelField] ?? found.name ?? found.title ?? value)}</>
}

function EntityDetailInner({
  entity,
  entities,
  record: recordProp,
  id,
  navigate
}: EntityDetailViewProps) {
  const needsFetch = !recordProp && id !== undefined
  const query = useMcpQuery(entity, 'get', { [entity.idField]: id }, { enabled: needsFetch })
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  if (needsFetch && query.isPending) return <EntityLoading />
  if (needsFetch && query.error) return <EntityError error={query.error} />
  const record = (recordProp ?? query.data) as Row | undefined
  if (!record) return <EntityLoading label="No record" />

  const canUpdate = Boolean(entity.views.update)
  const canDelete = Boolean(entity.views.delete)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{entity.title}</h2>
        <div className="flex gap-2">
          {canUpdate ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (navigate) navigate({ view: 'update', entity, id: record[entity.idField] })
                else setEditing(true)
              }}
            >
              Edit
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="outline" size="sm" onClick={() => setDeleting(true)}>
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
      {editing ? (
        <EntityFormView
          entity={entity}
          entities={entities}
          mode="update"
          record={record}
          onSuccess={() => setEditing(false)}
        />
      ) : null}
      {canDelete ? (
        <EntityDeleteDialog
          entity={entity}
          entities={entities}
          record={record}
          open={deleting}
          onOpenChange={setDeleting}
          onSuccess={() => setDeleting(false)}
        />
      ) : null}
    </div>
  )
}

export function EntityDetailView(props: EntityDetailViewProps) {
  if (!props.client) return <EntityDetailInner {...props} />
  return (
    <McpUiProvider client={props.client}>
      <EntityDetailInner {...props} />
    </McpUiProvider>
  )
}
