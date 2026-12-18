import type { McpTransport } from './config.js'
import type { ManifestEntity, Verb } from './manifest/types.js'
import type { FetchClientOptions, McpUiClient } from './runtime/client.js'
import { createHttpClient } from './runtime/http.js'
import { createRestClient } from './runtime/rest.js'

export interface StandaloneClientOptions extends FetchClientOptions {
  /** Default transport when the manifest entity marks none. Defaults to `'mcp'`. */
  transport?: McpTransport
  /** MCP-over-HTTP JSON-RPC endpoint. Defaults to `/mcp` (see createHttpClient). */
  endpoint?: string
  /** Base URL prepended to REST route paths. Defaults to same-origin (see createRestClient). */
  baseUrl?: string
}

/**
 * Effective transport for one entity verb, in precedence order: the manifest
 * entity's per-verb transport, then the standalone default, then `'mcp'`.
 */
export function resolveStandaloneTransport(
  entity: ManifestEntity,
  verb: Verb | (string & {}),
  fallback?: McpTransport
): McpTransport {
  return entity.transports?.[verb] ?? fallback ?? 'mcp'
}

/**
 * Standalone client boot: one client delegating per entity verb to the HTTP
 * (MCP) or REST adapter, chosen by `resolveStandaloneTransport`. Entity calls
 * therefore mix transports exactly as the manifest/server defaults declare,
 * while plain `call(tool)` uses the standalone default transport.
 *
 * Auth boundary: standalone auth is the host app's own Elysia auth/Origin
 * configuration — this package invents none. The only credential handling is
 * the optional `getToken` bearer pass-through shared with the underlying
 * adapters.
 *
 * Routing: the returned client's `mode` (`http`/`rest`) resolves path-mode
 * history in `resolveEntityRoutes`, unlike the bridge client's memory history.
 */
export function createStandaloneClient(options: StandaloneClientOptions = {}): McpUiClient {
  const fallback = options.transport
  const http = createHttpClient(options)
  const rest = createRestClient(options)
  const useRestByDefault = fallback === 'rest'
  return {
    mode: useRestByDefault ? 'rest' : 'http',
    host: http.host,
    call: (tool, args) => (useRestByDefault ? rest.call(tool, args) : http.call(tool, args)),
    callEntity: (entity, verb, args) =>
      resolveStandaloneTransport(entity, verb, fallback) === 'rest'
        ? rest.callEntity(entity, verb, args)
        : http.callEntity(entity, verb, args)
  }
}
