import type { McpAppConfig, RoutingDefaults, EntityViews, EntityViewMode } from './config.js'
import type { ManifestEntity, ResolvedViews } from './manifest/types.js'
import type { ClientMode } from './runtime/client.js'
import { fillPathTemplate, pathParamNames } from './args.js'
import { isScalarId } from './shared.js'

/**
 * Public routing contract (spec: Route construction defaults). The internal
 * shell router is intentionally minimal — path matching over these resolved
 * paths — because the public contract is this config, not a router instance,
 * and memory-history behavior inside a host iframe must stay trivial.
 *
 * Effective base = app `routing.basePath` + entity segment override
 * (`entity.routes.basePath` / declared `routes.basePath`) + per-view template.
 * The default entity segment is `/<entity.key>`; templates default to
 * list `''`, detail `/:id`, create `/new`, edit `/:id/edit`.
 * `dialog`/`sheet` views produce NO route (rendered inline by CRUD views);
 * only `page`/`true` views get routes. History: bridge client -> `memory`,
 * standalone (http/rest) -> `path`.
 */
export type RoutingHistoryMode = 'memory' | 'hash' | 'path'

export type EntityRouteView = 'list' | 'detail' | 'create' | 'edit'

export interface ResolvedEntityRoute {
  view: EntityRouteView
  path: string
  template: string
}

export interface ResolvedEntityRoutes {
  entityKey: string
  basePath: string
  history: RoutingHistoryMode
  views: ResolvedViews
  routes: Partial<Record<EntityRouteView, ResolvedEntityRoute>>
}

export interface ResolveEntityRoutesOptions {
  mode?: ClientMode
  history?: RoutingHistoryMode
}

/** Minimal entity shape routing needs (manifest entity or declared fragment). */
export interface RoutableEntity {
  key: string
  views?: EntityViews | ResolvedViews
  routes?: RoutingDefaults
}

const DEFAULT_TEMPLATES: Record<EntityRouteView, string> = {
  list: '',
  detail: '/:id',
  create: '/new',
  edit: '/:id/edit'
}

function joinPath(...parts: readonly (string | undefined)[]): string {
  const joined = parts
    .filter((p): p is string => Boolean(p))
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/')
  return joined ? `/${joined}` : ''
}

/**
 * Intersect a declared view allowlist with manifest views (which are already
 * post-`can` server-side). `false` on either side removes the view; a declared
 * mode (`page|dialog|sheet`) wins over a manifest `true`.
 */
export function resolveEntityViews(
  entity: RoutableEntity,
  declaredViews?: EntityViews
): ResolvedViews {
  const manifest = (entity.views ?? {}) as Partial<ResolvedViews>
  const declared = declaredViews ?? {}
  const pick = (view: string): boolean | EntityViewMode => {
    const m = manifest[view]
    const d = declared[view]
    if (m === false || d === false) return false
    if (d !== undefined) return d
    return m ?? false
  }
  const views: ResolvedViews = {
    list: Boolean(pick('list')),
    detail: pick('detail'),
    create: pick('create') as EntityViewMode,
    update: pick('update') as EntityViewMode,
    // `edit` is an alias view of `update` in templates; keep them in sync.
    delete: pick('delete') as EntityViewMode
  }
  // `edit` is an alias of `update`: it can never resurrect a denied/absent update.
  const editDeclared = declared['edit'] ?? manifest['edit']
  views['edit'] =
    editDeclared === false || !views.update
      ? false
      : typeof editDeclared === 'string'
        ? (editDeclared as EntityViewMode)
        : views.update
  return views
}

function isPageMode(mode: boolean | EntityViewMode | undefined): boolean {
  return mode === true || mode === 'page'
}

function firstDefined(values: readonly (string | undefined)[]): string | undefined {
  return values.find((v) => v !== undefined)
}

/**
 * Template precedence per view: entity routes (with `edit` falling back to
 * `update` at both entity and app level) > app routing > defaults.
 */
function templateForView(
  view: EntityRouteView,
  routable: RoutableEntity,
  declaredRoutes: RoutingDefaults | undefined,
  appRouting: RoutingDefaults | undefined
): string {
  const entityRoutes = routable.routes ?? {}
  const declared = declaredRoutes ?? {}
  const app = appRouting ?? {}
  const fromEntity =
    view === 'edit'
      ? firstDefined([entityRoutes.edit, entityRoutes.update, declared.edit, declared.update])
      : firstDefined([entityRoutes[view], declared[view]])
  const fromApp = view === 'edit' ? firstDefined([app.edit, app.update]) : app[view]
  return fromEntity ?? fromApp ?? DEFAULT_TEMPLATES[view]
}

export function resolveEntityRoutes(
  config: Pick<McpAppConfig, 'routing' | 'entities'>,
  entity: ManifestEntity | RoutableEntity,
  options: ResolveEntityRoutesOptions = {}
): ResolvedEntityRoutes {
  const declared = config.entities?.find((e) => e.key === entity.key)
  const views = resolveEntityViews(entity, declared?.views)

  const appBase = config.routing?.basePath
  const routable = entity as RoutableEntity
  const entitySegment = routable.routes?.basePath ?? declared?.routes?.basePath ?? `/${entity.key}`
  const basePath = joinPath(appBase, entitySegment) || `/${entity.key}`

  const templateFor = (view: EntityRouteView): string =>
    templateForView(view, routable, declared?.routes, config.routing)

  const routes: ResolvedEntityRoutes['routes'] = {}
  const add = (view: EntityRouteView, mode: boolean | EntityViewMode | undefined) => {
    if (!isPageMode(mode)) return
    const template = templateFor(view)
    routes[view] = { view, template, path: joinPath(basePath, template) || '/' }
  }
  add('list', views.list)
  add('detail', views.detail)
  add('create', views.create)
  add('edit', views['edit'] ?? views.update)

  const history: RoutingHistoryMode =
    options.history ?? (options.mode === 'bridge' ? 'memory' : 'path')

  return { entityKey: entity.key, basePath, history, views, routes }
}

function templateToRegExp(template: string): { regex: RegExp; params: string[] } {
  const params: string[] = []
  const pattern = template
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        params.push(seg.slice(1))
        return '([^/]+)'
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('/')
  return { regex: new RegExp(`^${pattern}$`), params }
}

/** Match a concrete path against resolved entity routes. Static segments win over params. */
export function matchEntityRoute(
  resolved: ResolvedEntityRoutes,
  path: string
): { view: EntityRouteView; id?: string } | undefined {
  const entries = Object.values(resolved.routes).filter((r): r is ResolvedEntityRoute => Boolean(r))
  const sorted = [...entries].sort(
    (a, b) => Number(a.path.includes(':')) - Number(b.path.includes(':'))
  )
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path
  for (const route of sorted) {
    const hit = matchRoute(route, normalized)
    if (hit) return hit
  }
  return undefined
}

function decodeId(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function matchRoute(
  route: ResolvedEntityRoute,
  normalized: string
): { view: EntityRouteView; id?: string } | undefined {
  const { regex, params } = templateToRegExp(route.path)
  const match = regex.exec(normalized)
  if (!match) return undefined
  const namedIndex = params.indexOf('id')
  const idIndex = namedIndex >= 0 ? namedIndex : params.length ? 0 : -1
  if (idIndex < 0) return { view: route.view }
  return { view: route.view, id: decodeId(match[idIndex + 1]!) }
}

/** Strip trailing slashes (root stays `/`). */
export function normalizePath(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

export interface ConcretePathResolution {
  /** Base-stripped path the shell renders for. */
  path: string
  /** Mount-base prefix stripped from the input path (`''` when none). */
  base: string
  entity?: ManifestEntity
  match?: ReturnType<typeof matchEntityRoute>
  customRoute?: McpAppConfig['routes'][number]
}

/**
 * Resolve a concrete URL against entity + custom routes, stripping an
 * unknown mount-base prefix (`/admin/users/1` → `/users/1`, base `/admin`;
 * landing exactly on the base resolves to `''` with the full base kept).
 */
function pathMatchesAny(input: {
  manifest: { entities: readonly ManifestEntity[] }
  customRoutes: readonly McpAppConfig['routes'][number][]
  resolvedByKey: ReadonlyMap<string, ResolvedEntityRoutes>
  candidate: string
}): boolean {
  const { manifest, customRoutes, resolvedByKey, candidate } = input
  const custom = customRoutes.some(
    (r) => normalizePath(r.path) === normalizePath(candidate) && r.component
  )
  if (custom) return true
  return manifest.entities.some((e) => {
    const r = resolvedByKey.get(e.key)
    return r ? matchEntityRoute(r, candidate) : undefined
  })
}

/** Strip unknown mount-base prefixes until a suffix matches a route. */
function stripMountBase(input: {
  manifest: { entities: readonly ManifestEntity[] }
  customRoutes: readonly McpAppConfig['routes'][number][]
  resolvedByKey: ReadonlyMap<string, ResolvedEntityRoutes>
  path: string
}): string {
  if (pathMatchesAny({ ...input, candidate: input.path })) return input.path
  const segments = input.path.split('/').filter(Boolean)
  for (let i = 1; i < segments.length; i++) {
    const candidate = '/' + segments.slice(i).join('/')
    if (pathMatchesAny({ ...input, candidate })) return candidate
  }
  return segments.length ? '' : input.path
}

function findEntityMatch(
  manifest: { entities: readonly ManifestEntity[] },
  resolvedByKey: ReadonlyMap<string, ResolvedEntityRoutes>,
  path: string
): { entity?: ManifestEntity; match?: ReturnType<typeof matchEntityRoute> } {
  for (const e of manifest.entities) {
    const r = resolvedByKey.get(e.key)
    const m = r ? matchEntityRoute(r, path) : undefined
    if (m) return { entity: e, match: m }
  }
  return {}
}

export function resolveConcretePath(
  manifest: { entities: readonly ManifestEntity[] },
  customRoutes: readonly McpAppConfig['routes'][number][],
  resolvedByKey: ReadonlyMap<string, ResolvedEntityRoutes>,
  path: string
): ConcretePathResolution {
  const effectivePath = stripMountBase({ manifest, customRoutes, resolvedByKey, path })
  const rawBase = effectivePath !== path ? path.slice(0, path.length - effectivePath.length) : ''
  const base = rawBase === '/' ? '' : normalizePath(rawBase)
  const customRoute = customRoutes.find(
    (r) => normalizePath(r.path) === normalizePath(effectivePath) && r.component
  )
  const { entity, match } = findEntityMatch(manifest, resolvedByKey, effectivePath)
  return { path: effectivePath, base, entity, match, customRoute }
}

/** Concrete path for a CRUD navigate action, or undefined when the view has no route. */
export function pathForView(
  resolved: ResolvedEntityRoutes,
  view: EntityRouteView,
  id?: unknown
): string | undefined {
  const route = resolved.routes[view]
  if (!route) return undefined
  const paramNames = pathParamNames(route.path)
  if (paramNames.length && !isScalarId(id)) return undefined
  if (id === undefined) return route.path
  // One id value cannot honestly fill two distinct params: refuse to fabricate.
  if (new Set(paramNames).size > 1) return undefined
  return fillPathTemplate(route.path, Object.fromEntries(paramNames.map((name) => [name, id])))
}
