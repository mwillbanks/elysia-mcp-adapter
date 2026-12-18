import type { McpRouteMetadata } from '@mwillbanks/elysia-mcp-adapter'
import type { EntityVerb, EntityViewMode, McpTransport, TableOptions } from '../config.js'

export type { McpRouteMetadata }
export type Verb = EntityVerb
export type { EntityViewMode, McpTransport }

export interface ManifestWarning {
  code: string
  message: string
  entity?: string
  tool?: string
}

export type ManifestFieldType =
  'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'unknown'

export interface ManifestField {
  name: string
  type: ManifestFieldType
  label: string
  required: boolean
  readOnly?: boolean
  format?: string
  /** Named widget derived from the schema (`select`/`switch`/`email`/…) or a declared override. */
  widget?: string
  enum?: readonly (string | number | boolean | null)[]
  options?: readonly { value: string | number | boolean | null; label: string }[]
  order?: number
  /** When false, the field stays on the detail page and is omitted from the list. */
  list?: boolean
  /** Raw JSON Schema fragment the field was inferred from. */
  schema?: Record<string, unknown>
}

export interface ManifestRelation {
  field: string
  entity: string
  targetField: string
  labelField?: string
  source: 'field' | 'ref' | 'declared'
}

/** View availability after intersecting declared views with available verbs. */
export interface ResolvedViews {
  list: boolean
  detail: boolean | EntityViewMode
  create: EntityViewMode
  update: EntityViewMode
  delete: EntityViewMode
  [view: string]: boolean | EntityViewMode
}

export type ManifestToolMap = Partial<Record<EntityVerb, string>> &
  Record<string, string | undefined>
export type ManifestTransportMap = Partial<Record<EntityVerb, McpTransport>> &
  Record<string, McpTransport | undefined>
export type ManifestRouteOpMap = Partial<Record<EntityVerb, McpRouteMetadata>> &
  Record<string, McpRouteMetadata | undefined>

export interface ManifestEntity {
  key: string
  title: string
  idField: string
  collectionKey?: string
  tools: ManifestToolMap
  routeOps: ManifestRouteOpMap
  fields: ManifestField[]
  relations: ManifestRelation[]
  views: ResolvedViews
  transports: ManifestTransportMap
  /** Present when the declared entity set list-view capabilities. */
  table?: TableOptions
}

/** Client-visible widget surface entry (no component/bundle — those stay build-side). */
export interface ManifestWidget {
  name: string
  /** Tool whose structuredContent feeds the widget. */
  tool?: string
}

export interface McpUiManifest {
  version: 1
  app: { name: string; title?: string }
  entities: ManifestEntity[]
  warnings: ManifestWarning[]
  widgets?: ManifestWidget[]
}

export interface ExtractedList {
  items: unknown[]
  page?: number
  total?: number
  /** Opaque pagination cursor, passed through untouched. */
  nextCursor?: unknown
}
