import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import type { DeclaredEntity, McpAppConfig, McpTransport } from '../config.js'
import { buildFields, inferEntities, relationsFor, type FieldToolEntry } from './infer.js'
import type { ManifestEntity, ManifestWarning, McpUiManifest, ResolvedViews } from './types.js'
import { humanize } from '../shared.js'

export interface BuildManifestInput {
  config: McpAppConfig
  tools: Iterable<McpToolDefinition>
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
}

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

const anyMatch = (patterns: readonly string[], name: string): boolean =>
  patterns.some((p) => matchesPattern(p, name))

function scopedEntity(
  entity: ManifestEntity,
  include: readonly string[],
  exclude: readonly string[]
): ManifestEntity | undefined {
  const tools: ManifestEntity['tools'] = {}
  const routeOps: ManifestEntity['routeOps'] = { ...entity.routeOps }
  for (const [verb, toolName] of Object.entries(entity.tools)) {
    const included = anyMatch(include, toolName!) || anyMatch(include, entity.key)
    const excluded = anyMatch(exclude, toolName!) || anyMatch(exclude, entity.key)
    if (!included || excluded) {
      delete routeOps[verb as keyof ManifestEntity['routeOps']]
      continue
    }
    tools[verb] = toolName
  }
  if (Object.keys(tools).length === 0) return undefined
  const views: ResolvedViews = {
    list: Boolean(tools.list),
    detail: Boolean(tools.get),
    create: tools.create ? 'page' : false,
    update: tools.update ? 'page' : false,
    delete: tools.delete ? 'dialog' : false
  }
  return { ...entity, tools, routeOps, views }
}

const toolKeyForView = (view: string): string =>
  view === 'detail' ? 'get' : view === 'edit' ? 'update' : view
const defaultModeForView = (view: string): boolean | 'page' | 'dialog' =>
  view === 'delete'
    ? 'dialog'
    : view === 'create' || view === 'update' || view === 'edit'
      ? 'page'
      : true

function resolveViews(entity: ManifestEntity, declared?: DeclaredEntity): ResolvedViews {
  const views: ResolvedViews = { ...entity.views }
  for (const [view, value] of Object.entries(declared?.views ?? {})) {
    const hasTool = Boolean(entity.tools[toolKeyForView(view)])
    if (value === false) {
      views[view] = false
    } else if (value === true) {
      views[view] = hasTool ? defaultModeForView(view) : false
    } else if (value !== undefined) {
      views[view] = hasTool ? value : false
    }
  }
  // Intersection invariant (unconditional): no view without its tool.
  for (const view of Object.keys(views)) {
    if (!entity.tools[toolKeyForView(view)]) views[view] = false
  }
  return views
}

function resolveTransports(
  entity: ManifestEntity,
  declared: DeclaredEntity | undefined,
  config: McpAppConfig,
  warnings: ManifestWarning[]
): ManifestEntity['transports'] {
  const transports: ManifestEntity['transports'] = {}
  const declaredTransport = declared?.transport
  for (const key of Object.keys(entity.tools)) {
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
    transports[key] = resolved
  }
  return transports
}

function declaredOnlyEntity(
  declared: DeclaredEntity,
  toolsByName: ReadonlyMap<string, McpToolDefinition>,
  routeMeta: ReadonlyMap<string, McpRouteMetadata>,
  warnings: ManifestWarning[]
): ManifestEntity {
  const tools: ManifestEntity['tools'] = {}
  const routeOps: ManifestEntity['routeOps'] = {}
  const referenced: FieldToolEntry[] = []
  for (const [key, toolName] of Object.entries(declared.tools ?? {})) {
    if (!toolName) continue
    const tool = toolsByName.get(toolName)
    if (!tool) {
      warnings.push({
        code: 'unknown-tool',
        entity: declared.key,
        tool: toolName,
        message: `Declared tool ${toolName} for ${declared.key}.${key} was not found in the registry.`
      })
      continue
    }
    tools[key] = toolName
    referenced.push({ tool, verb: key })
    const meta = routeMeta.get(toolName)
    if (
      meta &&
      (key === 'list' || key === 'get' || key === 'create' || key === 'update' || key === 'delete')
    ) {
      routeOps[key] = meta
    }
  }
  const entity: ManifestEntity = {
    key: declared.key,
    title: declared.title ?? humanize(declared.key.split('.').pop()!),
    idField: declared.idField ?? 'id',
    tools,
    routeOps,
    fields: buildFields(referenced, routeMeta),
    relations: [],
    views: {
      list: Boolean(tools.list),
      detail: Boolean(tools.get),
      create: tools.create ? 'page' : false,
      update: tools.update ? 'page' : false,
      delete: tools.delete ? 'dialog' : false
    },
    transports: {}
  }
  if (declared.collectionKey) entity.collectionKey = declared.collectionKey
  return entity
}

function mergeDeclared(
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
  // Tool-pattern excludes apply here, once, for both merge branches:
  // inferred tools already scoped, declared mappings must not resurrect them.
  for (const [key, toolName] of Object.entries(tools)) {
    if (toolName !== undefined && anyMatch(exclude, toolName)) {
      delete tools[key]
      delete routeOps[key as keyof ManifestEntity['routeOps']]
    }
  }
  for (const [key, toolName] of applyTools ? Object.entries(declared.tools ?? {}) : []) {
    if (!toolName) continue
    if (anyMatch(exclude, toolName)) {
      delete tools[key]
      delete routeOps[key as keyof ManifestEntity['routeOps']]
      continue
    }
    if (!toolsByName.has(toolName)) {
      warnings.push({
        code: 'unknown-tool',
        entity: entity.key,
        tool: toolName,
        message: `Declared tool ${toolName} for ${entity.key}.${key} was not found in the registry.`
      })
      delete tools[key]
      delete routeOps[key as keyof ManifestEntity['routeOps']]
      continue
    }
    tools[key] = toolName
    const meta = routeMeta.get(toolName)
    if (
      meta &&
      (key === 'list' || key === 'get' || key === 'create' || key === 'update' || key === 'delete')
    ) {
      routeOps[key] = meta
    } else if (!meta) {
      delete routeOps[key as keyof ManifestEntity['routeOps']]
    }
  }

  let fields = entity.fields.map((f) => ({ ...f }))
  for (const [name, override] of Object.entries(declared.fields ?? {})) {
    let field = fields.find((f) => f.name === name)
    if (!field) {
      field = { name, type: 'unknown', label: humanize(name), required: false, schema: {} }
      fields.push(field)
    }
    if (override.hidden) {
      fields = fields.filter((f) => f.name !== name)
      continue
    }
    if (override.label !== undefined) field.label = override.label
    if (override.widget !== undefined) field.widget = override.widget
    if (override.required !== undefined) field.required = override.required
    if (override.readOnly !== undefined) field.readOnly = override.readOnly
    if (override.order !== undefined) field.order = override.order
    if (override.options !== undefined) field.options = override.options
    // `component` overrides are client-side registry concerns; the wire manifest drops them.
  }
  if (declared.columns?.length) {
    const rank = new Map(declared.columns.map((name, i) => [name, i]))
    fields = [...fields].sort(
      (a, b) => (rank.get(a.name) ?? Infinity) - (rank.get(b.name) ?? Infinity)
    )
  }

  const merged: ManifestEntity = {
    ...entity,
    title: declared.title ?? entity.title,
    idField: declared.idField ?? entity.idField,
    collectionKey: declared.collectionKey ?? entity.collectionKey,
    tools,
    routeOps,
    fields
  }
  if (merged.collectionKey === undefined) delete merged.collectionKey
  return merged
}

export function buildManifest(input: BuildManifestInput): McpUiManifest {
  const { config, routeMeta } = input
  const tools = [...input.tools]
  const toolsByName = new Map(tools.map((t) => [t.name, t]))
  const warnings: ManifestWarning[] = []

  const { entities: inferred, warnings: inferWarnings } = inferEntities(tools, routeMeta)
  const included = new Map<string, ManifestEntity>()
  for (const entity of inferred) {
    const scoped = scopedEntity(entity, config.include, config.exclude)
    if (scoped) included.set(scoped.key, scoped)
  }

  const inferredByKey = new Map(inferred.map((e) => [e.key, e]))
  const declaredByKey = new Map(config.entities.map((e) => [e.key, e]))
  const excludedByPattern = (entity: ManifestEntity, declared?: DeclaredEntity): boolean =>
    anyMatch(config.exclude, entity.key) ||
    Object.values(entity.tools).some((n) => n !== undefined && anyMatch(config.exclude, n)) ||
    Object.values(declared?.tools ?? {}).some((n) => n !== undefined && anyMatch(config.exclude, n))
  for (const declared of config.entities) {
    // One scoping predicate for entity-key excludes, same as scopedEntity:
    // an entity-key match excludes the entity outright, declared or not.
    if (anyMatch(config.exclude, declared.key)) continue
    const inferredUnscoped = inferredByKey.get(declared.key)
    // Unscoped inferred base only when it was absent by non-inclusion; an
    // exclude() match must not resurrect inferred tools for a declared entity.
    const inferred =
      included.get(declared.key) ??
      (inferredUnscoped && !excludedByPattern(inferredUnscoped, declared)
        ? inferredUnscoped
        : undefined)
    if (inferred) {
      const merged = mergeDeclared(
        inferred,
        declared,
        toolsByName,
        routeMeta,
        warnings,
        true,
        config.exclude
      )
      // No tools left after exclude filtering: no ghost entity (same
      // invariant scopedEntity enforces for inferred entities). Deleting
      // the seeded scoped entry matters: `included` was pre-seeded above.
      if (Object.keys(merged.tools).length > 0) included.set(declared.key, merged)
      else included.delete(declared.key)
    } else {
      // No usable inferred base: declaredOnlyEntity already applied the declared tools.
      const declaredOnly = declaredOnlyEntity(declared, toolsByName, routeMeta, warnings)
      const merged = mergeDeclared(
        declaredOnly,
        declared,
        toolsByName,
        routeMeta,
        warnings,
        false,
        config.exclude
      )
      if (Object.keys(merged.tools).length > 0) included.set(declared.key, merged)
      else included.delete(declared.key)
    }
  }

  const entities = [...included.values()]
  for (const entity of entities) {
    const declared = declaredByKey.get(entity.key)
    entity.views = resolveViews(entity, declared)
    entity.transports = resolveTransports(entity, declared, config, warnings)
    const inferredRelations = relationsFor(entity, entities)
    const declaredRelations = (declared?.relations ?? []).map((r) => ({
      field: r.field,
      entity: r.entity,
      targetField: r.targetField ?? included.get(r.entity)?.idField ?? 'id',
      ...(r.labelField !== undefined ? { labelField: r.labelField } : {}),
      source: 'declared' as const
    }))
    const byField = new Map(inferredRelations.map((r) => [r.field, r]))
    for (const [fieldName, f] of Object.entries(declared?.fields ?? {})) {
      if (f.relation) {
        byField.set(fieldName, {
          field: fieldName,
          entity: f.relation.entity,
          targetField: f.relation.targetField ?? included.get(f.relation.entity)?.idField ?? 'id',
          ...(f.relation.labelField !== undefined ? { labelField: f.relation.labelField } : {}),
          source: 'declared'
        })
      }
    }
    for (const rel of declaredRelations) byField.set(rel.field, rel)
    entity.relations = [...byField.values()]
  }

  const finalKeys = new Set(entities.map((e) => e.key))
  const scopedWarnings = inferWarnings.filter(
    (w) =>
      (w.entity !== undefined && finalKeys.has(w.entity)) ||
      (w.entity === undefined &&
        w.tool !== undefined &&
        entities.some((e) => Object.values(e.tools).includes(w.tool)))
  )

  return {
    version: 1,
    app: { name: config.name, ...(config.title !== undefined ? { title: config.title } : {}) },
    entities,
    warnings: [...scopedWarnings, ...warnings],
    ...(config.widgets.length
      ? {
          widgets: config.widgets.map((w) => ({
            name: w.name,
            ...(w.tool !== undefined ? { tool: w.tool } : {})
          }))
        }
      : {})
  }
}
