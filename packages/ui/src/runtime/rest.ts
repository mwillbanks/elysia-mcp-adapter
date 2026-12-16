import type { ManifestEntity, McpRouteMetadata } from '../manifest/types.js'
import {
  authorizationHeader,
  errorMessageFrom,
  makeClient,
  McpUiToolError,
  McpUiTransportError,
  parseJsonText,
  resolveFetchClient,
  type FetchClientOptions
} from './client.js'

export interface RestClientOptions extends FetchClientOptions {
  baseUrl?: string
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const schemaProps = (s: McpRouteMetadata[keyof McpRouteMetadata]): string[] | undefined =>
  isRecord(s) && isRecord(s.properties) ? Object.keys(s.properties) : undefined

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function routeOpFor(entity: ManifestEntity, verb: string): McpRouteMetadata {
  const op = entity.routeOps?.[verb as keyof ManifestEntity['routeOps']]
  if (!op) {
    throw new McpUiTransportError(
      `Entity "${entity.key}" verb "${verb}" has no REST route operation (routeOps) in the manifest; explicit MCP tools cannot be called over REST`,
      { entity: entity.key, verb }
    )
  }
  return op
}

function fillPathParams(
  entity: ManifestEntity,
  verb: string,
  path: string,
  input: Record<string, unknown>
): { path: string; params: string[] } {
  const params = [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!)
  let filled = path
  for (const name of params) {
    const value = input[name]
    if (value === undefined) {
      throw new McpUiTransportError(
        `Entity "${entity.key}" verb "${verb}" is missing path param "${name}"`,
        { entity: entity.key, verb }
      )
    }
    const encoded = encodeURIComponent(String(value))
    filled = filled.replace(
      new RegExp(`:${escapeRegExp(name)}(?![A-Za-z0-9_])`, 'g'),
      () => encoded
    )
  }
  return { path: filled, params }
}

type Placement = 'query' | 'body'

/**
 * Classify one non-path arg. When any slot schema (params/query/body) is
 * defined for the operation, placement is schema-driven only: a key in no
 * slot — or a body-classified key on GET (this client never sends a GET
 * body) — rejects typed instead of being silently dropped or guessed.
 */
type SlotNames = {
  params: string[] | undefined
  query: string[] | undefined
  body: string[] | undefined
}

const QUERY_METHODS = new Set(['GET', 'HEAD', 'DELETE'])

function fallbackPlacement(method: string): Placement {
  // No slot schemas recorded for this route: deterministic fallback —
  // GET/HEAD/DELETE args go to the query string, all other methods to the
  // JSON body. There is no per-key guessing beyond the method.
  return QUERY_METHODS.has(method) ? 'query' : 'body'
}

function classifyKey(
  entityKey: string,
  verb: string,
  key: string,
  method: string,
  slots: SlotNames
): Placement {
  const { params, query, body } = slots
  if (params === undefined && query === undefined && body === undefined) {
    return fallbackPlacement(method)
  }
  if (body?.includes(key)) return bodyPlacement(entityKey, verb, key, method)
  if (query?.includes(key)) return 'query'
  throw new McpUiTransportError(
    `Entity "${entityKey}" verb "${verb}" arg "${key}" is not declared in any slot schema (params/query/body) for this route`,
    { entity: entityKey, verb }
  )
}

function bodyPlacement(entityKey: string, verb: string, key: string, method: string): Placement {
  if (method === 'GET') {
    throw new McpUiTransportError(
      `Entity "${entityKey}" verb "${verb}" arg "${key}" is declared in the body schema but GET requests carry no body`,
      { entity: entityKey, verb }
    )
  }
  return 'body'
}

function appendQuery(query: URLSearchParams, key: string, value: unknown): void {
  if (Array.isArray(value)) {
    for (const v of value) query.append(key, String(v))
  } else if (value !== null) {
    query.set(key, String(value))
  }
}

function placeArgs(
  entityKey: string,
  verb: string,
  op: McpRouteMetadata,
  method: string,
  pathParams: readonly string[],
  input: Record<string, unknown>
): { query: URLSearchParams; body: Record<string, unknown> } {
  const slots = {
    params: schemaProps(op.paramsSchema),
    query: schemaProps(op.querySchema),
    body: schemaProps(op.bodySchema)
  }
  const query = new URLSearchParams()
  const body: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (pathParams.includes(key) || value === undefined) continue
    if (classifyKey(entityKey, verb, key, method, slots) === 'query') appendQuery(query, key, value)
    else body[key] = value
  }
  return { query, body }
}

interface RestRequest {
  method: string
  url: string
  body?: Record<string, unknown>
}

function buildRestRequest(
  baseUrl: string,
  entity: ManifestEntity,
  verb: string,
  args?: Record<string, unknown>
): RestRequest {
  const op = routeOpFor(entity, verb)
  const method = String(op.method).toUpperCase()
  const input: Record<string, unknown> = { ...(args ?? {}) }
  const { path, params } = fillPathParams(entity, verb, op.path, input)
  const { query, body } = placeArgs(entity.key, verb, op, method, params, input)
  const qs = query.toString()
  return {
    method,
    url: `${baseUrl}${path.startsWith('/') ? path : `/${path}`}${qs ? `?${qs}` : ''}`,
    // Any non-GET method with body fields sends a JSON body (DELETE included).
    body: method !== 'GET' && Object.keys(body).length > 0 ? body : undefined
  }
}

/**
 * REST client driven by manifest `routeOps`: path params come from the route
 * template, query/body placement is schema-driven (see classifyKey for the
 * no-schemas fallback), `undefined` values are omitted. Entities or verbs
 * without a route operation — and args no slot schema declares — reject
 * with McpUiTransportError; never a silent fallback to MCP or a silent drop.
 */
export function createRestClient(options: RestClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? '').replace(/\/$/, '')
  const { fetchFn, credentials, getToken, host } = resolveFetchClient(options)

  const callRest = async (
    entity: ManifestEntity,
    verb: string,
    args?: Record<string, unknown>
  ): Promise<unknown> => {
    const req = buildRestRequest(baseUrl, entity, verb, args)
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...(await authorizationHeader(getToken))
    }
    if (req.body) headers['content-type'] = 'application/json'
    const res = await fetchFn(req.url, {
      method: req.method,
      headers,
      credentials,
      body: req.body ? JSON.stringify(req.body) : undefined
    })
    const text = await res.text()
    if (!res.ok) throw new McpUiToolError(errorMessageFrom(parseJsonText(text), text, res.status))
    return parseJsonText(text)
  }

  return makeClient({
    mode: 'rest',
    host,
    callRest,
    call: async (tool) => {
      throw new McpUiTransportError(
        `Tool "${tool}" cannot be called directly over REST; use callEntity with a manifest entity that carries routeOps`,
        { entity: tool }
      )
    }
  })
}
