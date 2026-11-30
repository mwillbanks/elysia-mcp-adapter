import { DEFAULT_PROTOCOL_VERSION } from '../../constants.js'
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
  const encodedInlineBytes = 4 * Math.ceil(maxInlineBytes / 3)
  const maxRequestBytes =
    files.maxRequestBytes ?? Math.min(Number.MAX_SAFE_INTEGER, encodedInlineBytes + 1_048_576)
  if (!Number.isSafeInteger(maxRequestBytes) || maxRequestBytes <= 0) {
    throw new TypeError('Files maxRequestBytes must be a positive safe integer')
  }

  assertInlineRequestBudget(maxRequestBytes, maxInlineBytes, encodedInlineBytes)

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

function assertInlineRequestBudget(
  maxRequestBytes: number,
  maxInlineBytes: number,
  encodedInlineBytes: number
): void {
  if (!maxInlineBytes) return
  // A root FileInput in a minimal tools/call sets the lower bound on JSON overhead.
  const envelope = JSON.stringify({
    jsonrpc: '2.0',
    id: 0,
    method: 'tools/call',
    params: {
      name: 'a',
      arguments: { id: 'a', mimeType: 'a/b', size: maxInlineBytes, data: '' },
      _meta: {
        'io.modelcontextprotocol/protocolVersion': DEFAULT_PROTOCOL_VERSION,
        'io.modelcontextprotocol/clientCapabilities': {}
      }
    }
  })
  if (maxRequestBytes < encodedInlineBytes + Buffer.byteLength(envelope)) {
    throw new TypeError('Files maxRequestBytes must fit the base64 inline limit and JSON body')
  }
}
