import type { ManifestEntity, McpRouteMetadata } from '../manifest/types.js'
import { classifySlot, hasSlotSchemas, McpUiTransportError } from '../args.js'
import { isScalarId } from '../shared.js'
import {
  authorizationHeader,
  errorMessageFrom,
  makeClient,
  McpUiToolError,
  parseJsonText,
  resolveFetchClient,
  type FetchClientOptions
} from './client.js'

export interface RestClientOptions extends FetchClientOptions {
  baseUrl?: string
}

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
    if (!isScalarId(value)) {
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

/**
 * Classify one non-path arg via the shared slot classifier (args.ts):
 * params (schema, else path) → query → body. When any slot schema is
 * defined, placement is schema-driven only — a key in no slot, or a
 * body-classified key on GET, rejects typed. With no slot schemas at all,
 * placement falls back deterministically by method.
 */
function appendQuery(
  query: URLSearchParams,
  entityKey: string,
  verb: string,
  key: string,
  value: unknown
): void {
  const reject = (v: unknown): never => {
    throw new McpUiTransportError(
      `Entity "${entityKey}" verb "${verb}" query arg "${key}" has object value ${JSON.stringify(v)} which cannot be represented in a query string`,
      { entity: entityKey, verb }
    )
  }
  if (Array.isArray(value)) {
    for (const v of value) {
      if (v !== null && typeof v === 'object') reject(v)
      query.append(key, String(v))
    }
  } else if (value !== null && typeof value === 'object') {
    reject(value)
  } else if (value !== null) {
    query.set(key, String(value))
  }
}

const QUERY_METHODS = new Set(['GET', 'HEAD', 'DELETE'])

function placeArgs(
  entityKey: string,
  verb: string,
  op: McpRouteMetadata,
  method: string,
  pathParams: readonly string[],
  input: Record<string, unknown>
): { query: URLSearchParams; body: Record<string, unknown> } {
  const query = new URLSearchParams()
  const body: Record<string, unknown> = {}
  const anyDefined = hasSlotSchemas(op)
  for (const [key, value] of Object.entries(input)) {
    if (pathParams.includes(key) || value === undefined) continue
    if (!anyDefined) {
      if (QUERY_METHODS.has(method)) appendQuery(query, entityKey, verb, key, value)
      else body[key] = value
      continue
    }
    const slot = classifySlot(op, key)
    if (slot === 'query') appendQuery(query, entityKey, verb, key, value)
    else if (slot === 'body') body[key] = value
    else if (slot === 'params') {
      throw new McpUiTransportError(
        `Entity "${entityKey}" verb "${verb}" arg "${key}" is declared in the params schema but is not a path param of "${op.path}"`,
        { entity: entityKey, verb }
      )
    } else {
      throw new McpUiTransportError(
        `Entity "${entityKey}" verb "${verb}" arg "${key}" is not declared in any slot schema (params/query/body) for this route`,
        { entity: entityKey, verb }
      )
    }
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
  if (method === 'GET' && Object.keys(body).length > 0) {
    const key = Object.keys(body)[0]!
    throw new McpUiTransportError(
      `Entity "${entity.key}" verb "${verb}" arg "${key}" is declared in the body schema but GET requests carry no body`,
      { entity: entity.key, verb }
    )
  }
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
