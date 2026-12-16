export { crud } from '../builder.js'
export type { DeclaredEntity } from '../config.js'
export { EntityListView } from './entity-list.js'
export { EntityDetailView } from './entity-detail.js'
export { EntityFormView } from './entity-form.js'
export { EntityDeleteDialog } from './entity-delete-dialog.js'
export { EntityEmpty, EntityError, EntityLoading } from './states.js'
export { presentationFor } from './registry-parts.js'
export { clientCanAllows } from './client-can.js'
export type {
  CrudNavigateAction,
  CrudRegistryParts,
  CrudViewProps,
  EntityDeleteDialogProps,
  EntityDetailViewProps,
  EntityFormViewProps,
  EntityListViewProps,
  ViewPresentation
} from './registry-parts.js'
