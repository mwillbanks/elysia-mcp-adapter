import type { McpResourceInvocationContext } from '@mwillbanks/elysia-mcp-adapter'
import type { CanAction, McpAppConfig } from '../config.js'
import type { McpUiManifest } from '../manifest/types.js'

export interface McpPrincipalLike {
  subject?: string
  scopes: readonly string[]
  claims?: Readonly<Record<string, unknown>>
}

export type ResolvePrincipal = (
  request: Request
) => McpPrincipalLike | undefined | null | Promise<McpPrincipalLike | undefined | null>

export interface StrippedEntry {
  entity: string
  action: CanAction
  tool?: string
  view?: string
}

const STANDARD_VERBS = new Set(['list', 'get', 'create', 'update', 'delete'])
const viewForTool = (key: string): string => (key === 'get' ? 'detail' : key)

/**
 * Server principal resolution, in order: auth-extension principal from the
 * invocation context, else `resolvePrincipal(request)`, else undefined
 * (allow-all visibility — tools/routes still enforce authorization).
 */
export async function resolveServerPrincipal(
  context: McpResourceInvocationContext | undefined,
  resolvePrincipal?: ResolvePrincipal
): Promise<McpPrincipalLike | undefined> {
  const authorization = context?.authorization
  if (authorization?.principal) {
    return {
      ...(authorization.principal.subject !== undefined
        ? { subject: authorization.principal.subject }
        : {}),
      scopes: authorization.scopes ?? authorization.principal.scopes ?? [],
      ...(authorization.principal.claims !== undefined
        ? { claims: authorization.principal.claims }
        : {})
    }
  }
  if (resolvePrincipal && context?.request) {
    try {
      return (await resolvePrincipal(context.request)) ?? undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

/**
 * Apply declared entity `can` callbacks to a built manifest. Strips tools,
 * route ops, transports, and views the principal cannot see — never touches
 * registry registration, so dispatcher `requiredScopes` enforcement is intact.
 * No principal means allow-all (visibility is cosmetic; tools enforce).
 */
type Entity = McpUiManifest['entities'][number]
type CanFn = NonNullable<McpAppConfig['entities'][number]['can']>

const cloneEntity = (source: Entity): Entity => ({
  ...source,
  tools: { ...source.tools },
  routeOps: { ...source.routeOps },
  transports: { ...source.transports },
  views: { ...source.views }
})

async function stripToolEntries(
  entity: Entity,
  source: Entity,
  can: CanFn,
  principal: McpPrincipalLike,
  stripped: StrippedEntry[]
): Promise<void> {
  for (const key of Object.keys(source.tools)) {
    const action: CanAction = STANDARD_VERBS.has(key) ? (key as CanAction) : `view:${key}`
    let allowed = false
    try {
      allowed = await can({ entity: entity.key, action, scopes: principal.scopes, user: principal })
    } catch {
      allowed = false
    }
    if (allowed) continue
    const tool = entity.tools[key]
    delete entity.tools[key]
    delete entity.routeOps[key as keyof typeof entity.routeOps]
    delete entity.transports[key]
    entity.views[viewForTool(key)] = false
    if (key === 'update') entity.views.edit = false
    stripped.push({
      entity: entity.key,
      action,
      ...(tool !== undefined ? { tool } : {}),
      view: viewForTool(key)
    })
  }
}

async function stripCustomViews(
  entity: Entity,
  source: Entity,
  can: CanFn,
  principal: McpPrincipalLike,
  stripped: StrippedEntry[]
): Promise<void> {
  for (const view of Object.keys(source.views)) {
    if (
      view === 'edit' ||
      STANDARD_VERBS.has(view === 'detail' ? 'get' : view) ||
      view in source.tools
    )
      continue
    let allowed = false
    try {
      allowed = await can({
        entity: entity.key,
        action: `view:${view}`,
        scopes: principal.scopes,
        user: principal
      })
    } catch {
      allowed = false
    }
    if (!allowed) {
      entity.views[view] = false
      stripped.push({ entity: entity.key, action: `view:${view}`, view })
    }
  }
}

export async function applyServerCan(
  manifest: McpUiManifest,
  config: McpAppConfig,
  principal: McpPrincipalLike | undefined
): Promise<{ manifest: McpUiManifest; stripped: StrippedEntry[] }> {
  if (!principal) return { manifest, stripped: [] }
  const declaredByKey = new Map(config.entities.map((e) => [e.key, e]))
  const stripped: StrippedEntry[] = []
  const entities: Entity[] = []

  for (const source of manifest.entities) {
    const entity = cloneEntity(source)
    const can = declaredByKey.get(entity.key)?.can
    if (!can) {
      entities.push(entity)
      continue
    }
    const hadTools = Object.keys(entity.tools).length > 0
    await stripToolEntries(entity, source, can, principal, stripped)
    await stripCustomViews(entity, source, can, principal, stripped)
    if (hadTools && Object.keys(entity.tools).length === 0) continue
    entities.push(entity)
  }

  return { manifest: { ...manifest, entities }, stripped }
}
