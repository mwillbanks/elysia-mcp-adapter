import type { McpAppConfig } from './config.js'
import type {
  FieldWidgetComponent,
  RegistryOverrides,
  ResolvedRegistry
} from './crud/registry-parts.js'
import { fieldKindFor } from './crud/registry-parts.js'
import { defaultFieldWidgets } from './crud/field-widgets.js'
import { EntityDeleteDialog } from './crud/entity-delete-dialog.js'
import { EntityDetailView } from './crud/entity-detail.js'
import { EntityFormView } from './crud/entity-form.js'
import { EntityListView } from './crud/entity-list.js'
import { EntityEmpty, EntityError, EntityLoading } from './crud/states.js'
import { DefaultShell, DefaultSidebar } from './shell/defaults.js'
import type { RegistryContextValue } from './registry-context.js'
import type { ManifestEntity, McpUiManifest } from './manifest/types.js'
import type { McpUiClient } from './runtime/client.js'

export const defaultRegistry: ResolvedRegistry = {
  Shell: DefaultShell,
  Sidebar: DefaultSidebar,
  FieldWidget: { ...defaultFieldWidgets },
  EmptyState: EntityEmpty,
  LoadingState: EntityLoading,
  ErrorState: EntityError,
  slots: {},
  views: {
    list: EntityListView,
    detail: EntityDetailView,
    form: EntityFormView,
    deleteDialog: EntityDeleteDialog
  }
}

const PART_KEYS = ['Shell', 'Sidebar', 'EmptyState', 'LoadingState', 'ErrorState'] as const

/**
 * Merge override layers over defaults with precedence app > entity > defaults
 * per part (controller ruling). Field widgets additionally accept a per-field
 * layer, resolved in `fieldWidgetFor`, which is the most specific layer for
 * that one field. FieldWidget kind maps merge across layers.
 */
export function resolveRegistry(
  app: RegistryOverrides = {},
  entityOverrides: RegistryOverrides = {}
): ResolvedRegistry {
  const resolved: ResolvedRegistry = {
    ...defaultRegistry,
    FieldWidget: { ...defaultFieldWidgets },
    slots: { ...entityOverrides.slots, ...app.slots },
    views: { ...defaultRegistry.views, ...entityOverrides.views, ...app.views }
  }
  for (const key of PART_KEYS) {
    if (entityOverrides[key]) resolved[key] = entityOverrides[key] as never
    if (app[key]) resolved[key] = app[key] as never
  }
  Object.assign(resolved.FieldWidget, entityOverrides.FieldWidget, app.FieldWidget)
  return resolved
}

type EntityOverrideEntry = NonNullable<RegistryOverrides['entities']>[string]

function mergeEntityOverridePair(
  a: EntityOverrideEntry | undefined,
  b: EntityOverrideEntry | undefined
): EntityOverrideEntry {
  const left = a ?? {}
  const right = b ?? {}
  return {
    ...left,
    ...right,
    views: { ...left.views, ...right.views },
    slots: { ...left.slots, ...right.slots },
    FieldWidget: { ...left.FieldWidget, ...right.FieldWidget },
    fields: { ...left.fields, ...right.fields }
  }
}

function mergeEntityOverrides(
  a: RegistryOverrides['entities'],
  b: RegistryOverrides['entities']
): RegistryOverrides['entities'] {
  const leftAll = a ?? {}
  const rightAll = b ?? {}
  const out: NonNullable<RegistryOverrides['entities']> = {}
  for (const key of new Set([...Object.keys(leftAll), ...Object.keys(rightAll)])) {
    out[key] = mergeEntityOverridePair(leftAll[key], rightAll[key])
  }
  return out
}

/** Per-entity overrides: declared `components` under registry `entities`. */
function entityOverridesForEntity(
  app: RegistryOverrides,
  configEntities: ReadonlyMap<string, McpAppConfig['entities'][number]>,
  entity: ManifestEntity
): RegistryOverrides {
  const declared = configEntities.get(entity.key)?.components ?? {}
  const fromRegistry = app.entities?.[entity.key] ?? {}
  const declaredFields = declared.fields ?? {}
  const registryFields = fromRegistry.fields ?? {}
  // Per-key merges for nested maps, mirroring the app layer above: a
  // shallow spread would drop sibling overrides (declared views.list
  // when the registry layer sets views.detail, etc.).
  return {
    ...declared,
    ...fromRegistry,
    views: { ...declared.views, ...fromRegistry.views },
    slots: { ...declared.slots, ...fromRegistry.slots },
    FieldWidget: { ...declared.FieldWidget, ...fromRegistry.FieldWidget },
    fields: {
      ...declaredFields,
      ...registryFields,
      [entity.key]: { ...declaredFields[entity.key], ...registryFields[entity.key] }
    }
  }
}

function registryFieldWidget(
  overrides: RegistryOverrides,
  entityKey: string,
  fieldName: string
): FieldWidgetComponent | undefined {
  return overrides.fields?.[entityKey]?.[fieldName]
}

function perFieldWidget(
  app: RegistryOverrides,
  entityOverrides: RegistryOverrides,
  configEntities: ReadonlyMap<string, McpAppConfig['entities'][number]>,
  entityKey: string,
  fieldName: string
): FieldWidgetComponent | undefined {
  return (
    registryFieldWidget(app, entityKey, fieldName) ??
    registryFieldWidget(entityOverrides, entityKey, fieldName) ??
    configEntities.get(entityKey)?.fields?.[fieldName]?.component
  )
}

export interface BuildRegistryContextInput {
  overrides?: RegistryOverrides
  manifest?: McpUiManifest
  client?: McpUiClient
  config?: McpAppConfig
}

/** Build the context value: app layer plus per-entity (`registry.entities`, then declared `components`) and per-field layers. */
export function buildRegistryContextValue(input: BuildRegistryContextInput): RegistryContextValue {
  const fromConfig = input.config?.registry ?? {}
  const explicit = input.overrides ?? {}
  const app: RegistryOverrides = {
    ...fromConfig,
    ...explicit,
    slots: { ...fromConfig.slots, ...explicit.slots },
    views: { ...fromConfig.views, ...explicit.views },
    FieldWidget: { ...fromConfig.FieldWidget, ...explicit.FieldWidget },
    entities: mergeEntityOverrides(fromConfig.entities, explicit.entities),
    fields: { ...fromConfig.fields, ...explicit.fields }
  }
  const registry = resolveRegistry(app)
  const configEntities = new Map((input.config?.entities ?? []).map((e) => [e.key, e]))

  const entityOverridesFor = (entity: ManifestEntity): RegistryOverrides =>
    entityOverridesForEntity(app, configEntities, entity)

  const forEntity = (entity: ManifestEntity): ResolvedRegistry =>
    resolveRegistry(app, entityOverridesFor(entity))

  const fieldWidgetFor: RegistryContextValue['fieldWidgetFor'] = (entity, field) => {
    const entityOverrides = entityOverridesFor(entity)
    const perField = perFieldWidget(app, entityOverrides, configEntities, entity.key, field.name)
    if (perField) return { component: perField, custom: true, perField: true }
    const kind = fieldKindFor(field)
    // Same precedence as resolveRegistry: app kind beats entity kind.
    // Per-field overrides (above) still beat every kind map.
    const appKind = app.FieldWidget?.[kind]
    if (appKind) return { component: appKind, custom: true, perField: false }
    const entityKind = entityOverrides.FieldWidget?.[kind]
    if (entityKind) return { component: entityKind, custom: true, perField: false }
    return {
      component: defaultFieldWidgets[kind] ?? defaultFieldWidgets.text!,
      custom: false,
      perField: false
    }
  }

  return {
    ...(input.manifest ? { manifest: input.manifest } : {}),
    ...(input.client ? { client: input.client } : {}),
    ...(input.config ? { config: input.config } : {}),
    registry,
    overrides: app,
    forEntity,
    fieldWidgetFor
  }
}
