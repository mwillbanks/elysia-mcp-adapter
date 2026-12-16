import type { ComponentType } from 'react'
import type { ManifestEntity } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import type { FormMode } from '../data/form.js'
import type { Row } from '../data/table.js'

/**
 * Registry-facing prop contract fixed here for Task 8's shell/registry to
 * implement against. `client` is optional: when omitted, views read the
 * client from McpUiProvider context. `entities` resolves relation targets.
 * `navigate` is invoked for page-mode views; without it, page-mode create/
 * update render inline (dialog presentation) instead of routing.
 */
export type CrudNavigateAction =
  | { view: 'list'; entity: ManifestEntity }
  | { view: 'detail'; entity: ManifestEntity; id?: unknown }
  | { view: 'create'; entity: ManifestEntity }
  | { view: 'update'; entity: ManifestEntity; id?: unknown }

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
}

export interface CrudRegistryParts {
  list: ComponentType<EntityListViewProps>
  detail: ComponentType<EntityDetailViewProps>
  form: ComponentType<EntityFormViewProps>
  deleteDialog: ComponentType<EntityDeleteDialogProps>
}
