import type { CanAction, EntityCan } from '../config.js'
import { useOptionalMcpUiClient } from '../data/hooks.js'
import { useOptionalMcpUiRegistry } from '../registry-context.js'
import type { HostContext, McpUiClient } from '../runtime/client.js'

/**
 * Client-side declared `can` evaluation. No declared `can` → allow (unchanged
 * behavior). A Promise returned on the client is treated as deny: client
 * `can` must be synchronous (server evaluation awaits and is separate).
 * A throwing `can` also denies rather than crashing the render.
 */
function isThenable(result: unknown): boolean {
  if (result === null) return false
  const kind = typeof result
  if (kind !== 'object' && kind !== 'function') return false
  return typeof (result as { then?: unknown }).then === 'function'
}

function hasHostSession(host: HostContext | undefined): boolean {
  return host?.scopes !== undefined || host?.user !== undefined
}

function canContextFor(
  host: HostContext | undefined,
  entityKey: string,
  action: CanAction,
  record?: unknown
) {
  return {
    entity: entityKey,
    action,
    scopes: host?.scopes ?? [],
    user: host?.user,
    ...(record !== undefined ? { record } : {})
  }
}

function clientCanAllows(
  can: EntityCan | undefined,
  host: HostContext | undefined,
  entityKey: string,
  action: CanAction,
  record?: unknown
): boolean {
  if (!can) return true
  // No session info on the client (bridge mount without host scopes/user):
  // the server already applied this same `can` with the real principal when
  // building the manifest, so re-denying with empty scopes would hide
  // server-granted actions. Tools still enforce per-record rules.
  if (!hasHostSession(host)) return true
  try {
    const result = can(canContextFor(host, entityKey, action, record))
    if (isThenable(result)) return false
    return Boolean(result)
  } catch {
    return false
  }
}

/**
 * Resolve `{ declared can, allows(action, record?) }` for one entity from the
 * registry config and the effective client (`client` prop wins over context).
 * Without a RegistryProvider there is no declared `can`, so everything allows.
 */
export function useClientCan(entityKey: string, clientProp?: McpUiClient) {
  const registry = useOptionalMcpUiRegistry()
  const contextClient = useOptionalMcpUiClient()
  const client = clientProp ?? contextClient ?? undefined
  const can = registry?.config?.entities.find((e) => e.key === entityKey)?.can
  const host = client?.host
  const allows = (action: CanAction, record?: unknown): boolean =>
    clientCanAllows(can, host, entityKey, action, record)
  return { can, allows }
}
