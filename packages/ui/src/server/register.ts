import { MCP_APPS_RESOURCE_MIME_TYPE, getMcpRegistry } from '@mwillbanks/elysia-mcp-adapter'
import type { Elysia } from 'elysia'
import type { McpAppConfig } from '../config.js'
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

/** Reserved for standalone serving (later task); accepted and currently inert. */
export interface StandaloneOptions {
  [key: string]: unknown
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

function addSurface(surfaces: Surface[], seen: Set<string>, surface: Surface): void {
  if (seen.has(surface.uri)) return
  seen.add(surface.uri)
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
    return [{ id: 'index', uri: appUri(config.name), html }]
  }
  const surfaces: Surface[] = []
  const seen = new Set<string>()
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

function registryHas(app: Elysia, kind: 'tools' | 'resources', key: string): boolean {
  try {
    return getMcpRegistry(app as never)[kind].has(key)
  } catch {
    return false
  }
}

/**
 * Register one MCP App on an Elysia app: the `<app>.open` opener tool plus one
 * `ui://` resource per surface. Each resource read builds the live manifest,
 * applies server `can`, and injects it into the HTML shell placeholder.
 *
 * Collision behavior: core `.mcpTool()`/`.mcpResource()` registrations are
 * last-wins maps, so a pre-existing `<app>.open` (or surface URI) is left
 * untouched instead of being silently overwritten.
 */
export function registerMcpApp(
  app: Elysia,
  def: McpAppDefinition,
  options: RegisterMcpAppOptions
): RegisterMcpAppResult {
  const config = resolveAppConfig(def)
  const surfaces = surfacesFor(config, options.html)
  const openerTool = `${config.name}.open`
  const openerSurface =
    surfaces.find((s) => s.id === 'index' || s.id === config.name) ?? surfaces[0]!
  const resourceUris = surfaces.map((s) => s.uri)

  if (!registryHas(app, 'tools', openerTool)) {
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

  for (const surface of surfaces) {
    if (registryHas(app, 'resources', surface.uri)) continue
    app.mcpResource(
      surface.uri,
      async (context) => {
        const principal = await resolveServerPrincipal(context, options.resolvePrincipal)
        const { manifest } = await resolveUiManifest(app, config, principal)
        const text = surface.html
          .replaceAll(MCP_UI_MANIFEST_PLACEHOLDER, () =>
            jsonScript('data-mcp-ui-manifest', manifest)
          )
          .replaceAll(MCP_UI_SURFACE_PLACEHOLDER, () =>
            jsonScript('data-mcp-ui-surface', surface.id)
          )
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

  return {
    resourceUris,
    openerTool,
    inspect: async () => (await inspectMcpUiManifest(app, config)).manifest
  }
}
