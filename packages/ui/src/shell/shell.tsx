import { DefaultShell, DefaultSidebar } from './defaults.js'
export { DefaultShell, DefaultSidebar }
import { createElement, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import type { McpAppConfig } from '../config.js'
import type { ManifestEntity, McpUiManifest } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import { EntityDetailView } from '../crud/entity-detail.js'
import { EntityFormView } from '../crud/entity-form.js'
import { EntityListView } from '../crud/entity-list.js'
import { EntityEmpty } from '../crud/states.js'
import type {
  CrudNavigateAction,
  NavItem,
  RegistryOverrides,
  ShellProps,
  SidebarProps
} from '../crud/registry-parts.js'
import { RegistryContext, useMcpUiRegistry } from '../registry-context.js'
import { buildRegistryContextValue } from '../registry-resolve.js'
import { matchEntityRoute, pathForView, resolveEntityRoutes } from '../routing.js'

/**
 * Nav rule: an entity appears in shell nav only when it has a list view or a
 * detail view (a nav entry must land somewhere renderable). Entities with
 * neither are omitted even if present in the (post-`can`) manifest.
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

  const navigateTo = (path: string, action?: CrudNavigateAction) => {
    if (controlledPath === undefined) setInternalPath(path)
    onNavigate?.(path, action)
  }

  const navigate = (action: CrudNavigateAction) => {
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

  const slotProps = useMemo(
    () => ({ client, navigate }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client]
  )

  const renderSlot = (
    slot: 'header' | 'sidebarFooter' | 'pageActions',
    entity?: ManifestEntity
  ) => {
    const Comp = ctx.registry.slots[slot]
    if (!Comp) return undefined
    return createElement(Comp, { ...slotProps, entity })
  }

  const navItems: NavItem[] = useMemo(() => {
    const items: NavItem[] = navEntities(manifest.entities).map((entity) => {
      const resolved = resolvedByKey.get(entity.key)
      const path = resolved?.routes.list?.path ?? resolved?.routes.detail?.path ?? `/${entity.key}`
      return { label: entity.title, path, entityKey: entity.key }
    })
    for (const route of config?.routes ?? []) {
      items.push({ label: route.path, path: route.path })
    }
    return items
  }, [manifest.entities, config?.routes, resolvedByKey])

  /** Resolve what to render for the current path. Custom routes win, then entity routes. */
  const renderContent = (): ReactNode => {
    const customRoute = (config?.routes ?? []).find((r) => r.path === currentPath)
    if (customRoute) {
      const Comp = customRoute.component as ComponentType<any>
      return createElement(Comp, { entity: undefined, client, navigate, path: currentPath })
    }

    let matchedEntity: ManifestEntity | undefined
    let matched: ReturnType<typeof matchEntityRoute>
    for (const entity of manifest.entities) {
      const resolved = resolvedByKey.get(entity.key)
      if (!resolved) continue
      matched = matchEntityRoute(resolved, currentPath)
      if (matched) {
        matchedEntity = entity
        break
      }
    }

    if (!matchedEntity || !matched) {
      if (children) return children
      const first = navEntities(manifest.entities)[0]
      if (!first) return createElement(EntityEmpty, {})
      matchedEntity = first
      matched = { view: 'list' }
    }

    const resolved = ctx.forEntity(matchedEntity)
    const entities = manifest.entities
    switch (matched.view) {
      case 'detail': {
        const Detail = resolved.views.detail
        return createElement(Detail, {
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
          entity: matchedEntity,
          client,
          entities,
          navigate,
          mode: 'create'
        })
      }
      case 'edit': {
        const Form = resolved.views.form
        return createElement(Form, {
          entity: matchedEntity,
          client,
          entities,
          navigate,
          mode: 'update',
          ...(matched.id !== undefined ? { record: { [matchedEntity.idField]: matched.id } } : {})
        })
      }
      default: {
        const List = resolved.views.list
        return createElement(List, { entity: matchedEntity, client, entities, navigate })
      }
    }
  }

  const Shell = ctx.registry.Shell
  const Sidebar = ctx.registry.Sidebar
  const appTitle = title ?? manifest.app.title ?? manifest.app.name
  const sidebar = createElement(Sidebar, {
    items: navItems,
    currentPath,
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
    renderContent()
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
    <RegistryContext.Provider value={value}>
      <ShellInner {...props} />
    </RegistryContext.Provider>
  )
}
