import { DefaultShell, DefaultSidebar } from './defaults.js'
export { DefaultShell, DefaultSidebar }
import {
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
import { ViewErrorBoundary } from '../error-boundary.js'
import { McpUiProvider } from '../data/hooks.js'
import type { Row } from '../data/table.js'
import { ThemedRoot } from '../registry.js'
import type {
  CrudNavigateAction,
  NavItem,
  RegistryOverrides,
  ShellProps,
  SidebarProps
} from '../crud/registry-parts.js'
import {
  CustomRouteView,
  DeleteTargetView,
  EntityViewSwitch,
  navEntities,
  resolveLanding,
  type DeleteTarget
} from './shell-views.js'
export { navEntities } from './shell-views.js'
import { entityViewKey } from '../crud/registry-parts.js'
import { RegistryContext, useMcpUiRegistry } from '../registry-context.js'
import { buildRegistryContextValue } from '../registry-resolve.js'
import { pathForView, resolveConcretePath, resolveEntityRoutes } from '../routing.js'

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

type RouteViewName = 'list' | 'detail' | 'create' | 'edit'

function viewForAction(action: CrudNavigateAction): RouteViewName {
  if (action.view === 'list') return 'list'
  if (action.view === 'detail') return 'detail'
  if (action.view === 'create') return 'create'
  return 'edit'
}

function pushHistoryPath(urlBase: string, path: string): void {
  if (typeof window === 'undefined') return
  window.history?.pushState?.({}, '', `${urlBase}${path}`)
}

function shouldListenForPopstate(
  controlledPath: string | undefined,
  mode: McpUiClient['mode']
): boolean {
  return controlledPath === undefined && mode !== 'bridge' && typeof window !== 'undefined'
}

function useShellResolution(
  manifest: McpUiManifest,
  config: McpAppConfig | undefined,
  client: McpUiClient,
  currentPath: string
) {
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

  // URL prefix stripped to reach effectivePath from the initial URL (standalone base).
  const urlBaseRef = useRef<string | undefined>(undefined)
  if (urlBaseRef.current === undefined && resolution.base) {
    urlBaseRef.current = resolution.base
  }
  return {
    resolvedByKey,
    resolution,
    effectivePath: resolution.path,
    urlBase: urlBaseRef.current ?? ''
  }
}

function useShellNavigation(input: {
  initialPath: string | undefined
  controlledPath: string | undefined
  client: McpUiClient
  getUrlBase(): string
  onNavigate: AppShellProps['onNavigate']
}) {
  const { controlledPath, client, getUrlBase, onNavigate } = input
  const [internalPath, setInternalPath] = useState(input.initialPath ?? '')
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)

  const navigateTo = (path: string, action?: CrudNavigateAction) => {
    // Any real navigation leaves a page-mode delete behind (controlled too:
    // the parent applies the new path via onNavigate).
    setDeleteTarget(null)
    if (controlledPath === undefined) {
      setInternalPath(path)
      pushHistoryPath(getUrlBase(), path)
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
    if (!shouldListenForPopstate(controlledPath, client.mode)) return
    const onPop = () => {
      setInternalPath(window.location.pathname)
      setDeleteTarget(null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [controlledPath, client.mode])

  return { internalPath, deleteTarget, setDeleteTarget, navigateTo }
}

function useNavItems(
  manifest: McpUiManifest,
  config: McpAppConfig | undefined,
  resolvedByKey: ReadonlyMap<string, ReturnType<typeof resolveEntityRoutes>>
): NavItem[] {
  return useMemo(() => {
    // Only entities with a concrete list route get a nav link. Detail-only
    // entities are omitted (their detail path needs a record id).
    const items: NavItem[] = (config?.routes ?? []).map((route) => ({
      label: route.title ?? route.path,
      path: route.path
    }))
    for (const entity of navEntities(manifest.entities)) {
      const path = resolvedByKey.get(entity.key)?.routes.list?.path
      if (path) items.push({ label: entity.title, path, entityKey: entity.key })
    }
    return items
  }, [manifest.entities, config?.routes, resolvedByKey])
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
  const urlBaseRef = useRef('')
  const navigation = useShellNavigation({
    initialPath,
    controlledPath,
    client,
    getUrlBase: () => urlBaseRef.current,
    onNavigate
  })
  const currentPath = controlledPath ?? navigation.internalPath
  const { resolvedByKey, resolution, effectivePath, urlBase } = useShellResolution(
    manifest,
    config,
    client,
    currentPath
  )
  urlBaseRef.current = urlBase
  const { deleteTarget, setDeleteTarget, navigateTo } = navigation

  const navigate = (action: CrudNavigateAction) => {
    // Page-mode delete has no route: the shell renders the delete dialog in
    // page presentation for the target record instead of navigating.
    if (action.view === 'delete') {
      setDeleteTarget({ entity: action.entity, id: 'id' in action ? action.id : undefined })
      return
    }
    const resolved = resolvedByKey.get(action.entity.key)
    if (!resolved) return
    const path = pathForView(
      resolved,
      viewForAction(action),
      'id' in action ? action.id : undefined
    )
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

  const navItems = useNavItems(manifest, config, resolvedByKey)

  /** Resolve what to render for the current path. Custom routes win, then entity routes. */
  const renderContent = (): ReactNode => {
    // Component-less routes (serialized built-entry config) keep their nav
    // links, but rendering falls through to entities.
    if (resolution.customRoute) {
      return (
        <CustomRouteView
          route={resolution.customRoute}
          path={effectivePath}
          client={client}
          navigate={navigate}
        />
      )
    }
    if (deleteTarget) {
      return (
        <DeleteTargetView
          target={deleteTarget}
          entities={manifest.entities}
          client={client}
          forEntity={ctx.forEntity}
          listPathFor={(entity) => resolvedByKey.get(entity.key)?.routes.list?.path ?? '/'}
          onClose={(listPath) => {
            setDeleteTarget(null)
            navigateTo(listPath)
          }}
        />
      )
    }
    const landing = resolveLanding({
      manifest,
      resolvedByKey,
      matchedEntity: resolution.entity,
      matched: resolution.match,
      children,
      forEntity: ctx.forEntity
    })
    if (landing.kind === 'node') return landing.node
    return (
      <EntityViewSwitch
        entity={landing.entity}
        match={landing.match}
        resolved={ctx.forEntity(landing.entity)}
        entities={manifest.entities}
        client={client}
        navigate={navigate}
      />
    )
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
