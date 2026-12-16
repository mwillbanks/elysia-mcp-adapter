import { useForm } from '@tanstack/react-form'
import { useMemo, useState, type ReactNode } from 'react'
import { McpUiProvider, useMcpAllRows, useMcpMutation } from '../data/hooks.js'
import {
  applyServerIssues,
  coerceValues,
  decodeOptionValue,
  encodeOptionChange,
  encodeOptionValue,
  editableFields,
  extractServerIssues,
  initialValues,
  isSecretField,
  validateFieldValue,
  type FormLike,
  type ServerIssue
} from '../data/form.js'
import type {
  ExtractedList,
  ManifestEntity,
  ManifestField,
  ManifestRelation
} from '../manifest/index.js'
import type { McpUiClient } from '../runtime/client.js'
import { Button } from '../components/ui/button.js'
import { Input } from '../components/ui/input.js'
import { Label } from '../components/ui/label.js'
import { Select } from '../components/ui/select.js'
import { Switch } from '../components/ui/switch.js'
import type { Row } from '../data/table.js'
import { useOptionalMcpUiRegistry } from '../registry-context.js'
import { defaultFieldWidgets } from './field-widgets.js'
import { createElement } from 'react'
import { entityViewKey, type EntityFormViewProps } from './registry-parts.js'
import { idArgKey } from '../args.js'

function relationFor(entity: ManifestEntity, fieldName: string): ManifestRelation | undefined {
  return entity.relations.find((r) => r.field === fieldName)
}

function relatedEntity(
  entities: readonly ManifestEntity[] | undefined,
  key: string
): ManifestEntity | undefined {
  return entities?.find((e) => e.key === key)
}

function optionLabel(item: Row, relation: ManifestRelation): string {
  const labelField = relation.labelField ?? 'name'
  const v = item[labelField] ?? item.title ?? item[relation.targetField]
  return v === undefined ? String(item[relation.targetField] ?? '') : String(v)
}

function RelationSelect({
  related,
  relation,
  id,
  value,
  onChange
}: {
  related: ManifestEntity
  relation: ManifestRelation
  id: string
  value: unknown
  onChange(value: unknown): void
}) {
  const query = useMcpAllRows(related)
  const items = (query.data ?? []) as Row[]
  // Option values go through the shared codec with the fetched id set as the
  // enum: cross-type collisions (1 vs "1") stay distinct DOM values, and
  // onChange decodes back to the typed id.
  const idField = {
    name: relation.field,
    type: 'string',
    label: relation.field,
    required: false,
    enum: items.map((i) => i[relation.targetField])
  } as ManifestField
  const encodeId = (v: unknown) => encodeOptionValue(idField, v)
  const currentMissing =
    value !== null &&
    value !== undefined &&
    value !== '' &&
    !items.some(
      (item) =>
        item[relation.targetField] === value || String(item[relation.targetField]) === String(value)
    )
  // Display encoding follows the matched option's own id (cross-type FK
  // `1` vs `"1"`); form state keeps the record's typed value untouched.
  // `undefined` is the clear signal, never a genuine id: it must not
  // exact-match rows that lack the target field.
  const exactItem =
    value === undefined ? undefined : items.find((item) => item[relation.targetField] === value)
  const matchedItem =
    exactItem ?? items.find((item) => String(item[relation.targetField]) === String(value))
  // Clear-looking values (''/null) display their genuine option when an item
  // exactly matches; only unmatched ones fall back to the placeholder.
  const displayValue = exactItem
    ? encodeId(exactItem[relation.targetField])
    : value === null || value === undefined || value === ''
      ? ''
      : encodeId(matchedItem ? matchedItem[relation.targetField] : value)
  return (
    <>
      {query.error ? (
        <p role="alert" className="text-sm text-destructive">
          {query.error instanceof Error ? query.error.message : 'Could not load options'}
        </p>
      ) : null}
      <Select
        id={id}
        value={displayValue}
        onInput={(e) => {
          const raw = e.currentTarget.value
          // Placeholder is a clear signal (undefined), distinct from a
          // genuine '' id, which arrives decoded from its escaped DOM value.
          if (raw === '') onChange(undefined)
          else {
            const decoded = decodeOptionValue(idField, raw)
            onChange(decoded.found ? decoded.value : raw)
          }
        }}
      >
        <option value="">Select…</option>
        {currentMissing ? <option value={encodeId(value)}>{String(value)}</option> : null}
        {items.map((item) => (
          <option
            key={encodeId(item[relation.targetField])}
            value={encodeId(item[relation.targetField])}
          >
            {optionLabel(item, relation)}
          </option>
        ))}
      </Select>
    </>
  )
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

function EntityFormInner({
  entity,
  entities,
  mode,
  record,
  onSuccess
}: Omit<EntityFormViewProps, 'client' | 'navigate'>) {
  const registryCtx = useOptionalMcpUiRegistry()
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
      const payload = coerceValues(entity, mode, value)
      // Array/object fields are not editable in v1; resubmit their original
      // values untouched so a replace-style update cannot blank them.
      if (mode === 'update' && record) {
        for (const field of entity.fields) {
          if (
            (field.type === 'array' || field.type === 'object') &&
            record[field.name] !== undefined
          ) {
            payload[field.name] = record[field.name]
          }
        }
      }
      const args: Row =
        mode === 'update' && record
          ? { [idArgKey(entity, 'update')]: record[entity.idField], ...payload }
          : payload
      try {
        await mutation.mutateAsync(args)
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
    const relation = relationFor(entity, field.name)
    const related = relation ? relatedEntity(entities, relation.entity) : undefined
    return (
      <form.Field
        key={field.name}
        name={field.name}
        validators={{ onChange: ({ value }) => validateFieldValue(field, value, mode) }}
      >
        {(f) => {
          const errors = errorText(f.state.meta.errors)
          const value = f.state.value
          let control: ReactNode
          const widget = registryCtx?.fieldWidgetFor(entity, field)
          // Registry custom widget wins, except per-kind overrides on relation
          // fields (which need the fetched options); per-field always wins.
          if (widget?.custom && (widget.perField || !related)) {
            const WidgetComp = widget.component
            // Custom widgets work in typed values; form state for option
            // fields is DOM-encoded, so decode on the way in and encode
            // typed changes on the way out (single representation inside).
            const isOptionField = Boolean(field.enum?.length || field.options?.length)
            const decoded = isOptionField
              ? decodeOptionValue(field, value)
              : { found: false as const }
            control = createElement(WidgetComp, {
              field,
              entity,
              id,
              label: field.label,
              value: decoded.found ? decoded.value : value,
              disabled: Boolean(field.readOnly),
              required: field.required,
              onChange: (v: unknown) =>
                f.handleChange(isOptionField ? encodeOptionChange(field, v) : v)
            })
          } else if (related && relation) {
            // Same single-representation rule as custom widgets above: option
            // fields hold DOM-encoded state, relations match typed ids.
            const isOptionField = Boolean(field.enum?.length || field.options?.length)
            const decoded = isOptionField
              ? decodeOptionValue(field, value)
              : { found: false as const }
            control = (
              <RelationSelect
                related={related}
                relation={relation}
                id={id}
                value={decoded.found ? decoded.value : value}
                onChange={(v) => f.handleChange(isOptionField ? encodeOptionChange(field, v) : v)}
              />
            )
          } else if (field.enum?.length || field.options?.length) {
            control = createElement(defaultFieldWidgets.select!, {
              field,
              id,
              value,
              onChange: (v: unknown) => f.handleChange(v)
            })
          } else if (field.widget === 'textarea') {
            control = createElement(defaultFieldWidgets.textarea!, {
              field,
              id,
              value,
              disabled: Boolean(field.readOnly),
              onChange: (v: unknown) => f.handleChange(v)
            })
          } else if (field.type === 'boolean' || field.widget === 'switch') {
            control = (
              <Switch
                id={id}
                aria-label={field.label}
                checked={value === true}
                onCheckedChange={(v) => f.handleChange(v)}
              />
            )
          } else {
            control = (
              <Input
                id={id}
                type={fieldInputType(field)}
                step={
                  fieldInputType(field) === 'number' || fieldInputType(field) === 'datetime-local'
                    ? 'any'
                    : undefined
                }
                value={value === undefined || value === null ? '' : String(value)}
                onInput={(e) => f.handleChange(e.currentTarget.value)}
              />
            )
          }
          return (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={id}>
                {field.label}
                {field.required ? ' *' : ''}
              </Label>
              {control}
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
