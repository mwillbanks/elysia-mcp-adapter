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

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH'])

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
    filled = filled.replace(`:${name}`, encodeURIComponent(String(value)))
  }
  return { path: filled, params }
}

function isQueryKey(
  key: string,
  method: string,
  queryNames: string[] | undefined,
  bodyNames: string[] | undefined
): boolean {
  if (queryNames?.includes(key)) return true
  return !bodyNames?.includes(key) && !BODY_METHODS.has(method)
}

function appendQuery(query: URLSearchParams, key: string, value: unknown): void {
  if (Array.isArray(value)) {
    for (const v of value) query.append(key, String(v))
  } else if (value !== null) {
    query.set(key, String(value))
  }
}

function placeArgs(
  op: McpRouteMetadata,
  method: string,
  pathParams: readonly string[],
  input: Record<string, unknown>
): { query: URLSearchParams; body: Record<string, unknown> } {
  const queryNames = schemaProps(op.querySchema)
  const bodyNames = schemaProps(op.bodySchema)
  const query = new URLSearchParams()
  const body: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (pathParams.includes(key) || value === undefined) continue
    if (isQueryKey(key, method, queryNames, bodyNames)) appendQuery(query, key, value)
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
  const { query, body } = placeArgs(op, method, params, input)
  const qs = query.toString()
  return {
    method,
    url: `${baseUrl}${path.startsWith('/') ? path : `/${path}`}${qs ? `?${qs}` : ''}`,
    body: BODY_METHODS.has(method) && Object.keys(body).length > 0 ? body : undefined
  }
}

/**
 * REST client driven by manifest `routeOps`: path params come from the route
 * template, query/body placement from the per-slot schemas (falling back to
 * method heuristics), `undefined` values are omitted. Entities or verbs
 * without a route operation reject with McpUiTransportError — never a
 * silent fallback to MCP.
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
