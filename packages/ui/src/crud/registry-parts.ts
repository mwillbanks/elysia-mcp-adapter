import type { ComponentType, ReactNode } from 'react'
import type { ManifestEntity, ManifestField } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import type { FormMode } from '../data/form.js'
import type { Row } from '../data/table.js'

/**
 * Registry-facing prop contract fixed here for Task 8's shell/registry to
 * implement against. `client` is optional: when omitted, views read the
 * client from McpUiProvider context. `entities` resolves relation targets.
 *
 * View-mode branching (see `presentationFor`): 'dialog' always renders a
 * Dialog inline (never navigates), 'sheet' always renders a Sheet inline,
 * 'page' navigates when `navigate` is provided and otherwise renders inline
 * as a page section. `false` renders no affordance.
 */
export type CrudNavigateAction =
  | { view: 'list'; entity: ManifestEntity }
  | { view: 'detail'; entity: ManifestEntity; id?: unknown }
  | { view: 'create'; entity: ManifestEntity }
  | { view: 'update'; entity: ManifestEntity; id?: unknown }
  | { view: 'delete'; entity: ManifestEntity; id?: unknown }

export type ViewPresentation = 'dialog' | 'sheet' | 'page' | 'navigate' | 'none'

/** Resolve an entity view mode to how the affordance should present. */
export function presentationFor(
  mode: boolean | 'page' | 'dialog' | 'sheet' | undefined,
  navigate: CrudViewProps['navigate']
): ViewPresentation {
  if (!mode) return 'none'
  if (mode === 'dialog') return 'dialog'
  if (mode === 'sheet') return 'sheet'
  if (mode === 'page') return navigate ? 'navigate' : 'page'
  // Bare `true` (unresolved declared views): page-like.
  return navigate ? 'navigate' : 'page'
}

export interface CrudViewProps {
  entity: ManifestEntity
  client?: McpUiClient
  entities?: readonly ManifestEntity[]
  navigate?: (action: CrudNavigateAction) => void
  onSuccess?: () => void
}

export interface EntityListViewProps extends CrudViewProps {}

export interface EntityDetailViewProps extends CrudViewProps {
  record?: Row
  id?: unknown
}

export interface EntityFormViewProps extends CrudViewProps {
  mode: FormMode
  record?: Row
}

export interface EntityDeleteDialogProps extends CrudViewProps {
  record: Row
  open: boolean
  onOpenChange(open: boolean): void
  /** Presentation chrome; defaults to 'dialog'. 'page' renders inline. */
  presentation?: 'dialog' | 'sheet' | 'page'
}

export interface CrudRegistryParts {
  list: ComponentType<EntityListViewProps>
  detail: ComponentType<EntityDetailViewProps>
  form: ComponentType<EntityFormViewProps>
  deleteDialog: ComponentType<EntityDeleteDialogProps>
}

/* --- Named registry parts (Task 8) --------------------------------------- */

export interface NavItem {
  label: string
  path: string
  entityKey?: string
}

export interface ShellProps {
  title?: string
  sidebar?: ReactNode
  header?: ReactNode
  pageActions?: ReactNode
  children?: ReactNode
}

export interface SidebarProps {
  items?: readonly NavItem[]
  currentPath?: string
  onNavigate?(path: string): void
  footer?: ReactNode
  title?: string
}

export interface DataTableProps {
  entity?: ManifestEntity
  rows?: readonly Row[]
  children?: ReactNode
}

export type FieldKind =
  | 'text'
  | 'email'
  | 'password'
  | 'number'
  | 'select'
  | 'switch'
  | 'textarea'
  | 'date'
  | 'datetime'
  | (string & {})

export interface FieldWidgetProps {
  field: ManifestField
  entity?: ManifestEntity
  id?: string
  label?: string
  value?: unknown
  onChange?(value: unknown): void
  disabled?: boolean
  required?: boolean
}

export type FieldWidgetComponent = ComponentType<FieldWidgetProps>

export interface FormLayoutProps {
  title?: string
  children?: ReactNode
}

export interface DetailSectionProps {
  entity?: ManifestEntity
  record?: Row
  title?: string
  children?: ReactNode
}

export interface DialogPartProps {
  open: boolean
  onOpenChange?(open: boolean): void
  title?: string
  children?: ReactNode
}

export interface EmptyStateProps {
  entity?: ManifestEntity
  label?: string
}

export interface LoadingStateProps {
  entity?: ManifestEntity
  label?: string
}

export interface ErrorStateProps {
  entity?: ManifestEntity
  error?: unknown
  label?: string
}

export interface SlotProps {
  entity?: ManifestEntity
  client?: McpUiClient
  navigate?: (action: CrudNavigateAction) => void
}

export type SlotComponent = ComponentType<SlotProps>

/** Derive the field-widget kind for a manifest field (registry lookup key). */
export function fieldKindFor(field: ManifestField): FieldKind {
  if (field.widget) return field.widget
  if (field.enum?.length || field.options?.length) return 'select'
  if (field.type === 'boolean') return 'switch'
  if (field.type === 'number' || field.type === 'integer') return 'number'
  if (field.format === 'email') return 'email'
  if (field.format === 'password') return 'password'
  if (field.format === 'date') return 'date'
  if (field.format === 'date-time') return 'datetime'
  if (field.format === 'textarea') return 'textarea'
  return 'text'
}

/** A fully-resolved named-part registry (defaults filled in). */
export interface ResolvedRegistry {
  Shell: ComponentType<ShellProps>
  Sidebar: ComponentType<SidebarProps>
  DataTable: ComponentType<DataTableProps>
  FieldWidget: Record<string, FieldWidgetComponent>
  FormLayout: ComponentType<FormLayoutProps>
  DetailSection: ComponentType<DetailSectionProps>
  Dialog: ComponentType<DialogPartProps>
  EmptyState: ComponentType<EmptyStateProps>
  LoadingState: ComponentType<LoadingStateProps>
  ErrorState: ComponentType<ErrorStateProps>
  slots: {
    header?: SlotComponent
    sidebarFooter?: SlotComponent
    pageActions?: SlotComponent
  }
  views: CrudRegistryParts
}

/**
 * Registry override surface accepted at app/entity level. Precedence when
 * merging: app > entity > field (field widgets only) > defaults, per part.
 */
export interface RegistryOverrides {
  Shell?: ComponentType<ShellProps>
  Sidebar?: ComponentType<SidebarProps>
  DataTable?: ComponentType<DataTableProps>
  FieldWidget?: Partial<Record<string, FieldWidgetComponent>>
  FormLayout?: ComponentType<FormLayoutProps>
  DetailSection?: ComponentType<DetailSectionProps>
  Dialog?: ComponentType<DialogPartProps>
  EmptyState?: ComponentType<EmptyStateProps>
  LoadingState?: ComponentType<LoadingStateProps>
  ErrorState?: ComponentType<ErrorStateProps>
  slots?: Partial<ResolvedRegistry['slots']>
  /** Whole-view escape hatch: custom CRUD view components. */
  views?: Partial<CrudRegistryParts>
  /** Per-entity overrides by entity key (app level only). */
  entities?: Record<string, RegistryOverrides>
  /** Per-field widget overrides: entity key -> field name -> component. */
  fields?: Record<string, Record<string, FieldWidgetComponent>>
}

/** Public registry type: the app-level override surface. */
export type McpUiRegistry = RegistryOverrides
