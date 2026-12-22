import type { McpFileUploadOptions } from './options.js'
import type { McpInputResponses, McpInvocationContext } from '../../types.js'
import { MCP_EXTENSION_SUPPORT } from '../manifest.js'

export const MCP_FILES_EXTENSION_ID = 'io.modelcontextprotocol/files'
export const MCP_FILES_REVISION = MCP_EXTENSION_SUPPORT.files.current

export interface McpFileDigest {
  algorithm: 'sha-256'
  /** The SHA-256 digest in unpadded base64url. */
  value: string
}

export interface McpFileInput {
  id: string
  name?: string
  mimeType: string
  size: number
  digest?: McpFileDigest
  /** Inline bytes encoded as standard RFC 4648 base64. */
  data?: string
}

export interface McpFileDescriptor {
  accept?: readonly string[]
  maxSize?: number
}

export type McpFileTransferTarget = (
  { url: string; path?: never } | { path: string; url?: never }
) & {
  credentials: 'omit' | 'include'
  expiresAt?: string
  headers?: Record<string, string>
  _meta?: Record<string, unknown>
}

export type McpFileUploadTarget = McpFileTransferTarget & {
  fileId: string
  expiresAt: string
} & (
    | { method?: 'PUT'; form?: never }
    | {
        method: 'POST'
        form?: { fields: Array<{ name: string; value: string }>; fileField: string }
      }
  )

export type McpFileDownloadTarget = McpFileTransferTarget & {
  name?: string
  mimeType: string
  size: number
  digest?: McpFileDigest
}

export interface McpFileUploadResult {
  resultType: 'input_required'
  _meta: { [MCP_FILES_EXTENSION_ID]: { uploads: McpFileUploadTarget[] } }
  requestState: string
}

export interface McpFileUploadRequest {
  file: Omit<McpFileInput, 'data'>
  descriptors: readonly McpFileDescriptor[]
}

export interface McpStagedUpload {
  reference: string
  target: McpFileUploadTarget
}

export interface McpInspectedFileType {
  mimeType?: string
  /** A dot-prefixed extension identified from the bytes. */
  extension?: string
}

export interface McpConfirmedUpload extends McpInspectedFileType {
  size: number
  digest?: McpFileDigest
}

export interface McpResolvedFiles {
  readonly inline: ReadonlyMap<string, Uint8Array>
  readonly uploads: ReadonlyMap<string, string>
}

export interface McpFileTransferContext {
  tool: string
  arguments: unknown
  invocation: McpInvocationContext
  expiresAt: number
}

export interface McpFileUploadProvider {
  /** Authorize destination and quota before issuing any targets. */
  authorize(
    files: readonly McpFileUploadRequest[],
    context: McpFileTransferContext
  ): boolean | Promise<boolean>
  /** Create staged, size-constrained targets whose authorization expires by context.expiresAt. */
  issue(
    files: readonly McpFileUploadRequest[],
    context: McpFileTransferContext
  ): readonly McpStagedUpload[] | Promise<readonly McpStagedUpload[]>
  /** Verify completed bytes and return measurements from an immutable copy. */
  confirm(
    reference: string,
    file: McpFileUploadRequest,
    context: McpFileTransferContext
  ): McpConfirmedUpload | undefined | Promise<McpConfirmedUpload | undefined>
  /** Finalize the confirmed batch or clean up partial finalization on failure. Keep confirmed references until expiry. */
  finalize(references: readonly string[], context: McpFileTransferContext): void | Promise<void>
}

export interface McpFileContinuation {
  binding: string
  expiresAt: number
  references: Readonly<Record<string, string>>
  phase: 'upload' | 'input'
  handlerState?: string
  inputResponses?: McpInputResponses
}

export interface McpFileContinuationStore {
  /** Store state in shared, access-controlled storage with expiry. */
  save(token: string, continuation: McpFileContinuation): void | Promise<void>
  /** Return state only while the token is unconsumed. */
  read(token: string): McpFileContinuation | undefined | Promise<McpFileContinuation | undefined>
  /** Atomically accept this token once across instances. Retain consumption until expiry. */
  consume(token: string): boolean | Promise<boolean>
}

export interface McpFilesOptions {
  version?: typeof MCP_FILES_REVISION | 'current'
  maxInlineBytes?: number
  /** Maximum encoded MCP POST body size. */
  maxRequestBytes?: number
  upload?: McpFileUploadOptions
  /** Inspect inline bytes when a tool restricts their type. */
  inspectInline?: (
    bytes: Uint8Array,
    file: McpFileUploadRequest
  ) => McpInspectedFileType | undefined | Promise<McpInspectedFileType | undefined>
}
