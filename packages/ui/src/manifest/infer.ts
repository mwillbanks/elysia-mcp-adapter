import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import type { EntityVerb } from '../config.js'
import {
  humanize,
  isRecord,
  requiredKeys,
  schemaEnumValues,
  schemaLiteralEnum,
  schemaProp,
  schemaProperties
} from '../shared.js'
import type {
  ManifestEntity,
  ManifestField,
  ManifestRelation,
  ManifestWarning,
  ResolvedViews
} from './types.js'

export interface InferResult {
  entities: ManifestEntity[]
  warnings: ManifestWarning[]
}

const VERBS: readonly EntityVerb[] = ['list', 'get', 'create', 'update', 'delete']
const MUTATIONS: readonly EntityVerb[] = ['create', 'update', 'delete']

type Schema = Record<string, unknown>

const propsOf = (s: Schema | undefined): Record<string, Schema> =>
  schemaProperties(s) as Record<string, Schema>
const singularize = (key: string): string =>
  key.endsWith('ies')
    ? `${key.slice(0, -3)}y`
    : key.endsWith('s') && !key.endsWith('ss')
      ? key.slice(0, -1)
      : key

/** Unwrap a list output schema to its item schema, reporting an array-valued collection key. */
function unwrapListSchema(schema: Schema | undefined): { item?: Schema; collectionKey?: string } {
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
  if (Array.isArray(schemaProp(schema, 'enum')) || schemaLiteralEnum(schema)) return 'select'
  if (schemaProp(schema, 'type') === 'boolean') return 'switch'
  if (schemaProp(schema, 'format') === 'email') return 'email'
  if (schemaProp(schema, 'format') === 'date-time') return 'datetime'
  if (schemaProp(schema, 'format') === 'date') return 'date'
  return undefined
}

function fieldType(schema: Schema): ManifestField['type'] {
  const t = schemaProp(schema, 'type')
  if (
    t === 'string' ||
    t === 'number' ||
    t === 'integer' ||
    t === 'boolean' ||
    t === 'array' ||
    t === 'object'
  )
    return t
  const literals = schemaLiteralEnum(schema)
  if (literals?.length) {
    if (literals.every((v) => typeof v === 'number'))
      return literals.every((v) => Number.isInteger(v)) ? 'integer' : 'number'
    if (literals.every((v) => typeof v === 'boolean')) return 'boolean'
    return 'string'
  }
  return Array.isArray(schemaProp(schema, 'enum')) ? 'string' : 'unknown'
}

export interface FieldToolEntry {
  tool: McpToolDefinition
  verb?: string
}

/**
 * Fields from the detail/list output schema (columns/detail), enriched with
 * required/widget/readOnly from create/update form schemas ONLY — read tools
 * never contribute form fields, so read-only entities keep output `required`.
 * A create/update schema with no properties counts as no form.
 */
export function buildFields(
  entries: readonly FieldToolEntry[],
  metas: ReadonlyMap<string, McpRouteMetadata>
): ManifestField[] {
  let itemSchema: Schema | undefined
  for (const { tool, verb } of entries) {
    const meta = metas.get(tool.name)
    const output =
      (isRecord(tool.outputSchema) ? tool.outputSchema : undefined) ?? meta?.responseSchema
    if (!output) continue
    const effectiveVerb =
      verb ??
      (tool.name.endsWith('.list') ? 'list' : tool.name.endsWith('.get') ? 'get' : undefined)
    if (effectiveVerb === 'list') {
      itemSchema = unwrapListSchema(output).item ?? output
      break
    }
    if (effectiveVerb === 'get') {
      // {item}/{record} envelope (siblings like meta allowed, mirroring
      // runtime extractRecord): fields live under that property when it is
      // an object schema or an array-of-objects schema.
      const props = propsOf(output)
      const envKey = (['item', 'record'] as const).find((k) => {
        const candidate = props[k]
        return (
          candidate !== undefined &&
          (Object.keys(propsOf(candidate)).length > 0 || schemaProp(candidate, 'type') === 'array')
        )
      })
      if (envKey) {
        const candidate = props[envKey]!
        itemSchema =
          schemaProp(candidate, 'type') === 'array'
            ? ((schemaProp(candidate, 'items') as Schema | undefined) ?? output)
            : candidate
      } else {
        itemSchema = output
      }
      break
    }
  }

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

  const fields: ManifestField[] = []
  const seen = new Set<string>()
  const push = (name: string, schema: Schema) => {
    if (seen.has(name)) return
    seen.add(name)
    const merged: Schema = { ...schema, ...(formProps[name] ?? {}) }
    const field: ManifestField = {
      name,
      type: fieldType(merged),
      label: humanize(name),
      required: hasForm ? formRequired.has(name) : requiredKeys(itemSchema).includes(name),
      schema: merged
    }
    const widget = widgetFor(merged)
    if (widget) field.widget = widget
    const format = schemaProp(merged, 'format')
    if (typeof format === 'string') field.format = format
    const enumValues = schemaEnumValues(merged) ?? schemaLiteralEnum(merged)
    if (Array.isArray(enumValues)) field.enum = enumValues as ManifestField['enum']
    if (hasForm && !(name in formProps)) field.readOnly = true
    fields.push(field)
  }
  for (const [name, schema] of Object.entries(propsOf(itemSchema))) push(name, schema)
  for (const [name, schema] of Object.entries(formProps)) push(name, schema)
  return fields
}

function collectionKeyOf(
  entries: readonly FieldToolEntry[],
  metas: ReadonlyMap<string, McpRouteMetadata>
): string | undefined {
  for (const { tool, verb } of entries) {
    if (verb !== 'list' && tool.name.endsWith('.list') === false) continue
    const output = isRecord(tool.outputSchema)
      ? tool.outputSchema
      : metas.get(tool.name)?.responseSchema
    const key = unwrapListSchema(output).collectionKey
    if (key) return key
  }
  return undefined
}

function defaultViews(entity: Pick<ManifestEntity, 'tools'>): ResolvedViews {
  return {
    list: Boolean(entity.tools.list),
    detail: Boolean(entity.tools.get),
    create: entity.tools.create ? 'page' : false,
    update: entity.tools.update ? 'page' : false,
    delete: entity.tools.delete ? 'dialog' : false
  }
}

interface Draft {
  key: string
  tools: Partial<Record<EntityVerb, McpToolDefinition>>
  dropped: Set<EntityVerb>
  params: string[]
  /** Genuine ambiguity (duplicate verb / conflicting params): withhold ALL mutations. */
  ambiguous: boolean
}

function routeVerb(
  method: string,
  segments: string[]
): { verb: EntityVerb; param?: string; resource: string } | undefined {
  const m = method.toUpperCase()
  const paramIdx = segments.findIndex((s) => s.startsWith(':'))
  if (paramIdx === -1) {
    // Collection route: resource is the trailing segment (prefix segments
    // like `/api` are mount prefixes, e.g. from Elysia `.group('/api', …)`).
    const resource = segments[segments.length - 1]
    if (!resource) return undefined
    if (m === 'GET') return { verb: 'list', resource }
    if (m === 'POST') return { verb: 'create', resource }
    return undefined
  }
  // Item route: exactly one trailing param, resource is the segment before it.
  // Anything after a param (`/users/:id/posts`) is nested and stays ungrouped.
  if (paramIdx === segments.length - 1 && paramIdx >= 1) {
    const param = segments[paramIdx]!.slice(1)
    const resource = segments[paramIdx - 1]!
    if (m === 'GET') return { verb: 'get', param, resource }
    if (m === 'PUT' || m === 'PATCH') return { verb: 'update', param, resource }
    if (m === 'DELETE') return { verb: 'delete', param, resource }
  }
  return undefined
}

export function relationsFor(entity: ManifestEntity, all: ManifestEntity[]): ManifestRelation[] {
  const relations: ManifestRelation[] = []
  const byBase = new Map<string, ManifestEntity>()
  for (const other of all) {
    if (other === entity) {
      const own = other.key.toLowerCase()
      byBase.set(own, other)
      byBase.set(singularize(own), other)
      continue
    }
    byBase.set(other.key.toLowerCase(), other)
    byBase.set(singularize(other.key.toLowerCase()), other)
  }
  for (const field of entity.fields) {
    const ref = typeof field.schema?.$ref === 'string' ? field.schema.$ref : undefined
    if (ref) {
      const base = ref.split('/').pop()!.toLowerCase()
      const target = byBase.get(base) ?? byBase.get(singularize(base))
      if (target) {
        relations.push({
          field: field.name,
          entity: target.key,
          targetField: target.idField,
          source: 'ref'
        })
        continue
      }
    }
    const fkBase = field.name.replace(/(_id|Id)$/, '')
    if (fkBase !== field.name) {
      const target = byBase.get(fkBase.toLowerCase())
      if (target) {
        relations.push({
          field: field.name,
          entity: target.key,
          targetField: target.idField,
          source: 'field'
        })
      }
    }
  }
  return relations
}

export function inferEntities(
  tools: Iterable<McpToolDefinition>,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
): InferResult {
  const warnings: ManifestWarning[] = []
  const drafts = new Map<string, Draft>()
  const draftFor = (key: string): Draft => {
    let draft = drafts.get(key)
    if (!draft)
      drafts.set(
        key,
        (draft = { key, tools: {}, dropped: new Set(), params: [], ambiguous: false })
      )
    return draft
  }
  const assign = (key: string, verb: EntityVerb, tool: McpToolDefinition, param?: string) => {
    const draft = draftFor(key)
    if (param && !draft.params.includes(param)) draft.params.push(param)
    if (draft.tools[verb] || draft.dropped.has(verb)) {
      draft.ambiguous = true
      if (!draft.dropped.has(verb)) {
        draft.dropped.add(verb)
        delete draft.tools[verb]
        warnings.push({
          code: 'ambiguous-verb',
          entity: key,
          tool: tool.name,
          message: `Multiple tools map to ${key}.${verb}; the group is ambiguous, so all mutations are withheld (read-only). Declare tools explicitly to enable writes.`
        })
      }
      return
    }
    draft.tools[verb] = tool
  }

  for (const tool of tools) {
    const meta = routeMeta.get(tool.name)
    if (meta) {
      const segments = meta.path.split('/').filter(Boolean)
      const shape = routeVerb(meta.method, segments)
      if (!shape) {
        warnings.push({
          code: 'ungrouped-route',
          tool: tool.name,
          message: `Route ${meta.method} ${meta.path} is not a flat collection/item route; not grouped into an entity.`
        })
        continue
      }
      assign(shape.resource, shape.verb, tool, shape.param)
      continue
    }
    const dot = tool.name.lastIndexOf('.')
    const suffix = dot > 0 ? tool.name.slice(dot + 1) : ''
    if ((VERBS as readonly string[]).includes(suffix)) {
      assign(tool.name.slice(0, dot), suffix as EntityVerb, tool)
    }
  }

  const entities: ManifestEntity[] = []
  for (const draft of drafts.values()) {
    if (draft.params.length > 1) {
      draft.ambiguous = true
      warnings.push({
        code: 'ambiguous-id',
        entity: draft.key,
        message: `Item routes for ${draft.key} disagree on the id parameter (${draft.params.join(', ')}); all mutations withheld (read-only).`
      })
    }
    if (draft.ambiguous) {
      for (const verb of MUTATIONS) {
        delete draft.tools[verb]
        draft.dropped.add(verb)
      }
    }
    const ordered: FieldToolEntry[] = (
      ['get', 'list', 'create', 'update', 'delete'] as EntityVerb[]
    ).flatMap((verb) => {
      const tool = draft.tools[verb]
      return tool ? [{ tool, verb }] : []
    })
    const fields = buildFields(ordered, routeMeta)
    const paramId = draft.params.length === 1 ? draft.params[0] : undefined
    const idField = fields.some((f) => f.name === 'id') ? 'id' : (paramId ?? 'id')
    const toolMap: ManifestEntity['tools'] = {}
    const routeOps: ManifestEntity['routeOps'] = {}
    const transports: ManifestEntity['transports'] = {}
    for (const verb of VERBS) {
      const verbTool = draft.tools[verb]
      if (!verbTool) continue
      toolMap[verb] = verbTool.name
      transports[verb] = 'mcp'
      const meta = routeMeta.get(verbTool.name)
      if (meta) routeOps[verb] = meta
    }
    const entity: ManifestEntity = {
      key: draft.key,
      title: humanize(draft.key.split('.').pop()!),
      idField,
      tools: toolMap,
      routeOps,
      fields,
      relations: [],
      views: defaultViews({ tools: toolMap }),
      transports
    }
    const collectionKey = collectionKeyOf(ordered, routeMeta)
    if (collectionKey) entity.collectionKey = collectionKey
    entities.push(entity)
    for (const verb of MUTATIONS) {
      if (!toolMap[verb] && !draft.dropped.has(verb)) {
        warnings.push({
          code: 'missing-verb',
          entity: draft.key,
          message: `No ${verb} tool inferred for ${draft.key}; the ${verb} view is unavailable until declared.`
        })
      }
    }
  }
  for (const entity of entities) entity.relations = relationsFor(entity, entities)
  return { entities, warnings }
}
