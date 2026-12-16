import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import {
  humanize,
  isRecord,
  requiredKeys,
  schemaEnumValues,
  schemaProp,
  schemaProperties
} from '../shared.js'
import type { ManifestField } from './types.js'

type Schema = Record<string, unknown>

const propsOf = (s: Schema | undefined): Record<string, Schema> =>
  schemaProperties(s) as Record<string, Schema>

/** Unwrap a list output schema to its item schema, reporting an array-valued collection key. */
export function unwrapListSchema(schema: Schema | undefined): {
  item?: Schema
  collectionKey?: string
} {
  if (!isRecord(schema)) return {}
  const items = schemaProp(schema, 'items')
  if (schemaProp(schema, 'type') === 'array' && isRecord(items)) return { item: items }
  for (const [name, prop] of Object.entries(propsOf(schema))) {
    const propItems = schemaProp(prop, 'items')
    if (schemaProp(prop, 'type') === 'array' && isRecord(propItems)) {
      return { item: propItems, collectionKey: name === 'items' ? undefined : name }
    }
  }
  return {}
}

/** Route tool inputs nest slots under body/params/query; explicit tools are flat. */
function bodySchemaOf(
  tool: McpToolDefinition,
  meta: McpRouteMetadata | undefined
): Schema | undefined {
  if (isRecord(meta?.bodySchema)) return meta.bodySchema
  const input = tool.inputSchema
  if (isRecord(input) && isRecord(input.body)) return input.body
  return isRecord(input) ? input : undefined
}

function widgetFor(schema: Schema): string | undefined {
  if (schemaEnumValues(schema)) return 'select'
  if (schemaProp(schema, 'type') === 'boolean') return 'switch'
  if (schemaProp(schema, 'format') === 'email') return 'email'
  if (schemaProp(schema, 'format') === 'date-time') return 'datetime'
  if (schemaProp(schema, 'format') === 'date') return 'date'
  return undefined
}

const FIELD_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object'])

function literalFieldType(literals: readonly unknown[]): ManifestField['type'] {
  if (literals.every((v) => typeof v === 'number'))
    return literals.every((v) => Number.isInteger(v)) ? 'integer' : 'number'
  if (literals.every((v) => typeof v === 'boolean')) return 'boolean'
  return 'string'
}

function fieldType(schema: Schema): ManifestField['type'] {
  const t = schemaProp(schema, 'type')
  if (typeof t === 'string' && FIELD_TYPES.has(t)) return t as ManifestField['type']
  const literals = schemaEnumValues(schema)
  if (literals?.length) return literalFieldType(literals)
  return Array.isArray(schemaProp(schema, 'enum')) ? 'string' : 'unknown'
}

export interface FieldToolEntry {
  tool: McpToolDefinition
  verb?: string
}

function outputSchemaOf(
  tool: McpToolDefinition,
  meta: McpRouteMetadata | undefined
): Schema | undefined {
  return (isRecord(tool.outputSchema) ? tool.outputSchema : undefined) ?? meta?.responseSchema
}

function verbFromToolName(name: string): string | undefined {
  if (name.endsWith('.list')) return 'list'
  if (name.endsWith('.get')) return 'get'
  return undefined
}

/** Envelope key (`item`/`record`) holding the detail object, if present. */
function envelopeKeyOf(props: Record<string, Schema>): string | undefined {
  return (['item', 'record'] as const).find((k) => {
    const candidate = props[k]
    return (
      candidate !== undefined &&
      (Object.keys(propsOf(candidate)).length > 0 || schemaProp(candidate, 'type') === 'array')
    )
  })
}

function envelopeItemSchema(output: Schema): Schema {
  const props = propsOf(output)
  const envKey = envelopeKeyOf(props)
  if (!envKey) return output
  const candidate = props[envKey]!
  if (schemaProp(candidate, 'type') !== 'array') return candidate
  return (schemaProp(candidate, 'items') as Schema | undefined) ?? output
}

function itemSchemaFromOutput(
  output: Schema,
  effectiveVerb: string | undefined
): Schema | undefined {
  if (effectiveVerb === 'list') return unwrapListSchema(output).item ?? output
  if (effectiveVerb === 'get') return envelopeItemSchema(output)
  return undefined
}

function findItemSchema(
  entries: readonly FieldToolEntry[],
  metas: ReadonlyMap<string, McpRouteMetadata>
): Schema | undefined {
  for (const { tool, verb } of entries) {
    const output = outputSchemaOf(tool, metas.get(tool.name))
    if (!output) continue
    const itemSchema = itemSchemaFromOutput(output, verb ?? verbFromToolName(tool.name))
    if (itemSchema) return itemSchema
  }
  return undefined
}

interface FormSchemas {
  formProps: Record<string, Schema>
  formRequired: Set<string>
  hasForm: boolean
}

/** Form schemas (create/update bodies) contribute required/widget/readOnly
 * enrichment ONLY — read tools never contribute form fields, so read-only
 * entities keep output `required`. A body with no properties counts as no form. */
function collectFormSchemas(
  entries: readonly FieldToolEntry[],
  metas: ReadonlyMap<string, McpRouteMetadata>
): FormSchemas {
  const formProps: Record<string, Schema> = {}
  const formRequired = new Set<string>()
  let hasForm = false
  for (const { tool, verb } of entries) {
    if (verb !== 'create' && verb !== 'update') continue
    const body = bodySchemaOf(tool, metas.get(tool.name))
    if (!body || Object.keys(propsOf(body)).length === 0) continue
    hasForm = true
    for (const [name, prop] of Object.entries(propsOf(body))) formProps[name] ??= prop
    for (const name of requiredKeys(body)) formRequired.add(name)
  }
  return { formProps, formRequired, hasForm }
}

function makeField(
  name: string,
  schema: Schema,
  form: FormSchemas,
  itemSchema: Schema | undefined
): ManifestField {
  const merged: Schema = { ...schema, ...(form.formProps[name] ?? {}) }
  const field: ManifestField = {
    name,
    type: fieldType(merged),
    label: humanize(name),
    required: form.hasForm ? form.formRequired.has(name) : requiredKeys(itemSchema).includes(name),
    schema: merged
  }
  const widget = widgetFor(merged)
  if (widget) field.widget = widget
  const format = schemaProp(merged, 'format')
  if (typeof format === 'string') field.format = format
  const enumValues = schemaEnumValues(merged)
  if (Array.isArray(enumValues)) field.enum = enumValues as ManifestField['enum']
  if (form.hasForm && !(name in form.formProps)) field.readOnly = true
  return field
}

/**
 * Fields from the detail/list output schema (columns/detail), enriched with
 * required/widget/readOnly from create/update form schemas ONLY.
 */
export function buildFields(
  entries: readonly FieldToolEntry[],
  metas: ReadonlyMap<string, McpRouteMetadata>
): ManifestField[] {
  const itemSchema = findItemSchema(entries, metas)
  const form = collectFormSchemas(entries, metas)
  const fields: ManifestField[] = []
  const seen = new Set<string>()
  const push = (name: string, schema: Schema): void => {
    if (seen.has(name)) return
    seen.add(name)
    fields.push(makeField(name, schema, form, itemSchema))
  }
  for (const [name, schema] of Object.entries(propsOf(itemSchema))) push(name, schema)
  for (const [name, schema] of Object.entries(form.formProps)) push(name, schema)
  return fields
}

export function collectionKeyOf(
  entries: readonly FieldToolEntry[],
  metas: ReadonlyMap<string, McpRouteMetadata>
): string | undefined {
  for (const { tool, verb } of entries) {
    if (verb !== 'list' && tool.name.endsWith('.list') === false) continue
    const key = unwrapListSchema(outputSchemaOf(tool, metas.get(tool.name))).collectionKey
    if (key) return key
  }
  return undefined
}
