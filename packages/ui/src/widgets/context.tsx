import { createContext } from 'react'
import type { ManifestWidget, McpUiManifest } from '../manifest/types.js'
import type {
  HostContext,
  HostPublishModelContext,
  HostSendMessage,
  HostSendMessageResult
} from '../runtime/client.js'

/**
 * Narrow widget context: the host-rendered tool result as `data`, calls
 * restricted to app-visible tools, agent-loop verbs, and host info.
 * `sendMessage`/`publishModelContext` accept plain strings (wrapped into
 * bridge params) or full ext-apps params objects.
 */
export interface WidgetContextValue<TData = unknown> {
  data: TData
  call(tool: string, args?: Record<string, unknown>): Promise<unknown>
  sendMessage(message: string | HostSendMessage): Promise<HostSendMessageResult>
  publishModelContext(
    data: string | HostPublishModelContext | Record<string, unknown>
  ): Promise<{ [key: string]: unknown }>
  openLink(url: string): Promise<{ [key: string]: unknown }>
  host: HostContext
}

export const WidgetContext = createContext<WidgetContextValue<any> | null>(null)

/** Manifest widget entry whose declared tool feeds this widget, if any. */
export function widgetForTool(
  manifest: McpUiManifest | null | undefined,
  toolName: string
): ManifestWidget | undefined {
  return manifest?.widgets?.find((w) => w.tool === toolName)
}

/**
 * Tools a widget surface may call: every manifest entity tool, each manifest
 * widget's own tool, and the `<app>.open` opener (registered app-visible).
 * `extra` adds explicitly declared tools (e.g. a config widget's tool when
 * the manifest omits widgets). Returns `undefined` when neither a manifest
 * nor extras are known — restriction needs a declaration to enforce against;
 * without one, calls go straight to the injected client (the server/host
 * still enforces real app visibility).
 */
function collectManifestTools(manifest: McpUiManifest, into: Set<string>): void {
  into.add(`${manifest.app.name}.open`)
  for (const entity of manifest.entities) {
    for (const tool of Object.values(entity.tools)) {
      if (tool !== undefined) into.add(tool)
    }
  }
  for (const widget of manifest.widgets ?? []) {
    if (widget.tool) into.add(widget.tool)
  }
}

export function appVisibleTools(
  manifest?: McpUiManifest | null,
  extra?: Iterable<string>
): ReadonlySet<string> | undefined {
  const extras = [...(extra ?? [])].filter((t): t is string => typeof t === 'string' && !!t)
  if (!manifest && extras.length === 0) return undefined
  const tools = new Set<string>(extras)
  if (manifest) collectManifestTools(manifest, tools)
  return tools
}
