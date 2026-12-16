import { useApp } from '@modelcontextprotocol/ext-apps/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, useMemo, useRef, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import type { McpAppConfig } from './config.js'
import type { McpUiManifest } from './manifest/types.js'
import { createBridgeClient, type BridgeAppLike } from './runtime/bridge.js'
import { createStandaloneClient } from './standalone.js'
import type { HostContext, McpUiClient } from './runtime/client.js'
import { AppShell } from './shell/index.js'
import { WidgetShell } from './widgets/WidgetShell.js'

export interface InjectedUi {
  manifest: McpUiManifest | null
  surface: string | null
}

function readJsonScript<T>(selector: string): T | null {
  try {
    const el = document.querySelector(`script[${selector}]`)
    const text = el?.textContent?.trim()
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

/** Reads the scripts registerMcpApp injects in place of the build placeholders.
 * Tolerant of missing/unreplaced placeholders so built HTML also runs in dev. */
export function readInjectedUi(): InjectedUi {
  return {
    manifest: readJsonScript<McpUiManifest>('data-mcp-ui-manifest'),
    surface: readJsonScript<string>('data-mcp-ui-surface')
  }
}

export interface MountMcpUiSurfaceOptions {
  /** Surface id baked in per-surface; shared bundles omit it and read the injected one. */
  surface?: string
  component?: ComponentType<any>
  components?: Record<string, ComponentType<any>>
  /** Full app config when available; otherwise synthesized minimally from the manifest. */
  config?: McpAppConfig
  /** Injected client (standalone/tests). Without it, mount connects via the bridge. */
  client?: McpUiClient
  /** Initial widget data (standalone). Bridge surfaces receive it via tool-result. */
  data?: unknown
  /** Mount-supplied host session (scopes/user) for client-side `can` on bridge mounts. */
  host?: HostContext
}

function resolveWidget(
  options: MountMcpUiSurfaceOptions,
  surface: string | null
): ComponentType<any> | undefined {
  if (surface && options.components?.[surface]) return options.components[surface]
  return options.component
}

function rootElement(): HTMLElement {
  const existing = document.getElementById('root')
  if (existing) return existing
  const el = Object.assign(document.createElement('div'), { id: 'root' })
  document.body.appendChild(el)
  return el
}

function appName(manifest: McpUiManifest | null): string {
  if (!manifest) return 'MCP UI'
  return manifest.app.title ?? manifest.app.name ?? 'MCP UI'
}

function placeholder(manifest: McpUiManifest | null, surface: string | null) {
  return createElement('main', { 'data-mcp-ui-shell': surface ?? '' }, appName(manifest))
}

function syntheticConfig(manifest: McpUiManifest): McpAppConfig {
  return {
    name: manifest.app.name,
    ...(manifest.app.title !== undefined ? { title: manifest.app.title } : {}),
    entities: [],
    routes: [],
    widgets: [],
    include: [],
    exclude: []
  }
}

interface SurfaceProps {
  options: MountMcpUiSurfaceOptions
  manifest: McpUiManifest | null
  surface: string | null
  client: McpUiClient
  app: BridgeAppLike | null
}

function isAppSurface(surface: string | null, manifest: McpUiManifest | null): boolean {
  return surface === null || surface === 'index' || surface === manifest?.app.name
}

function AppSurfaceView({ options, manifest, surface, client }: SurfaceProps) {
  if (!manifest) return placeholder(manifest, surface)
  return createElement(AppShell, {
    manifest,
    config: options.config ?? syntheticConfig(manifest),
    client,
    // Standalone (http/rest) mounts start from the actual URL so deep links
    // and refreshes land on the viewed record; bridge mounts stay memory-routed.
    ...(client.mode !== 'bridge' && typeof location !== 'undefined'
      ? { initialPath: location.pathname }
      : {})
  })
}

function widgetShellElement(props: SurfaceProps, Widget: ComponentType<any>) {
  const { options, manifest, surface, client, app } = props
  const widgetDef = options.config?.widgets.find((w) => w.name === surface)
  return createElement(WidgetShell, {
    client,
    app,
    manifest: manifest ?? undefined,
    ...(options.config ? { config: options.config } : {}),
    surface: surface ?? undefined,
    ...(widgetDef?.tool ? { tool: widgetDef.tool } : {}),
    component: Widget,
    data: options.data
  })
}

function WidgetSurfaceView(props: SurfaceProps) {
  const Widget = resolveWidget(props.options, props.surface)
  if (!Widget) return placeholder(props.manifest, props.surface)
  return widgetShellElement(props, Widget)
}

/** App surface (`index`/app name) → AppShell; widget surface → WidgetShell. */
function ResolvedSurface(props: SurfaceProps) {
  return isAppSurface(props.surface, props.manifest)
    ? createElement(AppSurfaceView, props)
    : createElement(WidgetSurfaceView, props)
}

/** Bridge mount: connects via ext-apps `useApp`; the live app feeds tool-result updates. */
function BridgeSurface(props: Omit<SurfaceProps, 'client' | 'app'>) {
  const { app } = useApp({
    appInfo: {
      name: props.manifest?.app.name ?? 'mcp-ui',
      version: '0.0.0'
    },
    capabilities: {}
  })
  const appRef = useRef(app)
  appRef.current = app
  const client = useMemo(
    () => createBridgeClient(() => appRef.current, props.options.host ?? {}),
    [props.options.host]
  )
  return createElement(ResolvedSurface, { ...props, client, app })
}

/**
 * Mount a built surface: app surface renders `AppShell`, widget surfaces
 * render `WidgetShell` with the `useWidget` context. Tolerant of missing
 * placeholders in dev (renders a named placeholder instead of crashing).
 */
export function mountMcpUiSurface(options: MountMcpUiSurfaceOptions = {}): void {
  const { manifest, surface: injected } = readInjectedUi()
  const surface = options.surface ?? injected
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  })
  const surfaceProps = { options, manifest, surface }
  // No injected client: a top-level window is standalone navigation (no MCP
  // host exists to bridge to), so mount the standalone HTTP/REST client; a
  // framed window is a host iframe and mounts via the bridge as before.
  const client =
    options.client ??
    (typeof window !== 'undefined' && window.parent === window
      ? createStandaloneClient({ host: options.host })
      : undefined)
  const tree = client
    ? createElement(ResolvedSurface, {
        ...surfaceProps,
        client,
        app: null
      })
    : createElement(BridgeSurface, surfaceProps)
  createRoot(rootElement()).render(
    createElement(QueryClientProvider, { client: queryClient }, tree)
  )
}
