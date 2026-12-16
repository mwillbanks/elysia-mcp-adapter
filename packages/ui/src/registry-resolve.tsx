import type { McpAppConfig } from './config.js'
import type {
  DataTableProps,
  DetailSectionProps,
  DialogPartProps,
  FieldWidgetComponent,
  FormLayoutProps,
  RegistryOverrides,
  ResolvedRegistry
} from './crud/registry-parts.js'
import { fieldKindFor } from './crud/registry-parts.js'
import { defaultFieldWidgets } from './crud/field-widgets.js'
import { Dialog } from './components/ui/dialog.js'
import { EntityDeleteDialog } from './crud/entity-delete-dialog.js'
import { EntityDetailView } from './crud/entity-detail.js'
import { EntityFormView } from './crud/entity-form.js'
import { EntityListView } from './crud/entity-list.js'
import { EntityEmpty, EntityError, EntityLoading } from './crud/states.js'
import { DefaultShell, DefaultSidebar } from './shell/defaults.js'
import type { RegistryContextValue } from './registry-context.js'
import type { ManifestEntity, McpUiManifest } from './manifest/types.js'
import type { McpUiClient } from './runtime/client.js'
import { formatCellValue } from './data/table.js'

function DefaultDataTable({ entity, rows, children }: DataTableProps) {
  if (children) return <>{children}</>
  if (!entity || !rows?.length) return null
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          {entity.fields.map((f) => (
            <th key={f.name} className="border-b border-border px-2 py-1 text-left font-medium">
              {f.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {entity.fields.map((f) => (
              <td key={f.name} className="border-b border-border px-2 py-1">
                {formatCellValue(row[f.name])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DefaultFormLayout({ title, children }: FormLayoutProps) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      {title ? <h3 className="font-semibold">{title}</h3> : null}
      {children}
    </section>
  )
}

function DefaultDetailSection({ entity, record, title, children }: DetailSectionProps) {
  return (
    <section aria-label={title ?? entity?.title} className="flex flex-col gap-2">
      {title ? <h3 className="font-semibold">{title}</h3> : null}
      {children ??
        (entity && record ? (
          <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
            {entity.fields.map((f) => (
              <div key={f.name} className="contents">
                <dt className="font-medium text-muted-foreground">{f.label}</dt>
                <dd>{formatCellValue(record[f.name])}</dd>
              </div>
            ))}
          </dl>
        ) : null)}
    </section>
  )
}

function DefaultDialogPart({ open, onOpenChange, title, children }: DialogPartProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title}>
      {children}
    </Dialog>
  )
}

export const defaultRegistry: ResolvedRegistry = {
  Shell: DefaultShell,
  Sidebar: DefaultSidebar,
  DataTable: DefaultDataTable,
  FieldWidget: { ...defaultFieldWidgets },
  FormLayout: DefaultFormLayout,
  DetailSection: DefaultDetailSection,
  Dialog: DefaultDialogPart,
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

const PART_KEYS = [
  'Shell',
  'Sidebar',
  'DataTable',
  'FormLayout',
  'DetailSection',
  'Dialog',
  'EmptyState',
  'LoadingState',
  'ErrorState'
] as const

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
    entities: { ...fromConfig.entities, ...explicit.entities },
    fields: { ...fromConfig.fields, ...explicit.fields }
  }
  const registry = resolveRegistry(app)
  const configEntities = new Map((input.config?.entities ?? []).map((e) => [e.key, e]))

  const entityOverridesFor = (entity: ManifestEntity): RegistryOverrides => {
    const declared = configEntities.get(entity.key)?.components
    const fromRegistry = app.entities?.[entity.key]
    return { ...declared, ...fromRegistry }
  }

  const forEntity = (entity: ManifestEntity): ResolvedRegistry =>
    resolveRegistry(app, entityOverridesFor(entity))

  const fieldWidgetFor: RegistryContextValue['fieldWidgetFor'] = (entity, field) => {
    const perField: FieldWidgetComponent | undefined =
      app.fields?.[entity.key]?.[field.name] ??
      entityOverridesFor(entity).fields?.[entity.key]?.[field.name] ??
      configEntities.get(entity.key)?.fields?.[field.name]?.component
    if (perField) return { component: perField, custom: true, perField: true }
    const kind = fieldKindFor(field)
    // Same precedence as resolveRegistry: app kind beats entity kind.
    // Per-field overrides (above) still beat every kind map.
    const appKind = app.FieldWidget?.[kind]
    if (appKind) return { component: appKind, custom: true, perField: false }
    const entityKind = entityOverridesFor(entity).FieldWidget?.[kind]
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
