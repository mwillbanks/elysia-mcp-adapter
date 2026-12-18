import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import type {
  DeclaredEntity,
  DeclaredFieldOverride,
  McpAppConfig,
  McpTransport
} from '../config.js'
import { buildFields, type FieldToolEntry } from './infer-fields.js'
import type { ManifestEntity, ManifestField, ManifestWarning, ResolvedViews } from './types.js'
import { humanize } from '../shared.js'

/**
 * Segment glob matcher: patterns and names split on '.'. A '*' segment matches
 * exactly one segment; the lone pattern '*' matches everything. No other
 * operators — keep patterns literal (`users.*`, `secrets.*`, `*`).
 */
function matchesPattern(pattern: string, name: string): boolean {
  if (pattern === '*') return true
  const p = pattern.split('.')
  const n = name.split('.')
  return p.length === n.length && p.every((seg, i) => seg === '*' || seg === n[i])
}

export const anyMatch = (patterns: readonly string[], name: string): boolean =>
  patterns.some((p) => matchesPattern(p, name))

const VERB_KEYS = new Set(['list', 'get', 'create', 'update', 'delete'])

const isVerbKey = (key: string): boolean => VERB_KEYS.has(key)

function viewsForTools(tools: ManifestEntity['tools']): ResolvedViews {
  return {
    list: Boolean(tools.list),
    detail: Boolean(tools.get),
    create: tools.create ? 'page' : false,
    update: tools.update ? 'page' : false,
    delete: tools.delete ? 'dialog' : false
  }
}

function toolSurvivesScoping(
  toolName: string,
  entityKey: string,
  include: readonly string[],
  exclude: readonly string[]
): boolean {
  const included = anyMatch(include, toolName) || anyMatch(include, entityKey)
  const excluded = anyMatch(exclude, toolName) || anyMatch(exclude, entityKey)
  return included && !excluded
}

export function scopedEntity(
  entity: ManifestEntity,
  include: readonly string[],
  exclude: readonly string[]
): ManifestEntity | undefined {
  const tools: ManifestEntity['tools'] = {}
  const routeOps: ManifestEntity['routeOps'] = { ...entity.routeOps }
  for (const [verb, toolName] of Object.entries(entity.tools)) {
    if (!toolSurvivesScoping(toolName!, entity.key, include, exclude)) {
      delete routeOps[verb as keyof ManifestEntity['routeOps']]
      continue
    }
    tools[verb] = toolName
  }
  if (Object.keys(tools).length === 0) return undefined
  return { ...entity, tools, routeOps, views: viewsForTools(tools) }
}

const toolKeyForView = (view: string): string =>
  view === 'detail' ? 'get' : view === 'edit' ? 'update' : view

const defaultModeForView = (view: string): boolean | 'page' | 'dialog' => {
  if (view === 'delete') return 'dialog'
  if (view === 'create' || view === 'update' || view === 'edit') return 'page'
  return true
}

function resolveDeclaredView(
  view: string,
  value: boolean | 'page' | 'dialog' | 'sheet' | undefined,
  hasTool: boolean
): boolean | 'page' | 'dialog' | 'sheet' | undefined {
  if (value === false) return false
  if (value === true) return hasTool ? defaultModeForView(view) : false
  if (value !== undefined) return hasTool ? value : false
  return undefined
}

export function resolveViews(entity: ManifestEntity, declared?: DeclaredEntity): ResolvedViews {
  const views: ResolvedViews = { ...entity.views }
  for (const [view, value] of Object.entries(declared?.views ?? {})) {
    const resolved = resolveDeclaredView(view, value, Boolean(entity.tools[toolKeyForView(view)]))
    if (resolved !== undefined) views[view] = resolved
  }
  // Intersection invariant (unconditional): no view without its tool.
  for (const view of Object.keys(views)) {
    if (!entity.tools[toolKeyForView(view)]) views[view] = false
  }
  return views
}

function warnUnknownTool(
  warnings: ManifestWarning[],
  entityKey: string,
  verbKey: string,
  toolName: string
): void {
  warnings.push({
    code: 'unknown-tool',
    entity: entityKey,
    tool: toolName,
    message: `Declared tool ${toolName} for ${entityKey}.${verbKey} was not found in the registry.`
  })
}

function resolveTransportFor(
  key: string,
  entity: ManifestEntity,
  declared: DeclaredEntity | undefined,
  config: McpAppConfig,
  warnings: ManifestWarning[]
): McpTransport {
  const declaredTransport = declared?.transport
  let resolved: McpTransport =
    typeof declaredTransport === 'string'
      ? declaredTransport
      : (declaredTransport?.[key] ?? config.transport ?? 'mcp')
  const hasRoute = Boolean(entity.routeOps[key as keyof ManifestEntity['routeOps']])
  if (resolved === 'rest' && !hasRoute) {
    resolved = 'mcp'
    warnings.push({
      code: 'rest-unavailable',
      entity: entity.key,
      tool: entity.tools[key],
      message: `Tool ${entity.tools[key]} has no route metadata; transport rest falls back to mcp.`
    })
  }
  return resolved
}

export function resolveTransports(
  entity: ManifestEntity,
  declared: DeclaredEntity | undefined,
  config: McpAppConfig,
  warnings: ManifestWarning[]
): ManifestEntity['transports'] {
  const transports: ManifestEntity['transports'] = {}
  for (const key of Object.keys(entity.tools)) {
    transports[key] = resolveTransportFor(key, entity, declared, config, warnings)
  }
  return transports
}

/** Collect declared tools into tools/routeOps/referenced entries (declared-only base). */
function collectDeclaredTools(
  declared: DeclaredEntity,
  toolsByName: ReadonlyMap<string, McpToolDefinition>,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>,
  warnings: ManifestWarning[]
): {
  tools: ManifestEntity['tools']
  routeOps: ManifestEntity['routeOps']
  referenced: FieldToolEntry[]
} {
  const tools: ManifestEntity['tools'] = {}
  const routeOps: ManifestEntity['routeOps'] = {}
  const referenced: FieldToolEntry[] = []
  for (const [key, toolName] of Object.entries(declared.tools ?? {})) {
    if (!toolName) continue
    const tool = toolsByName.get(toolName)
    if (!tool) {
      warnUnknownTool(warnings, declared.key, key, toolName)
      continue
    }
    tools[key] = toolName
    referenced.push({ tool, verb: key })
    const meta = routeMeta.get(toolName)
    if (meta && isVerbKey(key)) routeOps[key] = meta
  }
  return { tools, routeOps, referenced }
}

export function declaredOnlyEntity(
  declared: DeclaredEntity,
  toolsByName: ReadonlyMap<string, McpToolDefinition>,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>,
  warnings: ManifestWarning[]
): ManifestEntity {
  const { tools, routeOps, referenced } = collectDeclaredTools(
    declared,
    toolsByName,
    routeMeta,
    warnings
  )
  const entity: ManifestEntity = {
    key: declared.key,
    title: declared.title ?? humanize(declared.key.split('.').pop()!),
    idField: declared.idField ?? 'id',
    tools,
    routeOps,
    fields: buildFields(referenced, routeMeta),
    relations: [],
    views: viewsForTools(tools),
    transports: {}
  }
  if (declared.collectionKey) entity.collectionKey = declared.collectionKey
  return entity
}

function dropTool(
  tools: ManifestEntity['tools'],
  routeOps: ManifestEntity['routeOps'],
  key: string
): void {
  delete tools[key]
  delete routeOps[key as keyof ManifestEntity['routeOps']]
}

/** Tool-pattern excludes apply once, for both merge branches: inferred tools
 * already scoped, declared mappings must not resurrect them. */
function applyExcludesToTools(
  tools: ManifestEntity['tools'],
  routeOps: ManifestEntity['routeOps'],
  exclude: readonly string[]
): void {
  for (const [key, toolName] of Object.entries(tools)) {
    if (toolName !== undefined && anyMatch(exclude, toolName)) dropTool(tools, routeOps, key)
  }
}

function applyRouteOp(
  routeOps: ManifestEntity['routeOps'],
  key: string,
  toolName: string,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
): void {
  const meta = routeMeta.get(toolName)
  if (meta && isVerbKey(key)) {
    routeOps[key] = meta
  } else if (!meta) {
    delete routeOps[key as keyof ManifestEntity['routeOps']]
  }
}

function applyDeclaredTools(input: {
  tools: ManifestEntity['tools']
  routeOps: ManifestEntity['routeOps']
  entityKey: string
  declared: DeclaredEntity
  toolsByName: ReadonlyMap<string, McpToolDefinition>
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
  warnings: ManifestWarning[]
  exclude: readonly string[]
}): void {
  const { tools, routeOps } = input
  for (const [key, toolName] of Object.entries(input.declared.tools ?? {})) {
    if (!toolName) continue
    if (anyMatch(input.exclude, toolName)) {
      dropTool(tools, routeOps, key)
      continue
    }
    if (!input.toolsByName.has(toolName)) {
      warnUnknownTool(input.warnings, input.entityKey, key, toolName)
      dropTool(tools, routeOps, key)
      continue
    }
    tools[key] = toolName
    applyRouteOp(routeOps, key, toolName, input.routeMeta)
  }
}

function applyFieldOverride(
  fields: ManifestField[],
  name: string,
  override: DeclaredFieldOverride
): ManifestField[] {
  let field = fields.find((f) => f.name === name)
  if (!field) {
    field = { name, type: 'unknown', label: humanize(name), required: false, schema: {} }
    fields.push(field)
  }
  if (override.hidden) return fields.filter((f) => f.name !== name)
  copyFieldOverride(field, override)
  return fields
}

function copyFieldOverride(field: ManifestField, override: DeclaredFieldOverride) {
  if (override.label !== undefined) field.label = override.label
  if (override.widget !== undefined) field.widget = override.widget
  if (override.required !== undefined) field.required = override.required
  if (override.readOnly !== undefined) field.readOnly = override.readOnly
  if (override.order !== undefined) field.order = override.order
  if (override.list !== undefined) field.list = override.list
  if (override.options !== undefined) field.options = override.options
}

function mergeDeclaredFields(entity: ManifestEntity, declared: DeclaredEntity): ManifestField[] {
  let fields = entity.fields.map((f) => ({ ...f }))
  for (const [name, override] of Object.entries(declared.fields ?? {})) {
    fields = applyFieldOverride(fields, name, override)
  }
  if (!declared.columns?.length) return fields
  const rank = new Map(declared.columns.map((name, i) => [name, i]))
  return [...fields].sort((a, b) => (rank.get(a.name) ?? Infinity) - (rank.get(b.name) ?? Infinity))
}

export function mergeDeclared(
  entity: ManifestEntity,
  declared: DeclaredEntity,
  toolsByName: ReadonlyMap<string, McpToolDefinition>,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>,
  warnings: ManifestWarning[],
  applyTools = true,
  exclude: readonly string[] = []
): ManifestEntity {
  const tools: ManifestEntity['tools'] = { ...entity.tools }
  const routeOps: ManifestEntity['routeOps'] = { ...entity.routeOps }
  applyExcludesToTools(tools, routeOps, exclude)
  if (applyTools) {
    applyDeclaredTools({
      tools,
      routeOps,
      entityKey: entity.key,
      declared,
      toolsByName,
      routeMeta,
      warnings,
      exclude
    })
  }
  const merged: ManifestEntity = {
    ...entity,
    title: declared.title ?? entity.title,
    idField: declared.idField ?? entity.idField,
    collectionKey: declared.collectionKey ?? entity.collectionKey,
    tools,
    routeOps,
    fields: mergeDeclaredFields(entity, declared)
  }
  if (declared.table) merged.table = declared.table
  if (merged.collectionKey === undefined) delete merged.collectionKey
  return merged
}
