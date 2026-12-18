import type { ComponentType } from 'react'
import type { RegistryOverrides } from './crud/registry-parts.js'
import type { McpUiTheme } from './theme/tokens.js'

export type { McpUiTheme } from './theme/tokens.js'

/** Entity verbs a manifest entity can expose. */
export type EntityVerb = 'list' | 'get' | 'create' | 'update' | 'delete'

export type McpTransport = 'mcp' | 'rest'

export type EntityViewMode = 'page' | 'dialog' | 'sheet' | false

export type CanAction = EntityVerb | `view:${string}`

/**
 * Visibility gate. Server-side `can` runs while generating the manifest (may be
 * async) and strips what the principal cannot see; client-side it additionally
 * receives the `record` for per-row gating. Visibility only — tools/routes enforce.
 *
 * Client-side `can` MUST be synchronous: a Promise returned on the client is
 * treated as deny (the server path, which awaits, is a separate evaluation).
 */
export interface CanContext {
  entity: string
  action: CanAction
  scopes: readonly string[]
  user?: unknown
  record?: unknown
}

/**
 * Declared `can`. Server evaluation may be async; client evaluation requires
 * a synchronous return (a Promise on the client is treated as deny).
 */
export type EntityCan = (context: CanContext) => boolean | Promise<boolean>

export interface DeclaredRelation {
  /** Field on this entity holding the foreign key. */
  field: string
  /** Related entity key. */
  entity: string
  /** Id field on the related entity. Defaults to that entity's `idField`. */
  targetField?: string
  /** Field used to label the related record in selects. */
  labelField?: string
}

export interface DeclaredFieldOverride {
  label?: string
  /** Named field widget (e.g. `email`, `select`, `switch`) or registry override point. */
  widget?: string
  component?: ComponentType<any>
  hidden?: boolean
  required?: boolean
  readOnly?: boolean
  order?: number
  /** Omit from the list table. The field still shows on the detail page. */
  list?: boolean
  options?: readonly { value: string | number | boolean | null; label: string }[]
  relation?: DeclaredRelation
}

export interface CustomRowAction {
  id: string
  label: string
  tool: string
}

export interface TableOptions {
  rowMenu?: 'buttons' | 'menu' // default 'menu'
  bulkSelect?: boolean // default true
  columnCustomization?: boolean // default true
  expandable?: boolean // default false
  customActions?: readonly CustomRowAction[]
}

export interface EntityViews {
  list?: boolean
  detail?: boolean | EntityViewMode
  /** `true` resolves to the default mode (`page`, or `dialog` for delete) in the manifest. */
  create?: boolean | EntityViewMode
  update?: boolean | EntityViewMode
  delete?: boolean | EntityViewMode
  [view: string]: boolean | EntityViewMode | undefined
}

/** Per-view path templates, relative to the app (or entity) `basePath`. */
export interface EntityRouteTemplates {
  list?: string
  detail?: string
  create?: string
  edit?: string
  update?: string
}

export interface RoutingDefaults extends EntityRouteTemplates {
  basePath?: string
}

/**
 * A declared entity fragment: the merge input over the manifest inferred from
 * the server registry. Source of truth for declared config — manifest merge
 * (Task 3) imports this type, never redefines it.
 */
export interface DeclaredEntity {
  key: string
  title?: string
  /** Explicit tool names per verb; extra keys address custom views. */
  tools?: Partial<Record<EntityVerb, string>> & Record<string, string | undefined>
  /** Record identity field. Defaults to `id` when inferred. */
  idField?: string
  /** Key under which list payloads carry the collection, e.g. `users` in `{ users: [...] }`. */
  collectionKey?: string
  /** Field overrides by field name; unmentioned fields keep inferred config. */
  fields?: Record<string, DeclaredFieldOverride>
  /** Column order for list views; unlisted fields append in schema order. */
  columns?: readonly string[]
  views?: EntityViews
  routes?: EntityRouteTemplates & { basePath?: string }
  transport?:
    | McpTransport
    | (Partial<Record<EntityVerb, McpTransport>> & Record<string, McpTransport | undefined>)
  relations?: readonly DeclaredRelation[]
  /** List-view capabilities. Omitted keys use the defaults on `TableOptions`. */
  table?: TableOptions
  can?: EntityCan
  /** Per-entity registry overrides (entity layer; app-level registry wins per part). */
  components?: RegistryOverrides
}

export interface AppRouteDefinition {
  path: string
  component: ComponentType<any>
  /** Nav label. Falls back to the path. */
  title?: string
}

export interface WidgetOptions {
  /** Tool whose structuredContent feeds the widget. */
  tool?: string
}

export interface WidgetDefinition extends WidgetOptions {
  name: string
  component: ComponentType<any>
}

/** Plain app config. The builder is a view over this object; there is no other app state. */
export interface McpAppConfig {
  name: string
  title?: string
  theme?: McpUiTheme
  entities: DeclaredEntity[]
  routes: AppRouteDefinition[]
  widgets: WidgetDefinition[]
  include: string[]
  exclude: string[]
  routing?: RoutingDefaults
  /** Default transport for entities that do not override it. */
  transport?: McpTransport
  /** App-level component registry overrides (highest precedence layer). */
  registry?: RegistryOverrides
}

export type McpAppInit = Omit<
  McpAppConfig,
  'entities' | 'routes' | 'widgets' | 'include' | 'exclude'
> & {
  entities?: DeclaredEntity[]
  routes?: AppRouteDefinition[]
  widgets?: WidgetDefinition[]
  include?: string[]
  exclude?: string[]
}
