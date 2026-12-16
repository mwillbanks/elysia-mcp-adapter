import type { ComponentType } from 'react'
import type { ManifestEntity } from '../manifest/types.js'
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
