import { createElement, type ComponentType, type ReactNode } from 'react'
import type { McpAppConfig } from '../config.js'
import type { ManifestEntity, McpUiManifest } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import { EntityEmpty } from '../crud/states.js'
import { useMcpQuery } from '../data/hooks.js'
import type { Row } from '../data/table.js'
import type {
  CrudNavigateAction,
  EntityFormViewProps,
  ResolvedRegistry
} from '../crud/registry-parts.js'
import { entityViewKey } from '../crud/registry-parts.js'
import type { RegistryContextValue } from '../registry-context.js'
import { idArgKey } from '../args.js'
import type { EntityRouteView, ResolvedEntityRoutes } from '../routing.js'

/**
 * Nav candidates: entities with a list or detail view. A nav LINK is only
 * emitted when a list route exists (see ShellInner navItems): a detail-only
 * entity has no renderable target without a record id, so it gets no link
 * rather than a literal '/key/:id'. Its fallback landing is an empty state.
 */
export function navEntities(entities: readonly ManifestEntity[]): ManifestEntity[] {
  return entities.filter((e) => Boolean(e.views?.list) || Boolean(e.views?.detail))
}

type FormComponent = ComponentType<EntityFormViewProps>
type LoadingComponent = ComponentType<{ entity?: ManifestEntity; label?: string }>
type ErrorComponent = ComponentType<{ entity?: ManifestEntity; error?: unknown }>

type EditRouteState =
  { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; record?: Row }

function editRouteState(
  id: string | undefined,
  query: ReturnType<typeof useMcpQuery>
): EditRouteState {
  if (id === undefined) return { kind: 'ready' }
  if (query.isPending) return { kind: 'loading' }
  if (query.error) return { kind: 'error', error: query.error }
  const record = query.data as Row | undefined
  if (record == null) return { kind: 'error', error: new Error(`Record ${id} not found`) }
  return { kind: 'ready', record }
}

/**
 * Edit deep-link: fetch the record by id (same `get` query the detail route
 * uses) before rendering the update form. Loading shows LoadingState and a
 * fetch error shows ErrorState — never a blank editable form, which could
 * submit cleared values for fields the user never saw.
 */
function EditRoute({
  entity,
  entities,
  client,
  navigate,
  id,
  Form,
  LoadingState,
  ErrorState
}: {
  entity: ManifestEntity
  entities: ManifestEntity[]
  client: McpUiClient
  navigate: (action: CrudNavigateAction) => void
  id?: string
  Form: FormComponent
  LoadingState: LoadingComponent
  ErrorState: ErrorComponent
}) {
  const query = useMcpQuery(
    entity,
    'get',
    { [idArgKey(entity, 'get')]: id },
    { enabled: id !== undefined }
  )
  const state = editRouteState(id, query)
  if (state.kind === 'loading') return createElement(LoadingState, { entity })
  if (state.kind === 'error') return createElement(ErrorState, { entity, error: state.error })
  return createElement(Form, {
    entity,
    client,
    entities,
    navigate,
    mode: 'update',
    ...(state.record ? { record: state.record } : {})
  })
}

export function CustomRouteView({
  route,
  path,
  client,
  navigate
}: {
  route: McpAppConfig['routes'][number]
  path: string
  client: McpUiClient
  navigate: (action: CrudNavigateAction) => void
}) {
  const Comp = route.component as ComponentType<any>
  return createElement(Comp, {
    key: entityViewKey('', `route:${path}`),
    entity: undefined,
    client,
    navigate,
    path
  })
}

export interface DeleteTarget {
  entity: ManifestEntity
  id: unknown
}

/** Page-mode delete render: the dialog in page presentation for the target
 * record; closing navigates back to the entity's list (or `/`). */
export function DeleteTargetView({
  target,
  entities,
  client,
  forEntity,
  listPathFor,
  onClose
}: {
  target: DeleteTarget | null
  entities: ManifestEntity[]
  client: McpUiClient
  forEntity: RegistryContextValue['forEntity']
  listPathFor(entity: ManifestEntity): string
  onClose(listPath: string): void
}) {
  if (!target) return null
  const DeleteDialog = forEntity(target.entity).views.deleteDialog
  const close = (): void => onClose(listPathFor(target.entity))
  return createElement(DeleteDialog, {
    key: entityViewKey(target.entity.key, 'delete', target.id),
    entity: target.entity,
    client,
    entities,
    record: { [target.entity.idField]: target.id },
    presentation: 'page',
    open: true,
    onOpenChange: (open: boolean) => {
      if (!open) close()
    },
    onSuccess: close
  })
}

export type LandingResolution =
  | { kind: 'node'; node: ReactNode }
  | {
      kind: 'entity'
      entity: ManifestEntity
      match: { view: EntityRouteView; id?: string }
    }

/**
 * Landing resolution when the path matched nothing concrete: children win,
 * then an empty state (no entities, or a detail-only first entity), else
 * the first nav entity's list view.
 */
export function resolveLanding(input: {
  manifest: McpUiManifest
  resolvedByKey: ReadonlyMap<string, ResolvedEntityRoutes>
  matchedEntity: ManifestEntity | undefined
  matched: { view: EntityRouteView; id?: string } | undefined
  children: ReactNode
  forEntity: RegistryContextValue['forEntity']
}): LandingResolution {
  if (input.matchedEntity && input.matched) {
    return { kind: 'entity', entity: input.matchedEntity, match: input.matched }
  }
  if (input.children) return { kind: 'node', node: input.children }
  const first = navEntities(input.manifest.entities)[0]
  if (!first) {
    return {
      kind: 'node',
      node: createElement(EntityEmpty, { entity: input.manifest.entities[0] })
    }
  }
  if (!input.resolvedByKey.get(first.key)?.routes.list) {
    // Detail-only first entity: no phantom list view. Show its empty state
    // as the landing until a concrete record is navigated to.
    const Empty = input.forEntity(first).EmptyState
    return {
      kind: 'node',
      node: createElement(Empty, { entity: first, label: `Select a ${first.title} record` })
    }
  }
  return { kind: 'entity', entity: first, match: { view: 'list' } }
}

export function EntityViewSwitch({
  entity,
  match,
  resolved,
  entities,
  client,
  navigate
}: {
  entity: ManifestEntity
  match: { view: EntityRouteView; id?: string }
  resolved: ResolvedRegistry
  entities: ManifestEntity[]
  client: McpUiClient
  navigate: (action: CrudNavigateAction) => void
}) {
  switch (match.view) {
    case 'detail':
      return createElement(resolved.views.detail, {
        key: entityViewKey(entity.key, 'detail', match.id),
        entity,
        client,
        entities,
        navigate,
        id: match.id
      })
    case 'create':
      return createElement(resolved.views.form, {
        key: entityViewKey(entity.key, 'create'),
        entity,
        client,
        entities,
        navigate,
        mode: 'create'
      })
    case 'edit':
      return createElement(EditRoute, {
        key: entityViewKey(entity.key, 'edit', match.id),
        entity,
        entities,
        client,
        navigate,
        id: match.id,
        Form: resolved.views.form,
        LoadingState: resolved.LoadingState,
        ErrorState: resolved.ErrorState
      })
    default:
      return createElement(resolved.views.list, {
        key: entityViewKey(entity.key, 'list'),
        entity,
        client,
        entities,
        navigate
      })
  }
}
