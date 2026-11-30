import { isRecord } from '../../internal.js'
import { MCP_FILES_EXTENSION_ID } from './types.js'
import { isDigest, isMediaType, isSize } from './schema.js'

const TARGET_KEYS = 'url path credentials expiresAt headers _meta'
const UPLOAD_KEYS = new Set(`${TARGET_KEYS} fileId method form`.split(' '))
const DOWNLOAD_KEYS = new Set(`${TARGET_KEYS} name mimeType size digest`.split(' '))
const FORBIDDEN_TRANSFER_HEADERS = new Set(
  'accept-charset accept-encoding access-control-request-headers access-control-request-method authorization connection content-length cookie cookie2 date dnt expect host keep-alive origin referer set-cookie te trailer transfer-encoding upgrade via'.split(
    ' '
  )
)
const ROUTING_HEADERS = new Set(
  'forwarded x-original-url x-rewrite-url x-http-method-override x-http-method x-method-override'.split(
    ' '
  )
)
const METHOD_HEADERS = new Set(['x-http-method', 'x-http-method-override', 'x-method-override'])
const FORM_HEADERS = new Set(
  'content-type content-encoding content-range content-digest repr-digest'.split(' ')
)

export function fileCapabilities(capabilities: Record<string, unknown> | undefined) {
  const extensions = capabilities?.extensions
  const value = isRecord(extensions) ? extensions[MCP_FILES_EXTENSION_ID] : undefined
  if (!isRecord(value) || value.revision !== undefined) return undefined
  if (value.upload !== undefined && !isRecord(value.upload)) return undefined
  if (value.download !== undefined && !isRecord(value.download)) return undefined
  return { upload: value.upload !== undefined, download: value.download !== undefined }
}

function validTransferTarget(
  input: unknown,
  request: Request,
  allowed: ReadonlySet<string>,
  now?: number
): input is Record<string, unknown> {
  if (!isRecord(input) || !onlyKeys(input, allowed)) return false
  const { url, path, credentials, headers, expiresAt, _meta } = input
  if (!validTargetOptions(credentials, expiresAt, _meta, now)) return false
  if (
    headers !== undefined &&
    !validHeaders(headers, path !== undefined || credentials === 'include')
  )
    return false
  const endpoint = new URL(request.url)
  if (path !== undefined) return url === undefined && validPathTarget(path, endpoint)
  return validUrlTarget(url, endpoint, credentials === 'include')
}

function validTargetOptions(
  credentials: unknown,
  expiresAt: unknown,
  meta: unknown,
  now = -Infinity
): boolean {
  return (
    (credentials === 'include' || credentials === 'omit') &&
    (expiresAt === undefined || (expiration(expiresAt) ?? -Infinity) > now) &&
    (meta === undefined || isRecord(meta))
  )
}

function validPathTarget(value: unknown, endpoint: URL): boolean {
  return (
    typeof value === 'string' &&
    (endpoint.protocol === 'https:' || isHttpLoopback(endpoint)) &&
    validPath(value)
  )
}

function validUrlTarget(value: unknown, endpoint: URL, sameOrigin: boolean): boolean {
  if (typeof value !== 'string') return false
  const target = URL.parse(value)
  return (
    target !== null &&
    target.protocol === 'https:' &&
    !target.username &&
    !target.password &&
    !target.hash &&
    (!sameOrigin || target.origin === endpoint.origin)
  )
}

function isHttpLoopback(url: URL): boolean {
  return (
    url.protocol === 'http:' &&
    (url.hostname === 'localhost' ||
      url.hostname === '[::1]' ||
      /^127\.\d+\.\d+\.\d+$/u.test(url.hostname))
  )
}

function validPath(path: string): boolean {
  return (
    /^(?:\/[A-Za-z0-9_~.-]+)+$/u.test(path) &&
    path.split('/').every((segment) => segment !== '.' && segment !== '..')
  )
}

function validHeaders(value: unknown, routeBound: boolean): boolean {
  if (!isRecord(value)) return false
  const normalized = new Set<string>()
  return Object.entries(value).every(([key, header]) => {
    const name = key.toLowerCase()
    if (
      typeof header !== 'string' ||
      normalized.has(name) ||
      forbiddenHeader(name, header, routeBound)
    )
      return false
    normalized.add(name)
    try {
      new Headers([[key, header]])
      return true
    } catch {
      return false
    }
  })
}

function forbiddenHeader(name: string, value: string, routeBound: boolean): boolean {
  if (FORBIDDEN_TRANSFER_HEADERS.has(name) || name.startsWith('proxy-') || name.startsWith('sec-'))
    return true
  if (METHOD_HEADERS.has(name) && /(?:^|,)\s*(?:connect|trace|track)\s*(?:,|$)/iu.test(value))
    return true
  return routeBound && (ROUTING_HEADERS.has(name) || name.startsWith('x-forwarded-'))
}

function expiration(value: unknown): number | undefined {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)
  ) {
    return undefined
  }
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

export function validUploadTarget(
  value: unknown,
  request: Request,
  expiresAt: number,
  now: number
): boolean {
  if (!validTransferTarget(value, request, UPLOAD_KEYS)) return false
  const expiry = expiration(value.expiresAt)
  if (expiry === undefined || expiry > expiresAt || expiry <= now) return false
  if (value.method !== undefined && value.method !== 'PUT' && value.method !== 'POST') return false
  if (value.form === undefined) return true
  if (value.method !== 'POST') return false
  if (
    isRecord(value.headers) &&
    Object.keys(value.headers).some((name) => FORM_HEADERS.has(name.toLowerCase()))
  )
    return false
  return validForm(value.form)
}

function validForm(form: unknown): boolean {
  if (!isRecord(form) || !onlyKeys(form, new Set(['fileField', 'fields']))) return false
  const { fileField, fields } = form
  const keys = new Set(['name', 'value'])
  return (
    validFormName(fileField) &&
    Array.isArray(fields) &&
    fields.every(
      (field) =>
        isRecord(field) &&
        onlyKeys(field, keys) &&
        validFormName(field.name) &&
        field.name !== fileField &&
        typeof field.value === 'string' &&
        !/[\r\n\u0000]/u.test(field.value)
    )
  )
}

function validFormName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !/["\\\u0000-\u001f\u007f]/u.test(value)
}

function onlyKeys(input: Record<string, unknown>, keys: ReadonlySet<string>): boolean {
  return Object.keys(input).every((key) => keys.has(key))
}

export function sanitizeFileDownloads(
  result: unknown,
  allowed: boolean,
  request: Request
): unknown {
  if (!isRecord(result) || !isRecord(result._meta) || !(MCP_FILES_EXTENSION_ID in result._meta)) {
    return result
  }
  const { [MCP_FILES_EXTENSION_ID]: files, ...meta } = result._meta
  if (!allowed) return { ...result, _meta: meta }
  const now = Date.now()
  if (
    !isRecord(files) ||
    !Array.isArray(files.downloads) ||
    files.downloads.length === 0 ||
    !files.downloads.every((target: unknown) => validDownloadTarget(target, request, now)) ||
    !Array.isArray(result.content) ||
    result.content.length === 0
  ) {
    return {
      content: [{ type: 'text', text: 'The tool did not return a valid file download' }],
      isError: true
    }
  }
  return result
}

function validDownloadTarget(value: unknown, request: Request, now: number): boolean {
  return (
    validTransferTarget(value, request, DOWNLOAD_KEYS, now) &&
    (value.name === undefined || typeof value.name === 'string') &&
    isMediaType(value.mimeType) &&
    isSize(value.size) &&
    (value.digest === undefined || isDigest(value.digest))
  )
}
