import type { McpProtocolVersion } from '../extensions/manifest.js'
import { isRecord } from '../internal.js'
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  McpClientInfo,
  NormalizedMcpPluginOptions
} from '../types.js'
import { assertClientCapabilities, assertClientInfo } from './capability-validation.js'
import { type McpRequestLanguage, resolveHttpRequestLanguage } from './language.js'
import { MCP_LOG_LEVEL_META_KEY, type McpLogLevel, requestLogLevel } from './notifications.js'
import { McpProtocolError } from './protocol-error.js'
import { allowsMissingTargetName, requestTargetName } from './protocol-routing.js'
import { isRequestId } from './request-id.js'

export { McpProtocolError } from './protocol-error.js'

const MODERN_PROTOCOL_VERSION = '2026-07-28' as const
const PROTOCOL_VERSION_META_KEY = 'io.modelcontextprotocol/protocolVersion'
const CLIENT_CAPABILITIES_META_KEY = 'io.modelcontextprotocol/clientCapabilities'
const CLIENT_INFO_META_KEY = 'io.modelcontextprotocol/clientInfo'
const BASE64_SENTINEL = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/u

export interface McpRequestProtocolContext {
  version: McpProtocolVersion
  modern: boolean
  clientCapabilities: Record<string, unknown>
  clientInfo?: McpClientInfo
  progressToken?: string | number
  logLevel?: McpLogLevel
  language?: McpRequestLanguage
  meta?: Record<string, unknown>
}

function requestMeta(payload: unknown): Record<string, unknown> | undefined {
  if (!isRecord(payload) || !isRecord(payload.params)) return undefined
  return isRecord(payload.params._meta) ? payload.params._meta : undefined
}

export function hasModernProtocolVersion(request: Request, payload?: unknown): boolean {
  return (
    request.headers.get('mcp-protocol-version') === MODERN_PROTOCOL_VERSION ||
    requestMeta(payload)?.[PROTOCOL_VERSION_META_KEY] === MODERN_PROTOCOL_VERSION
  )
}

export function errorIdForRequest(
  request: Request,
  payload?: unknown
): string | number | null | undefined {
  if (isRecord(payload) && isRequestId(payload.id)) return payload.id
  return hasModernProtocolVersion(request, payload) ? undefined : null
}

export function createErrorResponse(
  id: string | number | null | undefined,
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    ...(id === undefined ? {} : { id }),
    error: { code, message, ...(data === undefined ? {} : { data }) }
  }
}

export function resolveRequestProtocol(
  request: Request,
  payload: JsonRpcRequest,
  options: NormalizedMcpPluginOptions
): McpRequestProtocolContext {
  const meta = requestMeta(payload)
  const headerVersion = request.headers.get('mcp-protocol-version') ?? undefined
  const metaVersion = meta?.[PROTOCOL_VERSION_META_KEY]
  assertProtocolVersionEnvelope(headerVersion, metaVersion)
  const requestedVersion = metaVersion ?? headerVersion ?? options.transport.protocolVersion

  if (!isSupportedProtocolVersion(requestedVersion, options)) {
    throw new McpProtocolError(-32022, `Unsupported protocol version: ${requestedVersion}`, 400, {
      supported: options.transport.protocolVersions,
      requested: requestedVersion
    })
  }

  const language = resolveHttpRequestLanguage(
    options.core.language,
    payload.params,
    request.headers
  )
  const modern = requestedVersion === MODERN_PROTOCOL_VERSION
  if (!modern) {
    return {
      version: requestedVersion,
      modern: false,
      clientCapabilities: {},
      language,
      meta
    }
  }

  assertRoutingHeaders(request, payload)
  assertAcceptHeader(request)
  const progressToken = meta?.progressToken
  assertProgressToken(progressToken)
  const logLevel = requestLogLevel(meta?.[MCP_LOG_LEVEL_META_KEY])

  const capabilities = meta?.[CLIENT_CAPABILITIES_META_KEY]
  const clientInfo = meta?.[CLIENT_INFO_META_KEY]
  assertClientCapabilities(capabilities)
  if (clientInfo !== undefined) assertClientInfo(clientInfo)
  return {
    version: MODERN_PROTOCOL_VERSION,
    modern: true,
    clientCapabilities: capabilities,
    clientInfo,
    progressToken,
    logLevel,
    language,
    meta
  }
}

function assertProgressToken(value: unknown): asserts value is string | number | undefined {
  if (
    value === undefined ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isSafeInteger(value))
  ) {
    return
  }
  throw new McpProtocolError(-32020, 'progressToken must be a string or integer', 400)
}

// Split lists and parameters only outside quoted parameter values.
const WELL_FORMED_ACCEPT_QUOTES = /^(?:[^"]|"(?:[^"\\]|\\.)*")*$/u
const ACCEPT_MEDIA_RANGES = /(?:[^",]+|"(?:[^"\\]|\\.)*")+/gu
const ACCEPT_MEDIA_PARAMETERS = /(?:[^";]+|"(?:[^"\\]|\\.)*")+/gu
const POSITIVE_QUALITY = /^(?:1(?:\.0{0,3})?|0\.(?=[0-9]{0,2}[1-9])[0-9]{1,3})$/u

function acceptedMediaType(range: string): string | undefined {
  const [mediaType, ...parameters] = range.match(ACCEPT_MEDIA_PARAMETERS) ?? []
  const weights = parameters
    .map((parameter) => parameter.trim().toLowerCase())
    .filter((parameter) => /^q(?:\s*=|$)/u.test(parameter))
  if (weights.length > 1) return undefined
  const [weight] = weights
  if (weight !== undefined && !POSITIVE_QUALITY.test(weight.replace(/^q\s*=\s*/u, '')))
    return undefined
  return mediaType?.trim().toLowerCase()
}

function assertAcceptHeader(request: Request): void {
  const accept = request.headers.get('accept') ?? ''
  if (WELL_FORMED_ACCEPT_QUOTES.test(accept)) {
    const ranges = accept.match(ACCEPT_MEDIA_RANGES) ?? []
    const supported = new Set(ranges.map(acceptedMediaType))
    if (supported.has('application/json') && supported.has('text/event-stream')) return
  }
  throw new McpProtocolError(
    -32020,
    'Modern MCP requests must accept application/json and text/event-stream',
    400
  )
}

function assertProtocolVersionEnvelope(
  headerVersion: string | undefined,
  metaVersion: unknown
): asserts metaVersion is string | undefined {
  if (headerVersion === metaVersion) return

  const version = headerVersion ?? metaVersion
  const singleCarrier = headerVersion === undefined || metaVersion === undefined
  if (singleCarrier && typeof version === 'string' && version !== MODERN_PROTOCOL_VERSION) return
  throw new McpProtocolError(
    -32020,
    'MCP-Protocol-Version header and request _meta must match',
    400
  )
}

function assertRoutingHeaders(request: Request, payload: JsonRpcRequest): void {
  if (request.headers.get('mcp-method') !== payload.method) {
    throw new McpProtocolError(-32020, 'Mcp-Method header must match the JSON-RPC method', 400)
  }

  const expectedName = requestTargetName(payload)
  const headerName = request.headers.get('mcp-name')
  if (headerName === null && allowsMissingTargetName(payload.method)) return
  const decodedName = headerName === null ? null : decodeMcpHeaderValue(headerName, 'Mcp-Name')
  if (expectedName !== undefined && decodedName !== expectedName) {
    throw new McpProtocolError(-32020, 'Mcp-Name header must match the request target', 400)
  }
  if (expectedName === undefined && headerName !== null) {
    throw new McpProtocolError(-32020, 'Mcp-Name is not valid for this method', 400)
  }
}

function isSupportedProtocolVersion(
  version: string,
  options: NormalizedMcpPluginOptions
): version is McpProtocolVersion {
  return options.transport.protocolVersions.includes(version as McpProtocolVersion)
}

export function serverDiscoverResult(options: NormalizedMcpPluginOptions) {
  return {
    resultType: 'complete',
    supportedVersions: options.transport.protocolVersions,
    _meta: {
      'io.modelcontextprotocol/serverInfo': {
        name: options.server.name,
        version: options.server.version,
        title: options.server.title,
        description: options.server.description
      }
    },
    instructions: options.server.instructions
  }
}

export function decodeMcpHeaderValue(value: string, headerName: string): string {
  if (
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0)
      return (code < 0x20 && code !== 0x09) || code === 0x7f
    })
  ) {
    throw new McpProtocolError(-32020, `${headerName} contains invalid characters`, 400)
  }
  if (!(value.startsWith('=?base64?') && value.endsWith('?='))) return value

  const match = BASE64_SENTINEL.exec(value)
  if (!match) {
    throw new McpProtocolError(-32020, `${headerName} contains malformed base64`, 400)
  }
  const encoded = match[1] ?? ''
  if (encoded.length % 4 !== 0) {
    throw new McpProtocolError(-32020, `${headerName} contains malformed base64`, 400)
  }
  const decoded = Buffer.from(encoded, 'base64')
  if (decoded.toString('base64') !== encoded) {
    throw new McpProtocolError(-32020, `${headerName} contains malformed base64`, 400)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(decoded)
  } catch {
    throw new McpProtocolError(-32020, `${headerName} contains malformed base64`, 400)
  }
}
