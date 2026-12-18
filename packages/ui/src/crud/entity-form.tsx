import { useForm } from '@tanstack/react-form'
import { useMemo, useState, type ReactNode } from 'react'
import { McpUiProvider, useMcpMutation } from '../data/hooks.js'
import {
  applyServerIssues,
  coerceValues,
  decodeOptionValue,
  encodeOptionChange,
  editableFields,
  extractServerIssues,
  initialValues,
  isSecretField,
  validateFieldValue,
  type FormLike,
  type FormMode,
  type ServerIssue
} from '../data/form.js'
import type { ManifestEntity, ManifestField, ManifestRelation } from '../manifest/index.js'
import type { McpUiClient } from '../runtime/client.js'
import { Button } from '../components/ui/button.js'
import { Input } from '../components/ui/input.js'
import { Label } from '../components/ui/label.js'
import { Switch } from '../components/ui/switch.js'
import type { Row } from '../data/table.js'
import { useOptionalMcpUiRegistry } from '../registry-context.js'
import { defaultFieldWidgets, widgetForField } from './field-widgets.js'
import { createElement } from 'react'
import {
  entityViewKey,
  type EntityFormViewProps,
  type FieldWidgetComponent
} from './registry-parts.js'
import { idArgKey } from '../args.js'
import { RelationSelect } from './relation-select.js'

function relationFor(entity: ManifestEntity, fieldName: string): ManifestRelation | undefined {
  return entity.relations.find((r) => r.field === fieldName)
}

function relatedEntity(
  entities: readonly ManifestEntity[] | undefined,
  key: string
): ManifestEntity | undefined {
  return entities?.find((e) => e.key === key)
}

function fieldInputType(field: ManifestField): string {
  if (isSecretField(field)) return 'password'
  if (field.format === 'email' || field.widget === 'email') return 'email'
  if (field.format === 'date') return 'date'
  if (field.format === 'date-time' || field.widget === 'datetime') return 'datetime-local'
  if (field.type === 'number' || field.type === 'integer') return 'number'
  return 'text'
}

function errorText(errors: readonly unknown[]): string[] {
  return errors.map((e) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e)))
}

const isOptionField = (field: ManifestField): boolean =>
  Boolean(field.enum?.length || field.options?.length)

/** Single-representation decode for option fields: state stays DOM-encoded,
 * typed widgets/relations receive the decoded value. */
function decodedOptionValue(field: ManifestField, value: unknown): unknown {
  if (!isOptionField(field)) return value
  const decoded = decodeOptionValue(field, value)
  return decoded.found ? decoded.value : value
}

function encodeTypedChange(field: ManifestField, value: unknown): unknown {
  return isOptionField(field) ? encodeOptionChange(field, value) : value
}

function CustomWidgetControl({
  widget,
  entity,
  field,
  id,
  value,
  onChange
}: {
  widget: { component: FieldWidgetComponent }
  entity: ManifestEntity
  field: ManifestField
  id: string
  value: unknown
  onChange(value: unknown): void
}) {
  return createElement(widget.component, {
    field,
    entity,
    id,
    label: field.label,
    value: decodedOptionValue(field, value),
    disabled: Boolean(field.readOnly),
    required: field.required,
    onChange: (v: unknown) => onChange(encodeTypedChange(field, v))
  })
}

function TextFieldControl({
  field,
  id,
  value,
  onChange
}: {
  field: ManifestField
  id: string
  value: unknown
  onChange(value: unknown): void
}) {
  const inputType = fieldInputType(field)
  return (
    <Input
      id={id}
      type={inputType}
      step={inputType === 'number' || inputType === 'datetime-local' ? 'any' : undefined}
      value={value === undefined || value === null ? '' : String(value)}
      onInput={(e) => onChange(e.currentTarget.value)}
    />
  )
}

/** Registry custom widget wins, except per-kind overrides on relation
 * fields (which need the fetched options); per-field always wins. */
function isCustomWidget(
  widget: { component: FieldWidgetComponent; custom: boolean; perField: boolean } | undefined,
  hasRelated: boolean
): widget is { component: FieldWidgetComponent; custom: boolean; perField: boolean } {
  if (!widget?.custom) return false
  return widget.perField || !hasRelated
}

function FieldControl({
  entity,
  entities,
  field,
  id,
  value,
  onChange
}: {
  entity: ManifestEntity
  entities: readonly ManifestEntity[] | undefined
  field: ManifestField
  id: string
  value: unknown
  onChange(value: unknown): void
}) {
  const registryCtx = useOptionalMcpUiRegistry()
  const relation = relationFor(entity, field.name)
  const related = relation ? relatedEntity(entities, relation.entity) : undefined
  const widget = registryCtx?.fieldWidgetFor(entity, field)
  // Named default widgets (code, markdown) render their value directly.
  const named = widgetForField(field)

  const props = { entity, field, id, value, onChange }
  // Registry custom widget wins, except per-kind overrides on relation
  // fields (which need the fetched options); per-field always wins.
  const chosen =
    namedWidget(named, widget, props) ??
    customWidget(widget, Boolean(related), props) ??
    relationWidget(related, relation, field, id, value, onChange) ??
    builtinWidget(field, id, value, onChange)
  return chosen ?? <TextFieldControl field={field} id={id} value={value} onChange={onChange} />
}

interface ControlProps {
  entity: ManifestEntity
  field: ManifestField
  id: string
  value: unknown
  onChange(value: unknown): void
}

function namedWidget(
  named: FieldWidgetComponent | undefined,
  widget: { perField: boolean } | undefined,
  props: ControlProps
) {
  return named && !widget?.perField ? createElement(named, props) : null
}

function customWidget(
  widget: { component: FieldWidgetComponent; custom: boolean; perField: boolean } | undefined,
  hasRelated: boolean,
  props: ControlProps
) {
  return isCustomWidget(widget, hasRelated) ? (
    <CustomWidgetControl widget={widget} {...props} />
  ) : null
}

function relationWidget(
  related: ManifestEntity | undefined,
  relation: ManifestRelation | undefined,
  field: ManifestField,
  id: string,
  value: unknown,
  onChange: (value: unknown) => void
) {
  return related && relation ? (
    <RelationSelect
      related={related}
      relation={relation}
      id={id}
      value={decodedOptionValue(field, value)}
      onChange={(v) => onChange(encodeTypedChange(field, v))}
    />
  ) : null
}

function builtinWidget(
  field: ManifestField,
  id: string,
  value: unknown,
  onChange: (value: unknown) => void
) {
  if (isOptionField(field)) {
    return createElement(defaultFieldWidgets.select!, { field, id, value, onChange })
  }
  if (field.widget === 'textarea') {
    return createElement(defaultFieldWidgets.textarea!, {
      field,
      id,
      value,
      disabled: Boolean(field.readOnly),
      onChange
    })
  }
  if (field.type === 'boolean' || field.widget === 'switch') {
    return (
      <Switch
        id={id}
        aria-label={field.label}
        checked={value === true}
        onCheckedChange={(v) => onChange(v)}
      />
    )
  }
  return null
}

/** Payload + id arg for a submit. Array/object fields are not editable in
 * v1; resubmit their original values untouched so a replace-style update
 * cannot blank them. */
function buildSubmitArgs(
  entity: ManifestEntity,
  mode: FormMode,
  record: Row | undefined,
  value: Row
): Row {
  const payload = coerceValues(entity, mode, value)
  if (mode !== 'update' || !record) return payload
  for (const field of entity.fields) {
    if ((field.type === 'array' || field.type === 'object') && record[field.name] !== undefined) {
      payload[field.name] = record[field.name]
    }
  }
  return { [idArgKey(entity, 'update')]: record[entity.idField], ...payload }
}

function EntityFormInner({
  entity,
  entities,
  mode,
  record,
  onSuccess,
  navigate,
  onCancel
}: Omit<EntityFormViewProps, 'client'>) {
  const mutation = useMcpMutation(entity, mode)
  const [unmapped, setUnmapped] = useState<ServerIssue[]>([])
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const fields = useMemo(() => editableFields(entity, mode), [entity, mode])
  const defaults = useMemo(
    () => initialValues(entity, mode, record),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entity.key, mode, record?.[entity.idField]]
  )

  const form = useForm({
    defaultValues: defaults,
    onSubmit: async ({ value }) => {
      setUnmapped([])
      setFormError(undefined)
      try {
        await mutation.mutateAsync(buildSubmitArgs(entity, mode, record, value))
        onSuccess?.()
      } catch (error) {
        const issues = extractServerIssues(error)
        if (issues.length) {
          setUnmapped(
            applyServerIssues(
              form as unknown as FormLike,
              issues,
              fields.map((f) => f.name)
            )
          )
        } else {
          setFormError(error instanceof Error ? error.message : 'Submission failed')
        }
      }
    }
  })

  const renderField = (field: ManifestField): ReactNode => {
    const id = `${entity.key}-${field.name}`
    return (
      <form.Field
        key={field.name}
        name={field.name}
        validators={{ onChange: ({ value }) => validateFieldValue(field, value, mode) }}
      >
        {(f) => {
          const errors = errorText(f.state.meta.errors)
          return (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={id}>
                {field.label}
                {field.required ? ' *' : ''}
              </Label>
              <FieldControl
                entity={entity}
                entities={entities}
                field={field}
                id={id}
                value={f.state.value}
                onChange={(v) => f.handleChange(v)}
              />
              {errors.length ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.join(', ')}
                </p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
    )
  }

  const cancel = onCancel ?? (navigate ? () => navigate({ view: 'list', entity }) : undefined)

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      {fields.map(renderField)}
      {unmapped.length ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {unmapped.map((i) => (
            <p key={`${i.path}-${i.message}`}>{i.message}</p>
          ))}
        </div>
      ) : null}
      {formError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {formError}
        </div>
      ) : null}
      <div className="flex justify-end gap-2">
        {cancel ? (
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={mutation.isPending}>
          {mode === 'create' ? `Create ${entity.title}` : `Update ${entity.title}`}
        </Button>
      </div>
    </form>
  )
}

export function EntityFormView({
  client,
  children: _ignored,
  ...props
}: EntityFormViewProps & { children?: ReactNode }) {
  void _ignored
  // Remount on record switch: TanStack Form keeps touched values across
  // defaultValues changes, which would submit record A's values under B's id.
  const formKey = entityViewKey(props.entity.key, props.mode, props.record?.[props.entity.idField])
  if (!client) return <EntityFormInner key={formKey} {...props} />
  return (
    <McpUiProvider client={client as McpUiClient}>
      <EntityFormInner key={formKey} {...props} />
    </McpUiProvider>
  )
}
