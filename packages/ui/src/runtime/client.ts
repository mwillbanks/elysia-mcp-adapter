import type {
  McpUiMessageRequest,
  McpUiMessageResult,
  McpUiUpdateModelContextRequest
} from '@modelcontextprotocol/ext-apps'
import { extractList, extractRecord } from '../manifest/extract.js'
import type { ExtractedList, ManifestEntity, McpUiManifest, Verb } from '../manifest/types.js'
import { isRecord } from '../shared.js'

export type ClientMode = 'bridge' | 'http' | 'rest'

export type HostSendMessage = McpUiMessageRequest['params']
export type HostSendMessageResult = McpUiMessageResult
export type HostPublishModelContext = McpUiUpdateModelContextRequest['params']

export interface HostContext {
  theme?: string
  locale?: string
  displayMode?: string
  /**
   * Host/mount-supplied scopes for client-side declared `can` evaluation.
   * Undefined → `can` receives `[]`. The bridge leaves this undefined unless
   * the mount supplies it via the `host` argument; standalone/docs hosts pass
   * their session values here.
   */
  scopes?: readonly string[]
  /** Host/mount-supplied current user for client-side declared `can`; undefined → `can` receives `undefined`. */
  user?: unknown
  sendMessage?(message: HostSendMessage): Promise<HostSendMessageResult>
  publishModelContext?(data: HostPublishModelContext): Promise<{ [key: string]: unknown }>
  openLink?(url: string): Promise<{ [key: string]: unknown }>
}

export interface McpUiClient {
  call(tool: string, args?: Record<string, unknown>): Promise<unknown>
  callEntity(
    entity: ManifestEntity,
    verb: Verb | (string & {}),
    args?: Record<string, unknown>
  ): Promise<unknown>
  host: HostContext
  mode: ClientMode
}

export class McpUiError extends Error {
  readonly code: string
  constructor(message: string, code = 'mcp-ui-error') {
    super(message)
    this.name = new.target.name
    this.code = code
  }
}

/** The bridge app is not connected yet (or never connected). */
export class McpUiConnectionError extends McpUiError {
  constructor(message = 'MCP host app is not connected') {
    super(message, 'not-connected')
  }
}

/** The manifest transport for an entity verb cannot be served by this client. */
export class McpUiTransportError extends McpUiError {
  readonly entity?: string
  readonly verb?: string
  constructor(message: string, opts: { entity?: string; verb?: string } = {}) {
    super(message, 'transport-unsupported')
    this.entity = opts.entity
    this.verb = opts.verb
  }
}

/** The server reported a tool/JSON-RPC/HTTP error; message is form-usable. */
export class McpUiToolError extends McpUiError {
  constructor(message: string) {
    super(message, 'tool-error')
  }
}

/** A widget attempted to call a tool that is not app-visible for its surface. */
export class McpUiForbiddenToolError extends McpUiError {
  readonly tool?: string
  constructor(message: string, opts: { tool?: string } = {}) {
    super(message, 'tool-not-app-visible')
    this.tool = opts.tool
  }
}

/** Wrap a plain string into the bridge `{role:'user', content:[text]}` params. */
export function normalizeSendMessage(message: string | HostSendMessage): HostSendMessage {
  return typeof message === 'string'
    ? { role: 'user', content: [{ type: 'text', text: message }] }
    : message
}

/**
 * Wrap a plain string into text content blocks; a record carrying neither
 * `content` nor `structuredContent` becomes the structured payload; params
 * objects pass through untouched.
 */
export function normalizePublishModelContext(
  data: string | HostPublishModelContext | Record<string, unknown>
): HostPublishModelContext {
  if (typeof data === 'string') return { content: [{ type: 'text', text: data }] }
  const record = data as Record<string, unknown>
  if ('content' in record || 'structuredContent' in record) return data as HostPublishModelContext
  return { structuredContent: record }
}

function textOf(result: Record<string, unknown>): string | undefined {
  const content = result.content
  if (!Array.isArray(content)) return undefined
  const texts = content
    .filter(isRecord)
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text as string)
  return texts.length ? texts.join('\n') : undefined
}

/**
 * Canonical MCP tool-result normalization: structuredContent → text-JSON →
 * raw text → raw result. Throws McpUiToolError on `isError` results.
 * REST bodies pass through untouched (they are not tool results).
 */
export function normalizeToolResult(result: unknown): unknown {
  if (!isRecord(result)) return result
  const inner = isRecord(result.result) ? result.result : result
  if (inner.isError === true) {
    throw new McpUiToolError(textOf(inner) ?? 'Tool call failed')
  }
  if ('structuredContent' in inner && inner.structuredContent !== undefined) {
    return inner.structuredContent
  }
  const text = textOf(inner)
  if (text !== undefined) {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return text
    }
  }
  return inner === result ? result : inner
}

/** Parse a response body as JSON when possible, else return the raw text. */
export function parseJsonText(text: string): unknown {
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/** Best server-error message from a parsed error payload (or raw text). */
export function errorMessageFrom(payload: unknown, fallbackText: string, status?: number): string {
  if (isRecord(payload)) {
    const nested = isRecord(payload.error) ? payload.error.message : undefined
    const message = nested ?? payload.message
    if (typeof message === 'string' && message) return message
  }
  return fallbackText || (status ? `HTTP ${status}` : 'Request failed')
}

export type TokenGetter = () => string | null | undefined | Promise<string | null | undefined>

/** Authorization header from an optional bearer-token getter. */
export async function authorizationHeader(
  getToken: TokenGetter | undefined
): Promise<Record<string, string>> {
  const token = getToken ? await getToken() : undefined
  return token ? { authorization: `Bearer ${token}` } : {}
}

export interface FetchClientOptions {
  fetch?: typeof fetch
  getToken?: TokenGetter
  credentials?: RequestCredentials
  host?: HostContext
}

export interface ResolvedFetchClient {
  fetchFn: typeof fetch
  credentials: RequestCredentials
  getToken?: TokenGetter
  host: HostContext
}

/** Shared fetch/token/host option resolution for the HTTP-based adapters. */
export function resolveFetchClient(options: FetchClientOptions = {}): ResolvedFetchClient {
  return {
    fetchFn: options.fetch ?? fetch,
    credentials: options.credentials ?? 'same-origin',
    getToken: options.getToken,
    host: options.host ?? {}
  }
}

interface EntityCallDeps {
  mode: ClientMode
  /** Raw MCP tool result (bridge CallToolResult / HTTP result); normalized by the caller. */
  callTool(tool: string, args?: Record<string, unknown>): Promise<unknown>
  /** Raw REST response body for the entity verb's route operation. */
  callRest?(entity: ManifestEntity, verb: string, args?: Record<string, unknown>): Promise<unknown>
}

async function callRestVerb(
  deps: EntityCallDeps,
  entity: ManifestEntity,
  verb: string,
  args?: Record<string, unknown>
): Promise<unknown> {
  if (deps.mode !== 'rest' || !deps.callRest) {
    throw new McpUiTransportError(
      `Entity "${entity.key}" verb "${verb}" is marked for REST transport, but this client uses "${deps.mode}"`,
      { entity: entity.key, verb }
    )
  }
  return deps.callRest(entity, verb, args)
}

function schemaPropNames(schema: unknown): string[] {
  return isRecord(schema) && isRecord(schema.properties) ? Object.keys(schema.properties) : []
}

/**
 * Wrap flat entity args into the core envelope shape (`{params, query, body}`)
 * for route-backed verbs whose route op declares `inputMode: 'envelope'`
 * (the core default). Slot assignment mirrors REST classification: schema
 * property names first, then path params; unknown keys reject typed when any
 * slot schema is defined instead of being silently misplaced. Explicit tools
 * and `flatten` ops pass through flat.
 */
function wrapEnvelopeArgs(
  entity: ManifestEntity,
  verb: string,
  args?: Record<string, unknown>
): Record<string, unknown> | undefined {
  const op = entity.routeOps?.[verb as keyof ManifestEntity['routeOps']]
  if (!args || !op || op.inputMode !== 'envelope') return args
  return wrapForOp(op, entity.key, verb, args)
}

function wrapForOp(
  op: NonNullable<ManifestEntity['routeOps']>[keyof ManifestEntity['routeOps']],
  entityKey: string,
  verb: string,
  args: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!op) return args
  const paramsNames = schemaPropNames(op.paramsSchema)
  if (!paramsNames.length && op.path)
    paramsNames.push(...[...op.path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!))
  const queryNames = schemaPropNames(op.querySchema)
  const bodyNames = schemaPropNames(op.bodySchema)
  const anyDefined = Boolean(op.paramsSchema || op.querySchema || op.bodySchema)
  const params: Record<string, unknown> = {}
  const query: Record<string, unknown> = {}
  const body: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(args)) {
    if (paramsNames.includes(key)) params[key] = value
    else if (queryNames.includes(key)) query[key] = value
    else if (bodyNames.includes(key)) body[key] = value
    else if (anyDefined) {
      throw new McpUiTransportError(
        `Entity "${entityKey}" verb "${verb}" argument "${key}" is not declared in any slot schema (params/query/body)`,
        { entity: entityKey, verb }
      )
    } else if (op.method === 'GET' || op.method === 'DELETE' || op.method === 'HEAD')
      query[key] = value
    else body[key] = value
  }
  const wrapped: Record<string, unknown> = {}
  if (Object.keys(params).length) wrapped.params = params
  if (Object.keys(query).length) wrapped.query = query
  if (Object.keys(body).length) wrapped.body = body
  return wrapped
}

/** Wrap flat widget `call(tool, args)` args when the tool's route op is envelope-mode. */
export function wrapToolArgs(
  manifest: McpUiManifest | undefined | null,
  tool: string,
  args?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!manifest || !args) return args
  for (const entity of manifest.entities) {
    for (const [verb, op] of Object.entries(entity.routeOps ?? {})) {
      if (op?.toolName === tool && op.inputMode === 'envelope') {
        return wrapForOp(op, entity.key, verb, args)
      }
    }
  }
  return args
}

async function callMcpVerb(
  deps: EntityCallDeps,
  entity: ManifestEntity,
  verb: string,
  args?: Record<string, unknown>
): Promise<unknown> {
  if (deps.mode === 'rest') {
    throw new McpUiTransportError(
      `Entity "${entity.key}" verb "${verb}" is marked for MCP transport, but this client uses REST`,
      { entity: entity.key, verb }
    )
  }
  const tool = entity.tools?.[verb]
  if (!tool) {
    throw new McpUiTransportError(
      `Entity "${entity.key}" verb "${verb}" has no MCP tool mapped in the manifest`,
      { entity: entity.key, verb }
    )
  }
  return normalizeToolResult(await deps.callTool(tool, wrapEnvelopeArgs(entity, verb, args)))
}

/**
 * Shared entity-call pipeline: resolve the per-verb transport from the
 * manifest (defaulting to the client mode), fetch via the matching adapter
 * primitive, normalize, then apply Task 3 extraction. Verb resolution covers
 * custom tool keys in `transports`/`tools`.
 */
async function callEntityWith(
  deps: EntityCallDeps,
  entity: ManifestEntity,
  verb: Verb | (string & {}),
  args?: Record<string, unknown>
): Promise<unknown> {
  const declared = entity.transports?.[verb]
  if (declared !== undefined && declared !== 'mcp' && declared !== 'rest') {
    throw new McpUiTransportError(
      `Entity "${entity.key}" verb "${verb}" declares unknown transport ${JSON.stringify(declared)} (expected "mcp" or "rest")`,
      { entity: entity.key, verb }
    )
  }
  const effective = declared ?? (deps.mode === 'rest' ? 'rest' : 'mcp')

  let normalized: unknown
  if (effective === 'rest') normalized = await callRestVerb(deps, entity, verb, args)
  else normalized = await callMcpVerb(deps, entity, verb, args)

  if (verb === 'list') return extractList(entity, normalized) as ExtractedList
  if (verb === 'get' || verb === 'create' || verb === 'update') {
    return extractRecord(entity, normalized)
  }
  return normalized
}

export interface MakeClientOptions {
  mode: ClientMode
  host: HostContext
  call(tool: string, args?: Record<string, unknown>): Promise<unknown>
  callTool?(tool: string, args?: Record<string, unknown>): Promise<unknown>
  callRest?(entity: ManifestEntity, verb: string, args?: Record<string, unknown>): Promise<unknown>
}

/** Assemble an McpUiClient from adapter primitives (shared by all adapters). */
export function makeClient(options: MakeClientOptions): McpUiClient {
  const deps: EntityCallDeps = {
    mode: options.mode,
    callTool:
      options.callTool ??
      (async (tool) => {
        throw new McpUiTransportError(`Tool "${tool}" is not available over ${options.mode}`, {})
      }),
    callRest: options.callRest
  }
  return {
    mode: options.mode,
    host: options.host,
    call: options.call,
    callEntity: (entity, verb, args) => callEntityWith(deps, entity, verb, args)
  }
}
