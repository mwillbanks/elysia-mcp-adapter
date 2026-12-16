import { DefaultShell, DefaultSidebar } from './defaults.js'
export { DefaultShell, DefaultSidebar }
import {
  Component,
  createElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode
} from 'react'
import type { McpAppConfig } from '../config.js'
import type { ManifestEntity, McpUiManifest } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import { EntityDetailView } from '../crud/entity-detail.js'
import { EntityFormView } from '../crud/entity-form.js'
import { EntityListView } from '../crud/entity-list.js'
import { EntityEmpty } from '../crud/states.js'
import { McpUiProvider, useMcpQuery } from '../data/hooks.js'
import type { Row } from '../data/table.js'
import { ThemedRoot } from '../registry.js'
import type {
  CrudNavigateAction,
  EntityFormViewProps,
  NavItem,
  RegistryOverrides,
  ShellProps,
  SidebarProps
} from '../crud/registry-parts.js'
import { entityViewKey } from '../crud/registry-parts.js'
import { RegistryContext, useMcpUiRegistry } from '../registry-context.js'
import { buildRegistryContextValue } from '../registry-resolve.js'
import { pathForView, resolveConcretePath, resolveEntityRoutes } from '../routing.js'
import { idArgKey } from '../args.js'

/**
 * Nav candidates: entities with a list or detail view. A nav LINK is only
 * emitted when a list route exists (see ShellInner navItems): a detail-only
 * entity has no renderable target without a record id, so it gets no link
 * rather than a literal '/key/:id'. Its fallback landing is an empty state.
 */
export function navEntities(entities: readonly ManifestEntity[]): ManifestEntity[] {
  return entities.filter((e) => Boolean(e.views?.list) || Boolean(e.views?.detail))
}

export interface AppShellProps {
  manifest: McpUiManifest
  config?: McpAppConfig
  client: McpUiClient
  registry?: RegistryOverrides
  title?: string
  initialPath?: string
  /** Controlled path; omit for internal (memory/path-history) state. */
  path?: string
  onNavigate?(path: string, action?: CrudNavigateAction): void
  children?: ReactNode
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
  Form: ComponentType<EntityFormViewProps>
  LoadingState: ComponentType<{ entity?: ManifestEntity; label?: string }>
  ErrorState: ComponentType<{ entity?: ManifestEntity; error?: unknown }>
}) {
  const query = useMcpQuery(
    entity,
    'get',
    { [idArgKey(entity, 'get')]: id },
    { enabled: id !== undefined }
  )
  if (id !== undefined && query.isPending) return createElement(LoadingState, { entity })
  if (id !== undefined && query.error)
    return createElement(ErrorState, { entity, error: query.error })
  const record = id !== undefined ? (query.data as Row | undefined) : undefined
  if (id !== undefined && !query.isPending && !query.error && record == null)
    return createElement(ErrorState, {
      entity,
      error: new Error(`Record ${id} not found`)
    })
  return createElement(Form, {
    entity,
    client,
    entities,
    navigate,
    mode: 'update',
    ...(record ? { record } : {})
  })
}

/** Catches render errors from custom views/widgets so one bad view cannot blank the whole shell. */
class ViewErrorBoundary extends Component<
  { fallback: (error: Error) => ReactNode; children: ReactNode; key?: string },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }
  componentDidUpdate(prevProps: ViewErrorBoundary['props']): void {
    // A new children element (parent re-rendered with a fixed view) retries.
    if (prevProps.children !== this.props.children && this.state.error) {
      this.setState({ error: null })
    }
  }
  render(): ReactNode {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children
  }
}

/** Stateful shell content; must run inside RegistryProvider (AppShell sets it up). */
function ShellInner({
  manifest,
  config,
  client,
  title,
  initialPath,
  path: controlledPath,
  onNavigate,
  children
}: AppShellProps) {
  const ctx = useMcpUiRegistry()
  const [internalPath, setInternalPath] = useState(initialPath ?? '')
  const currentPath = controlledPath ?? internalPath

  const resolvedByKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveEntityRoutes>>()
    for (const entity of manifest.entities) {
      map.set(
        entity.key,
        resolveEntityRoutes(config ?? { entities: [] }, entity, { mode: client.mode })
      )
    }
    return map
  }, [manifest.entities, config, client.mode])

  // Standalone deep links arrive with a mount base prefix (e.g. /admin) the
  // shell routes don't know: routing.ts strips it and resolves the match.
  const resolution = useMemo(
    () => resolveConcretePath(manifest, config?.routes ?? [], resolvedByKey, currentPath),
    [currentPath, manifest, config?.routes, resolvedByKey]
  )
  const effectivePath = resolution.path

  // URL prefix stripped to reach effectivePath from the initial URL (standalone base).
  const urlBaseRef = useRef<string | undefined>(undefined)
  if (urlBaseRef.current === undefined && resolution.base) {
    urlBaseRef.current = resolution.base
  }
  const urlBase = urlBaseRef.current ?? ''

  const [deleteTarget, setDeleteTarget] = useState<{ entity: ManifestEntity; id: unknown } | null>(
    null
  )

  const navigateTo = (path: string, action?: CrudNavigateAction) => {
    // Any real navigation leaves a page-mode delete behind (controlled too:
    // the parent applies the new path via onNavigate).
    setDeleteTarget(null)
    if (controlledPath === undefined) {
      setInternalPath(path)
    }
    if (
      controlledPath === undefined &&
      client.mode !== 'bridge' &&
      typeof window !== 'undefined' &&
      window.history?.pushState
    ) {
      window.history.pushState({}, '', `${urlBase}${path}`)
    }
    onNavigate?.(path, action)
  }

  const prevControlledPathRef = useRef(controlledPath)
  useEffect(() => {
    if (prevControlledPathRef.current !== controlledPath) {
      prevControlledPathRef.current = controlledPath
      setDeleteTarget(null)
    }
  }, [controlledPath])

  useEffect(() => {
    if (controlledPath !== undefined || client.mode === 'bridge' || typeof window === 'undefined') {
      return
    }
    const onPop = () => {
      setInternalPath(window.location.pathname)
      setDeleteTarget(null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [controlledPath, client.mode])

  const navigate = (action: CrudNavigateAction) => {
    // Page-mode delete has no route: the shell renders the delete dialog in
    // page presentation for the target record instead of navigating.
    if (action.view === 'delete') {
      setDeleteTarget({ entity: action.entity, id: 'id' in action ? action.id : undefined })
      return
    }
    const resolved = resolvedByKey.get(action.entity.key)
    if (!resolved) return
    const view =
      action.view === 'list'
        ? 'list'
        : action.view === 'detail'
          ? 'detail'
          : action.view === 'create'
            ? 'create'
            : 'edit'
    const path = pathForView(resolved, view, 'id' in action ? action.id : undefined)
    if (path) navigateTo(path, action)
  }

  /** Entity the current path resolves to, for slot props (per-entity pageActions etc.). */
  const currentEntity =
    resolution.entity ??
    // No concrete match: the landing entity is the first nav candidate with a list route.
    navEntities(manifest.entities).find((e) => resolvedByKey.get(e.key)?.routes.list)

  const slotProps = useMemo(
    () => ({ client, navigate }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, currentEntity]
  )

  const renderSlot = (
    slot: 'header' | 'sidebarFooter' | 'pageActions',
    entity?: ManifestEntity
  ) => {
    const Comp = ctx.registry.slots[slot]
    if (!Comp) return undefined
    return createElement(Comp, {
      key: entityViewKey((entity ?? currentEntity)?.key ?? '', slot),
      ...slotProps,
      entity: entity ?? currentEntity
    })
  }

  const navItems: NavItem[] = useMemo(() => {
    // Only entities with a concrete list route get a nav link. Detail-only
    // entities are omitted (their detail path needs a record id).
    const items: NavItem[] = navEntities(manifest.entities).flatMap((entity) => {
      const path = resolvedByKey.get(entity.key)?.routes.list?.path
      return path ? [{ label: entity.title, path, entityKey: entity.key }] : []
    })
    for (const route of config?.routes ?? []) {
      items.push({ label: route.path, path: route.path })
    }
    return items
  }, [manifest.entities, config?.routes, resolvedByKey])

  /** Resolve what to render for the current path. Custom routes win, then entity routes. */
  const renderContent = (): ReactNode => {
    // Component-less routes (serialized built-entry config) keep their nav
    // links, but rendering falls through to entities.
    const customRoute = resolution.customRoute
    if (customRoute) {
      const Comp = customRoute.component as ComponentType<any>
      return createElement(Comp, {
        key: entityViewKey('', `route:${effectivePath}`),
        entity: undefined,
        client,
        navigate,
        path: effectivePath
      })
    }

    if (deleteTarget) {
      const DeleteDialog = ctx.forEntity(deleteTarget.entity).views.deleteDialog
      const listPath = resolvedByKey.get(deleteTarget.entity.key)?.routes.list?.path ?? '/'
      const closeDelete = () => {
        setDeleteTarget(null)
        navigateTo(listPath)
      }
      return createElement(DeleteDialog, {
        key: entityViewKey(deleteTarget.entity.key, 'delete', deleteTarget.id),
        entity: deleteTarget.entity,
        client,
        entities: manifest.entities,
        record: { [deleteTarget.entity.idField]: deleteTarget.id },
        presentation: 'page',
        open: true,
        onOpenChange: (open: boolean) => {
          if (!open) closeDelete()
        },
        onSuccess: closeDelete
      })
    }

    let matchedEntity = resolution.entity
    let matched = resolution.match

    if (!matchedEntity || !matched) {
      if (children) return children
      const first = navEntities(manifest.entities)[0]
      if (!first) return createElement(EntityEmpty, { entity: manifest.entities[0] })
      if (!resolvedByKey.get(first.key)?.routes.list) {
        // Detail-only first entity: no phantom list view. Show its empty
        // state as the landing until a concrete record is navigated to.
        const Empty = ctx.forEntity(first).EmptyState
        return createElement(Empty, { entity: first, label: `Select a ${first.title} record` })
      }
      matchedEntity = first
      matched = { view: 'list' }
    }

    const resolved = ctx.forEntity(matchedEntity)
    const entities = manifest.entities
    switch (matched.view) {
      case 'detail': {
        const Detail = resolved.views.detail
        return createElement(Detail, {
          key: entityViewKey(matchedEntity.key, 'detail', matched.id),
          entity: matchedEntity,
          client,
          entities,
          navigate,
          id: matched.id
        })
      }
      case 'create': {
        const Form = resolved.views.form
        return createElement(Form, {
          key: entityViewKey(matchedEntity.key, 'create'),
          entity: matchedEntity,
          client,
          entities,
          navigate,
          mode: 'create'
        })
      }
      case 'edit': {
        const Form = resolved.views.form
        return createElement(EditRoute, {
          key: entityViewKey(matchedEntity.key, 'edit', matched.id),
          entity: matchedEntity,
          entities,
          client,
          navigate,
          id: matched.id,
          Form,
          LoadingState: resolved.LoadingState,
          ErrorState: resolved.ErrorState
        })
      }
      default: {
        const List = resolved.views.list
        return createElement(List, {
          key: entityViewKey(matchedEntity.key, 'list'),
          entity: matchedEntity,
          client,
          entities,
          navigate
        })
      }
    }
  }

  const Shell = ctx.registry.Shell
  const Sidebar = ctx.registry.Sidebar
  const appTitle = title ?? manifest.app.title ?? manifest.app.name
  const sidebar = createElement(Sidebar, {
    items: navItems,
    currentPath: effectivePath,
    title: appTitle,
    onNavigate: (p: string) => navigateTo(p),
    footer: renderSlot('sidebarFooter')
  })

  return createElement(
    Shell,
    {
      title: appTitle,
      sidebar,
      header: renderSlot('header'),
      pageActions: renderSlot('pageActions')
    },
    <ViewErrorBoundary
      key={`boundary:${effectivePath}`}
      fallback={(error: Error): ReactNode => {
        const ErrorComp = (currentEntity ? ctx.forEntity(currentEntity) : ctx.registry).ErrorState
        return <ErrorComp entity={currentEntity} error={error} />
      }}
    >
      {renderContent()}
    </ViewErrorBoundary>
  )
}

/**
 * Application shell: sidebar nav from post-`can` manifest entities + config
 * custom routes, themed/registry providers, whole-view custom components via
 * registry `views`. Routing is the minimal internal matcher over
 * `resolveEntityRoutes` (see routing.ts for why no router instance leaks).
 */
export function AppShell(props: AppShellProps) {
  const value = useMemo(
    () =>
      buildRegistryContextValue({
        overrides: props.registry,
        manifest: props.manifest,
        client: props.client,
        config: props.config
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.registry, props.manifest, props.client, props.config]
  )
  return (
    <ThemedRoot theme={props.config?.theme} client={props.client}>
      <RegistryContext.Provider value={value}>
        <McpUiProvider client={props.client}>
          <ShellInner {...props} />
        </McpUiProvider>
      </RegistryContext.Provider>
    </ThemedRoot>
  )
}
