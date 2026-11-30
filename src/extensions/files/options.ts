import {
  assertNonNegativeInteger,
  assertPositiveInteger,
  assertTimerDelay,
  MAX_TIMER_DELAY_MS
} from '../../options/validation.js'
import {
  MCP_FILES_REVISION,
  type McpFileContinuationStore,
  type McpFilesOptions,
  type McpFileUploadProvider
} from './types.js'

const DEFAULT_UPLOAD_TTL_MS = 5 * 60_000

export interface McpFileUploadOptions {
  provider: McpFileUploadProvider
  continuations: McpFileContinuationStore
  ttlMs?: number
}

export interface NormalizedMcpFilesOptions extends McpFilesOptions {
  version: typeof MCP_FILES_REVISION
  maxInlineBytes: number
  maxRequestBytes: number
  upload?: McpFileUploadOptions & { ttlMs: number }
}

export function normalizeFiles(
  files: McpFilesOptions | undefined
): NormalizedMcpFilesOptions | undefined {
  if (!files) return undefined
  if (
    files.version !== undefined &&
    files.version !== 'current' &&
    files.version !== MCP_FILES_REVISION
  ) {
    throw new TypeError('Files require the current reviewed draft revision')
  }

  const maxInlineBytes = files.maxInlineBytes ?? 0
  assertNonNegativeInteger(maxInlineBytes, 'Files maxInlineBytes')
  const maxRequestBytes =
    files.maxRequestBytes ??
    Math.min(Number.MAX_SAFE_INTEGER, 4 * Math.ceil(maxInlineBytes / 3) + 1_048_576)
  if (!Number.isSafeInteger(maxRequestBytes) || maxRequestBytes <= 0) {
    throw new TypeError('Files maxRequestBytes must be a positive safe integer')
  }

  const upload = files.upload
  if (upload) {
    assertPositiveInteger(upload.ttlMs, 'Files upload ttlMs')
    assertTimerDelay(upload.ttlMs, 'Files upload ttlMs', MAX_TIMER_DELAY_MS)
    if (!upload.provider || !upload.continuations) {
      throw new TypeError('Files upload requires a provider and shared continuation storage')
    }
  }
  return {
    ...files,
    version: MCP_FILES_REVISION,
    maxInlineBytes,
    maxRequestBytes,
    upload: upload && { ...upload, ttlMs: upload.ttlMs ?? DEFAULT_UPLOAD_TTL_MS }
  }
}
