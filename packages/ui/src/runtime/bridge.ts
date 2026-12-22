import type {
  McpUiMessageRequest,
  McpUiToolResultNotification,
  McpUiUpdateModelContextRequest
} from '@modelcontextprotocol/ext-apps'
import { useApp } from '@modelcontextprotocol/ext-apps/react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  makeClient,
  McpUiConnectionError,
  normalizeToolResult,
  type HostContext,
  type McpUiClient
} from './client.js'

export interface BridgeHostContext {
  theme?: string
  locale?: string
  displayMode?: string
  [key: string]: unknown
}

/** Tool-result notification params (host re-ran a tool; no tool name carried). */
export type BridgeToolResultParams = McpUiToolResultNotification['params']

/** Minimal structural subset of the ext-apps `App` this adapter uses. */
export interface BridgeAppLike {
  callServerTool(params: { name: string; arguments?: Record<string, unknown> }): Promise<unknown>
  /** Preferred over the deprecated `ontoolresult` setter (composes, removable). */
  addEventListener?(type: 'toolresult', handler: (params: BridgeToolResultParams) => void): unknown
  removeEventListener?(
    type: 'toolresult',
    handler: (params: BridgeToolResultParams) => void
  ): unknown
  ontoolresult?: ((params: BridgeToolResultParams) => void) | undefined
  getHostContext?(): BridgeHostContext | undefined
  sendMessage?(
    params: McpUiMessageRequest['params']
  ): Promise<{ [key: string]: unknown; isError?: boolean }>
  updateModelContext?(
    params: McpUiUpdateModelContextRequest['params']
  ): Promise<{ [key: string]: unknown }>
  openLink?(params: { url: string }): Promise<unknown>
}

export type BridgeAppSource =
  BridgeAppLike | null | undefined | (() => BridgeAppLike | null | undefined)

const resolveApp = (source: BridgeAppSource): BridgeAppLike | undefined =>
  typeof source === 'function' ? (source() ?? undefined) : (source ?? undefined)

/**
 * Bridge client over an ext-apps `App` (or a getter returning the current
 * app, as `useApp` yields `null` until connected). Calls while disconnected
 * reject with McpUiConnectionError so hooks surface it as a query error.
 */
export function createBridgeClient(source: BridgeAppSource, host: HostContext = {}): McpUiClient {
  const requireApp = (): BridgeAppLike => {
    const app = resolveApp(source)
    if (!app) throw new McpUiConnectionError()
    return app
  }
  const callTool = async (tool: string, args?: Record<string, unknown>) =>
    requireApp().callServerTool({ name: tool, arguments: args ?? {} })

  // A throwing host context getter must not take down rendering: fall back
  // to the mount-supplied host values.
  const safeHostContext = () => {
    try {
      return resolveApp(source)?.getHostContext?.()
    } catch {
      return undefined
    }
  }
  const bridgeHost: HostContext = {
    get theme() {
      return safeHostContext()?.theme ?? host.theme
    },
    get locale() {
      return safeHostContext()?.locale ?? host.locale
    },
    get displayMode() {
      return safeHostContext()?.displayMode ?? host.displayMode
    },
    sendMessage: host.sendMessage,
    publishModelContext: host.publishModelContext,
    openLink: host.openLink,
    // Bridge host context carries no scopes/user of its own; pass through any
    // mount-supplied values (undefined by default → client `can` sees []/undefined).
    scopes: host.scopes,
    user: host.user
  }
  // Delegate to the live app when it supports the operation and no explicit
  // host override was given.
  const app = () => resolveApp(source)
  if (!bridgeHost.sendMessage)
    bridgeHost.sendMessage = async (message) => {
      const a = app()
      if (!a?.sendMessage)
        throw new McpUiConnectionError('MCP host app does not support sendMessage')
      return a.sendMessage(message)
    }
  if (!bridgeHost.publishModelContext)
    bridgeHost.publishModelContext = async (data) => {
      const a = app()
      if (!a?.updateModelContext)
        throw new McpUiConnectionError('MCP host app does not support publishModelContext')
      return a.updateModelContext(data)
    }
  if (!bridgeHost.openLink)
    bridgeHost.openLink = async (url) => {
      const a = app()
      if (!a?.openLink) throw new McpUiConnectionError('MCP host app does not support openLink')
      return a.openLink({ url }) as Promise<{ [key: string]: unknown }>
    }

  return makeClient({
    mode: 'bridge',
    host: bridgeHost,
    callTool,
    call: async (tool, args) => normalizeToolResult(await callTool(tool, args))
  })
}

export interface UseBridgeClientOptions {
  appInfo?: { name: string; version: string }
  capabilities?: Parameters<typeof useApp>[0]['capabilities']
  autoResize?: boolean
  /** Mount-supplied host session (scopes/user/theming overrides) for client `can`. */
  host?: HostContext
}

/** React wrapper: connects via ext-apps `useApp` and returns a stable bridge client. */
export function useBridgeClient(options: UseBridgeClientOptions = {}): McpUiClient {
  return useBridgeConnection(options).client
}

/** Internal connection shared by the client hook and bridge surface. */
export function useBridgeConnection(options: UseBridgeClientOptions) {
  const { app } = useApp({
    appInfo: options.appInfo ?? { name: 'mcp-ui', version: '0.0.0' },
    capabilities: options.capabilities ?? {},
    autoResize: options.autoResize ?? true
  })
  const appRef = useRef(app)
  // Publish the connection only after stable client getters can read it.
  const [connectedApp, setConnectedApp] = useState(app)
  useLayoutEffect(() => {
    appRef.current = app
    setConnectedApp(app)
  }, [app])
  const client = useMemo(
    () => createBridgeClient(() => appRef.current, options.host ?? {}),
    [options.host]
  )
  return { app: connectedApp, client }
}
