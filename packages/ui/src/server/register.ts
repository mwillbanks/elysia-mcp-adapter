import {
  MCP_APPS_RESOURCE_MIME_TYPE,
  getMcpRegistry,
  type McpResourceInvocationContext
} from '@mwillbanks/elysia-mcp-adapter'
import type { Elysia } from 'elysia'
import type { McpAppConfig, McpTransport } from '../config.js'
import type { McpUiManifest } from '../manifest/types.js'
import { resolveServerPrincipal, type ResolvePrincipal } from './can.js'
import {
  inspectMcpUiManifest,
  resolveAppConfig,
  resolveUiManifest,
  type McpAppDefinition
} from './inspect.js'

/** Placeholders in built HTML shells; Task 5's build emits both, replaced here per read. */
export const MCP_UI_MANIFEST_PLACEHOLDER = '<!--mcp-ui-manifest-->'
export const MCP_UI_SURFACE_PLACEHOLDER = '<!--mcp-ui-surface-->'

/**
 * Standalone serving: also register Elysia GET routes serving the app/index
 * HTML at `basePath` and `basePath/*` (SPA fallback to index) with the
 * per-request manifest injected. `transport` is the default for entities
 * without a declared transport (per-entity declared transport wins).
 *
 * Auth boundary: standalone auth is the host app's own Elysia auth/Origin
 * configuration — this package invents none. Plain HTTP reads here have no
 * auth-extension invocation context, so the manifest principal comes from
 * `resolvePrincipal(request)` (same precedence assembly as resources/read:
 * auth-ext principal if present, else resolver, else allow-all visibility).
 */
export interface StandaloneOptions {
  basePath: string
  transport?: McpTransport
}

function normalizeStandaloneBasePath(basePath: string): string {
  if (!basePath.startsWith('/')) {
    throw new TypeError(
      `registerMcpApp standalone.basePath must start with "/": ${JSON.stringify(basePath)}`
    )
  }
  const trimmed = basePath.length > 1 ? basePath.replace(/\/+$/, '') : basePath
  return trimmed === '' ? '/' : trimmed
}

export interface RegisterMcpAppOptions {
  html: string | { perSurface: Record<string, string>; shared?: string } | { shared: string }
  resolvePrincipal?: ResolvePrincipal
  standalone?: StandaloneOptions
}

export interface RegisterMcpAppResult {
  resourceUris: string[]
  openerTool: string
  inspect(): Promise<McpUiManifest>
}

interface Surface {
  id: string
  uri: string
  html: string
}

const appUri = (appName: string): string => `ui://${appName}/index.html`
const surfaceUri = (appName: string, surfaceId: string): string =>
  surfaceId === 'index' || surfaceId === appName
    ? appUri(appName)
    : `ui://${appName}/${surfaceId}.html`

function assertNonEmptyHtml(html: string): void {
  if (html === '')
    throw new TypeError('registerMcpApp requires non-empty html (string, perSurface, or shared)')
}

function addSurface(surfaces: Surface[], seen: Map<string, string>, surface: Surface): void {
  assertNonEmptyHtml(surface.html)
  const prior = seen.get(surface.uri)
  if (prior !== undefined) {
    throw new TypeError(
      `registerMcpApp: surface "${surface.id}" collides with surface "${prior}" on URI ${surface.uri} — rename the widget/surface (a widget named "index" or the app name overwrites the app surface)`
    )
  }
  seen.set(surface.uri, surface.id)
  surfaces.push(surface)
}

function sharedSurfaces(config: McpAppConfig, html: string): Surface[] {
  return [
    { id: 'index', uri: appUri(config.name), html },
    ...config.widgets.map((w) => ({
      id: w.name,
      uri: surfaceUri(config.name, w.name),
      html
    }))
  ]
}

function surfacesFor(config: McpAppConfig, html: RegisterMcpAppOptions['html']): Surface[] {
  if (typeof html === 'string') {
    assertNonEmptyHtml(html)
    return [{ id: 'index', uri: appUri(config.name), html }]
  }
  const surfaces: Surface[] = []
  const seen = new Map<string, string>()
  const perSurface = 'perSurface' in html ? html.perSurface : undefined
  const shared = 'shared' in html ? html.shared : undefined
  for (const [id, source] of Object.entries(perSurface ?? {})) {
    addSurface(surfaces, seen, { id, uri: surfaceUri(config.name, id), html: source })
  }
  if (shared !== undefined) {
    for (const surface of sharedSurfaces(config, shared)) addSurface(surfaces, seen, surface)
  }
  if (surfaces.length === 0) {
    throw new TypeError('registerMcpApp requires non-empty html (string, perSurface, or shared)')
  }
  return surfaces
}

const jsonScript = (attr: string, value: unknown): string =>
  `<script type="application/json" ${attr}>${JSON.stringify(value).replaceAll('<', '\\u003c')}</script>`

function injectHtml(surface: Surface, manifest: McpUiManifest): string {
  return surface.html
    .replaceAll(MCP_UI_MANIFEST_PLACEHOLDER, () => jsonScript('data-mcp-ui-manifest', manifest))
    .replaceAll(MCP_UI_SURFACE_PLACEHOLDER, () => jsonScript('data-mcp-ui-surface', surface.id))
}

function registryHas(
  app: typeof Elysia.prototype,
  kind: 'tools' | 'resources',
  key: string
): boolean {
  try {
    return getMcpRegistry(app as never)[kind].has(key)
  } catch {
    return false
  }
}

interface StandalonePlan {
  basePath: string
  indexSurface: Surface
  standaloneConfig: McpAppConfig
}

function assertStandaloneTransport(transport: string | undefined): void {
  if (transport === undefined || transport === 'mcp' || transport === 'rest') return
  throw new TypeError(
    `registerMcpApp standalone.transport must be "mcp" or "rest": ${JSON.stringify(transport)}`
  )
}

/**
 * Validate standalone options before ANY registration side effects: a throw
 * here must leave the app untouched so a corrected retry registers cleanly
 * (the registryHas collision guards would otherwise keep stale closures).
 */
function planStandalone(
  config: McpAppConfig,
  surfaces: readonly Surface[],
  standalone: StandaloneOptions
): StandalonePlan {
  const { transport } = standalone
  assertStandaloneTransport(transport)
  const basePath = normalizeStandaloneBasePath(standalone.basePath)
  const indexSurface = surfaces.find((s) => s.id === 'index' || s.id === config.name)
  if (!indexSurface) {
    throw new TypeError(
      'registerMcpApp standalone serving requires an index surface: pass string or shared html, or a perSurface entry for "index" (or the app name)'
    )
  }
  // Standalone default transport feeds manifest generation exactly like the
  // app-level `transport` default: a declared per-entity transport wins.
  return {
    basePath,
    indexSurface,
    standaloneConfig: transport !== undefined ? { ...config, transport } : config
  }
}

function registerOpener(
  app: typeof Elysia.prototype,
  config: McpAppConfig,
  openerTool: string,
  openerSurface: Surface
): void {
  if (registryHas(app, 'tools', openerTool)) {
    console.warn(
      `[mcp-ui] registerMcpApp: pre-existing tool "${openerTool}" found; leaving it untouched instead of overwriting`
    )
    return
  }
  app.mcpTool(
    openerTool,
    () => ({
      content: [{ type: 'text' as const, text: `Open the ${config.title ?? config.name} app` }],
      structuredContent: {}
    }),
    {
      description: `Open the ${config.title ?? config.name} app`,
      app: { resourceUri: openerSurface.uri, visibility: ['model', 'app'] }
    }
  )
}

function registerSurface(
  app: typeof Elysia.prototype,
  config: McpAppConfig,
  surface: Surface,
  resolvePrincipal: RegisterMcpAppOptions['resolvePrincipal']
): void {
  if (registryHas(app, 'resources', surface.uri)) {
    console.warn(
      `[mcp-ui] registerMcpApp: pre-existing surface URI "${surface.uri}" (surface "${surface.id}") found; leaving it untouched instead of overwriting`
    )
    return
  }
  app.mcpResource(
    surface.uri,
    async (context) => {
      const principal = await resolveServerPrincipal(context, resolvePrincipal)
      const { manifest } = await resolveUiManifest(app, config, principal)
      const text = injectHtml(surface, manifest)
      return {
        contents: [{ uri: surface.uri, mimeType: MCP_APPS_RESOURCE_MIME_TYPE, text }]
      }
    },
    {
      name: `${config.name}.${surface.id}`,
      mimeType: MCP_APPS_RESOURCE_MIME_TYPE,
      app: {
        csp: { connectDomains: [], resourceDomains: [] },
        prefersBorder: true
      }
    }
  )
}

function registerStandaloneRoutes(
  app: typeof Elysia.prototype,
  plan: StandalonePlan,
  resolvePrincipal: RegisterMcpAppOptions['resolvePrincipal']
): void {
  const { basePath, indexSurface, standaloneConfig } = plan
  const serveStandalone = async ({ request }: { request?: Request }) => {
    if (!request) throw new TypeError('Standalone UI requires an HTTP request')
    const context = {
      request,
      uri: indexSurface.uri,
      variables: {}
    } as McpResourceInvocationContext
    const principal = await resolveServerPrincipal(context, resolvePrincipal)
    const { manifest } = await resolveUiManifest(app, standaloneConfig, principal)
    return new Response(injectHtml(indexSurface, manifest), {
      headers: { 'content-type': 'text/html; charset=utf-8' }
    })
  }
  app.get(basePath, serveStandalone)
  app.get(basePath === '/' ? '/*' : `${basePath}/*`, serveStandalone)
}

/**
 * Register one MCP App on an Elysia app: the `<app>.open` opener tool plus one
 * `ui://` resource per surface. Each resource read builds the live manifest,
 * applies server `can`, and injects it into the HTML shell placeholder. With
 * `standalone`, the same index HTML is also served over plain HTTP GETs at
 * `basePath` (SPA fallback) — see {@link StandaloneOptions} for the auth boundary.
 *
 * Collision behavior: core `.mcpTool()`/`.mcpResource()` registrations are
 * last-wins maps, so a pre-existing `<app>.open` (or surface URI) is left
 * untouched instead of being silently overwritten.
 */
export function registerMcpApp(
  app: typeof Elysia.prototype,
  def: McpAppDefinition,
  options: RegisterMcpAppOptions
): RegisterMcpAppResult {
  const config = resolveAppConfig(def)
  const surfaces = surfacesFor(config, options.html)
  const openerTool = `${config.name}.open`
  const openerSurface =
    surfaces.find((s) => s.id === 'index' || s.id === config.name) ?? surfaces[0]!
  const resourceUris = surfaces.map((s) => s.uri)
  const standalonePlan = options.standalone
    ? planStandalone(config, surfaces, options.standalone)
    : undefined

  registerOpener(app, config, openerTool, openerSurface)
  for (const surface of surfaces) {
    registerSurface(app, config, surface, options.resolvePrincipal)
  }
  if (standalonePlan) {
    registerStandaloneRoutes(app, standalonePlan, options.resolvePrincipal)
  }

  return {
    resourceUris,
    openerTool,
    inspect: async () => (await inspectMcpUiManifest(app, config)).manifest
  }
}
