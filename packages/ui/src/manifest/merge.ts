import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import type { DeclaredEntity, McpAppConfig } from '../config.js'
import { inferEntities, relationsFor } from './infer.js'
import type { ManifestEntity, ManifestRelation, ManifestWarning, McpUiManifest } from './types.js'
import {
  anyMatch,
  declaredOnlyEntity,
  mergeDeclared,
  resolveTransports,
  resolveViews,
  scopedEntity
} from './merge-declared.js'

export interface BuildManifestInput {
  config: McpAppConfig
  tools: Iterable<McpToolDefinition>
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
}

function excludedByPattern(
  config: McpAppConfig,
  entity: ManifestEntity,
  declared?: DeclaredEntity
): boolean {
  return (
    anyMatch(config.exclude, entity.key) ||
    Object.values(entity.tools).some((n) => n !== undefined && anyMatch(config.exclude, n)) ||
    Object.values(declared?.tools ?? {}).some((n) => n !== undefined && anyMatch(config.exclude, n))
  )
}

/** One scoping predicate for entity-key excludes, same as scopedEntity:
 * an entity-key match excludes the entity outright, declared or not.
 * Unscoped inferred base only when absent by non-inclusion; an exclude()
 * match must not resurrect inferred tools for a declared entity. */
function usableInferredBase(input: {
  declared: DeclaredEntity
  config: McpAppConfig
  included: ReadonlyMap<string, ManifestEntity>
  inferredByKey: ReadonlyMap<string, ManifestEntity>
}): ManifestEntity | undefined {
  const { declared, config, included, inferredByKey } = input
  if (anyMatch(config.exclude, declared.key)) return undefined
  const scoped = included.get(declared.key)
  if (scoped) return scoped
  const unscoped = inferredByKey.get(declared.key)
  return unscoped && !excludedByPattern(config, unscoped, declared) ? unscoped : undefined
}

function setMerged(
  included: Map<string, ManifestEntity>,
  key: string,
  merged: ManifestEntity
): void {
  // No tools left after exclude filtering: no ghost entity (same invariant
  // scopedEntity enforces). Deleting matters: `included` was pre-seeded.
  if (Object.keys(merged.tools).length > 0) included.set(key, merged)
  else included.delete(key)
}

function mergeOneDeclared(input: {
  declared: DeclaredEntity
  config: McpAppConfig
  included: Map<string, ManifestEntity>
  inferredByKey: ReadonlyMap<string, ManifestEntity>
  toolsByName: ReadonlyMap<string, McpToolDefinition>
  routeMeta: ReadonlyMap<string, McpRouteMetadata>
  warnings: ManifestWarning[]
}): void {
  const { declared, config, included, toolsByName, routeMeta, warnings } = input
  if (anyMatch(config.exclude, declared.key)) return
  const base = usableInferredBase({
    declared,
    config,
    included,
    inferredByKey: input.inferredByKey
  })
  if (base) {
    setMerged(
      included,
      declared.key,
      mergeDeclared(base, declared, toolsByName, routeMeta, warnings, true, config.exclude)
    )
    return
  }
  // No usable inferred base: declaredOnlyEntity already applied the declared tools.
  const declaredOnly = declaredOnlyEntity(declared, toolsByName, routeMeta, warnings)
  setMerged(
    included,
    declared.key,
    mergeDeclared(declaredOnly, declared, toolsByName, routeMeta, warnings, false, config.exclude)
  )
}

function declaredRelationOf(
  field: string,
  rel: { entity: string; targetField?: string; labelField?: string },
  included: ReadonlyMap<string, ManifestEntity>
): ManifestRelation {
  return {
    field,
    entity: rel.entity,
    targetField: rel.targetField ?? included.get(rel.entity)?.idField ?? 'id',
    ...(rel.labelField !== undefined ? { labelField: rel.labelField } : {}),
    source: 'declared'
  }
}

function mergeRelations(
  entity: ManifestEntity,
  declared: DeclaredEntity | undefined,
  entities: ManifestEntity[],
  included: ReadonlyMap<string, ManifestEntity>
): ManifestRelation[] {
  const byField = new Map(relationsFor(entity, entities).map((r) => [r.field, r]))
  for (const [fieldName, f] of Object.entries(declared?.fields ?? {})) {
    if (f.relation) byField.set(fieldName, declaredRelationOf(fieldName, f.relation, included))
  }
  for (const rel of declared?.relations ?? []) {
    byField.set(rel.field, declaredRelationOf(rel.field, rel, included))
  }
  return [...byField.values()]
}

function finalizeEntity(input: {
  entity: ManifestEntity
  declared: DeclaredEntity | undefined
  config: McpAppConfig
  entities: ManifestEntity[]
  included: ReadonlyMap<string, ManifestEntity>
  warnings: ManifestWarning[]
}): void {
  const { entity, declared, config, entities, included, warnings } = input
  entity.views = resolveViews(entity, declared)
  entity.transports = resolveTransports(entity, declared, config, warnings)
  entity.relations = mergeRelations(entity, declared, entities, included)
}

function warningSurvives(
  warning: ManifestWarning,
  finalKeys: ReadonlySet<string>,
  finalTools: ReadonlySet<string | undefined>
): boolean {
  if (warning.entity !== undefined) return finalKeys.has(warning.entity)
  return warning.tool !== undefined && finalTools.has(warning.tool)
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
  for (const declared of config.entities) {
    mergeOneDeclared({
      declared,
      config,
      included,
      inferredByKey,
      toolsByName,
      routeMeta,
      warnings
    })
  }

  const entities = [...included.values()]
  for (const entity of entities) {
    finalizeEntity({
      entity,
      declared: declaredByKey.get(entity.key),
      config,
      entities,
      included,
      warnings
    })
  }

  const finalKeys = new Set(entities.map((e) => e.key))
  const finalTools = new Set(entities.flatMap((entity) => Object.values(entity.tools)))
  const scopedWarnings = inferWarnings.filter((w) => warningSurvives(w, finalKeys, finalTools))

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
