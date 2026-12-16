import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import type { EntityVerb } from '../config.js'
import { humanize } from '../shared.js'
import type {
  ManifestEntity,
  ManifestField,
  ManifestRelation,
  ManifestWarning,
  ResolvedViews
} from './types.js'
import { buildFields, collectionKeyOf, type FieldToolEntry } from './infer-fields.js'

export { buildFields, type FieldToolEntry } from './infer-fields.js'

export interface InferResult {
  entities: ManifestEntity[]
  warnings: ManifestWarning[]
}

const VERBS: readonly EntityVerb[] = ['list', 'get', 'create', 'update', 'delete']
const MUTATIONS: readonly EntityVerb[] = ['create', 'update', 'delete']
const ORDERED_VERBS: readonly EntityVerb[] = ['get', 'list', 'create', 'update', 'delete']

const singularize = (key: string): string =>
  key.endsWith('ies')
    ? `${key.slice(0, -3)}y`
    : key.endsWith('s') && !key.endsWith('ss')
      ? key.slice(0, -1)
      : key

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

interface GroupingState {
  drafts: Map<string, Draft>
  warnings: ManifestWarning[]
}

function draftFor(state: GroupingState, key: string): Draft {
  let draft = state.drafts.get(key)
  if (!draft)
    state.drafts.set(
      key,
      (draft = { key, tools: {}, dropped: new Set(), params: [], ambiguous: false })
    )
  return draft
}

function assignTool(
  state: GroupingState,
  key: string,
  verb: EntityVerb,
  tool: McpToolDefinition,
  param?: string
): void {
  const draft = draftFor(state, key)
  if (param && !draft.params.includes(param)) draft.params.push(param)
  if (draft.tools[verb] || draft.dropped.has(verb)) {
    draft.ambiguous = true
    if (!draft.dropped.has(verb)) {
      draft.dropped.add(verb)
      delete draft.tools[verb]
      state.warnings.push({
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

const COLLECTION_VERBS: Record<string, EntityVerb> = { GET: 'list', POST: 'create' }
const ITEM_VERBS: Record<string, EntityVerb> = {
  GET: 'get',
  PUT: 'update',
  PATCH: 'update',
  DELETE: 'delete'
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
    const verb = resource ? COLLECTION_VERBS[m] : undefined
    return verb && resource ? { verb, resource } : undefined
  }
  // Item route: exactly one trailing param, resource is the segment before it.
  // Anything after a param (`/users/:id/posts`) is nested and stays ungrouped.
  if (paramIdx !== segments.length - 1 || paramIdx < 1) return undefined
  const verb = ITEM_VERBS[m]
  return verb
    ? { verb, param: segments[paramIdx]!.slice(1), resource: segments[paramIdx - 1]! }
    : undefined
}

function ungroupedWarning(tool: McpToolDefinition, meta: McpRouteMetadata): ManifestWarning {
  return {
    code: 'ungrouped-route',
    tool: tool.name,
    message: `Route ${meta.method} ${meta.path} is not a flat collection/item route; not grouped into an entity.`
  }
}

function groupTool(
  state: GroupingState,
  tool: McpToolDefinition,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
): void {
  const meta = routeMeta.get(tool.name)
  if (meta) {
    const shape = routeVerb(meta.method, meta.path.split('/').filter(Boolean))
    if (!shape) {
      state.warnings.push(ungroupedWarning(tool, meta))
      return
    }
    assignTool(state, shape.resource, shape.verb, tool, shape.param)
    return
  }
  const dot = tool.name.lastIndexOf('.')
  const suffix = dot > 0 ? tool.name.slice(dot + 1) : ''
  if ((VERBS as readonly string[]).includes(suffix)) {
    assignTool(state, tool.name.slice(0, dot), suffix as EntityVerb, tool)
  }
}

function withholdMutations(draft: Draft): void {
  for (const verb of MUTATIONS) {
    delete draft.tools[verb]
    draft.dropped.add(verb)
  }
}

function orderedEntries(draft: Draft): FieldToolEntry[] {
  return ORDERED_VERBS.flatMap((verb) => {
    const tool = draft.tools[verb]
    return tool ? [{ tool, verb }] : []
  })
}

function warnMissingVerbs(
  draft: Draft,
  toolMap: ManifestEntity['tools'],
  warnings: ManifestWarning[]
): void {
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

function toolMapsFor(
  draft: Draft,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
): {
  toolMap: ManifestEntity['tools']
  routeOps: ManifestEntity['routeOps']
  transports: ManifestEntity['transports']
} {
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
  return { toolMap, routeOps, transports }
}

function draftIdField(draft: Draft, fields: ManifestEntity['fields']): string {
  if (fields.some((f) => f.name === 'id')) return 'id'
  return draft.params.length === 1 ? draft.params[0]! : 'id'
}

function finalizeDraft(
  draft: Draft,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>,
  warnings: ManifestWarning[]
): ManifestEntity {
  if (draft.params.length > 1) {
    draft.ambiguous = true
    warnings.push({
      code: 'ambiguous-id',
      entity: draft.key,
      message: `Item routes for ${draft.key} disagree on the id parameter (${draft.params.join(', ')}); all mutations withheld (read-only).`
    })
  }
  if (draft.ambiguous) withholdMutations(draft)

  const ordered = orderedEntries(draft)
  const fields = buildFields(ordered, routeMeta)
  const { toolMap, routeOps, transports } = toolMapsFor(draft, routeMeta)
  const entity: ManifestEntity = {
    key: draft.key,
    title: humanize(draft.key.split('.').pop()!),
    idField: draftIdField(draft, fields),
    tools: toolMap,
    routeOps,
    fields,
    relations: [],
    views: defaultViews({ tools: toolMap }),
    transports
  }
  const collectionKey = collectionKeyOf(ordered, routeMeta)
  if (collectionKey) entity.collectionKey = collectionKey
  warnMissingVerbs(draft, toolMap, warnings)
  return entity
}

function indexByBase(all: ManifestEntity[]): Map<string, ManifestEntity> {
  const byBase = new Map<string, ManifestEntity>()
  for (const other of all) {
    const own = other.key.toLowerCase()
    byBase.set(own, other)
    byBase.set(singularize(own), other)
  }
  return byBase
}

function refRelationFor(
  field: ManifestField,
  byBase: ReadonlyMap<string, ManifestEntity>
): ManifestRelation | undefined {
  const ref = typeof field.schema?.$ref === 'string' ? field.schema.$ref : undefined
  if (!ref) return undefined
  const base = ref.split('/').pop()!.toLowerCase()
  const target = byBase.get(base) ?? byBase.get(singularize(base))
  return target ? relationForField(field, target, 'ref') : undefined
}

function relationForField(
  field: ManifestField,
  target: ManifestEntity,
  source: ManifestRelation['source']
): ManifestRelation {
  return { field: field.name, entity: target.key, targetField: target.idField, source }
}

function fkRelationFor(
  field: ManifestField,
  byBase: ReadonlyMap<string, ManifestEntity>
): ManifestRelation | undefined {
  const fkBase = field.name.replace(/(_id|Id)$/, '')
  if (fkBase === field.name) return undefined
  const target = byBase.get(fkBase.toLowerCase())
  return target ? relationForField(field, target, 'field') : undefined
}

export function relationsFor(entity: ManifestEntity, all: ManifestEntity[]): ManifestRelation[] {
  const byBase = indexByBase(all)
  const relations: ManifestRelation[] = []
  for (const field of entity.fields) {
    const relation = refRelationFor(field, byBase) ?? fkRelationFor(field, byBase)
    if (relation) relations.push(relation)
  }
  return relations
}

export function inferEntities(
  tools: Iterable<McpToolDefinition>,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
): InferResult {
  const state: GroupingState = { drafts: new Map(), warnings: [] }
  for (const tool of tools) groupTool(state, tool, routeMeta)
  const entities = [...state.drafts.values()].map((draft) =>
    finalizeDraft(draft, routeMeta, state.warnings)
  )
  for (const entity of entities) entity.relations = relationsFor(entity, entities)
  return { entities, warnings: state.warnings }
}
