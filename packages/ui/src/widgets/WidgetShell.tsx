import {
  createElement,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode
} from 'react'
import type { McpAppConfig } from '../config.js'
import { McpUiProvider } from '../data/hooks.js'
import type { McpUiManifest } from '../manifest/types.js'
import { RegistryProvider, ThemedRoot } from '../registry.js'
import type { BridgeAppLike, BridgeToolResultParams } from '../runtime/bridge.js'
import {
  McpUiConnectionError,
  McpUiForbiddenToolError,
  normalizePublishModelContext,
  normalizeSendMessage,
  normalizeToolResult,
  wrapToolArgs,
  type HostContext,
  type McpUiClient
} from '../runtime/client.js'
import { appVisibleTools, WidgetContext, type WidgetContextValue } from './context.js'
import { ViewErrorBoundary } from '../error-boundary.js'
import { EntityError } from '../crud/states.js'

export interface WidgetShellProps {
  /** Widget component to render (takes precedence over `children`). */
  component?: ComponentType<any>
  children?: ReactNode
  /** Injected client (bridge/http/rest). Without one, calls reject as not-connected. */
  client?: McpUiClient
  /** Bridge app: a host `toolresult` notification replaces `data` (tool re-run). */
  app?: BridgeAppLike | null
  /** Explicit host override; defaults to `client.host`. */
  host?: HostContext
  manifest?: McpUiManifest | null
  config?: McpAppConfig
  /** Widget surface name; resolves the config widget def (its `tool` joins the allowlist). */
  surface?: string
  /** Declared tool feeding this widget; also joins the call allowlist. */
  tool?: string
  /** Explicit extra app-visible tools beyond the manifest. */
  allowedTools?: Iterable<string>
  /** Initial/injected structuredContent (standalone rendering, first bridge result). */
  data?: unknown
}

/**
 * Widget chrome: app theme + host light/dark via `ThemedRoot`, registry and
 * client providers, and the `useWidget` context — no shell, no router. The
 * same component renders standalone (injected `client` + `data`, no bridge)
 * as a card/section inside a host page.
 *
 * Trust boundary: `call` restriction is enforced only when a manifest (or
 * explicit `allowedTools`) is known; standalone without one, calls go
 * straight to the injected client. The server/host enforces real
 * app-visibility regardless — the client check is defense-in-depth that
 * surfaces misuse early, not a security boundary.
 */
export function WidgetShell(props: WidgetShellProps) {
  const { client, manifest, config, surface, tool, component, children } = props
  const [injectedData, setInjectedData] = useState(props.data)
  const [result, setResult] = useState<{ data: unknown }>()
  // Changed injected data wins before rendering children with a stale result.
  if (!Object.is(injectedData, props.data)) {
    setInjectedData(props.data)
    setResult(undefined)
  }
  const data = result ? result.data : props.data

  const app = props.app ?? null
  useEffect(() => {
    if (!app) return
    const handler = (params: BridgeToolResultParams) => {
      try {
        setResult({ data: normalizeToolResult(params) })
      } catch {
        // Error toolresult: keep the last good data.
      }
    }
    if (typeof app.addEventListener === 'function') {
      app.addEventListener('toolresult', handler)
      return () => {
        app.removeEventListener?.('toolresult', handler)
      }
    }
    const previous = app.ontoolresult
    app.ontoolresult = handler
    return () => {
      if (app.ontoolresult === handler) app.ontoolresult = previous
    }
  }, [app])

  const host = props.host ?? client?.host ?? {}
  const widgetDef = surface ? config?.widgets.find((w) => w.name === surface) : undefined
  const allowed = useMemo(
    () =>
      appVisibleTools(manifest, [
        ...(props.allowedTools ?? []),
        ...(tool ? [tool] : []),
        ...(widgetDef?.tool ? [widgetDef.tool] : [])
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [manifest, props.allowedTools, tool, widgetDef?.tool]
  )

  const value = useMemo<WidgetContextValue>(
    () => ({
      data,
      host,
      call: async (toolName, args) => {
        if (allowed && !allowed.has(toolName)) {
          throw new McpUiForbiddenToolError(
            `Tool "${toolName}" is not app-visible for this widget surface`,
            { tool: toolName }
          )
        }
        if (!client) throw new McpUiConnectionError('Widget has no client injected')
        return client.call(toolName, wrapToolArgs(manifest, toolName, args))
      },
      sendMessage: async (message) => {
        if (!host.sendMessage) throw new McpUiConnectionError('Host does not support sendMessage')
        return host.sendMessage(normalizeSendMessage(message))
      },
      publishModelContext: async (payload) => {
        if (!host.publishModelContext)
          throw new McpUiConnectionError('Host does not support publishModelContext')
        return host.publishModelContext(normalizePublishModelContext(payload))
      },
      openLink: async (url) => {
        if (!host.openLink) throw new McpUiConnectionError('Host does not support openLink')
        return host.openLink(url)
      }
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, host, allowed, client]
  )

  // The boundary sits inside WidgetShell (and inside the context provider):
  // a throwing widget cannot unmount this shell's toolresult subscription,
  // and fresh `data` (tool re-run) resets it to retry the widget.
  const inner = (
    <WidgetContext.Provider value={value}>
      <ViewErrorBoundary resetKey={data} fallback={(error) => <EntityError error={error} />}>
        <section data-mcp-ui-widget={surface ?? widgetDef?.name ?? tool ?? ''}>
          {component ? createElement(component) : children}
        </section>
      </ViewErrorBoundary>
    </WidgetContext.Provider>
  )

  return (
    <ThemedRoot theme={config?.theme} client={client} hostTheme={host.theme}>
      <RegistryProvider manifest={manifest ?? undefined} client={client} config={config}>
        {client ? <McpUiProvider client={client}>{inner}</McpUiProvider> : inner}
      </RegistryProvider>
    </ThemedRoot>
  )
}
