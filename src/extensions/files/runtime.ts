import { randomBytes } from 'node:crypto'
import { isRecord } from '../../internal.js'
import { validateJsonSchema } from '../../schema/validate.js'
import {
  assertInputRequiredPayload,
  parseInputResponses,
  isInputRequiredResult
} from '../../transport/core.js'
import { McpProtocolError } from '../../transport/protocol-error.js'
import { requestBinding } from '../../transport/signed-envelope-codec.js'
import type {
  McpInputRequiredResult,
  McpInvocationContext,
  McpToolDefinition
} from '../../types.js'
import type { NormalizedMcpFilesOptions } from './options.js'
import { acceptedType, decodeInline, hasFileSchema, readFileArguments } from './schema.js'
import { fileCapabilities, sanitizeFileDownloads, validUploadTarget } from './targets.js'
import {
  MCP_FILES_EXTENSION_ID,
  type McpFileContinuation,
  type McpFileDescriptor,
  type McpFileDigest,
  type McpFileInput,
  type McpFileTransferContext,
  type McpFileUploadRequest,
  type McpFileUploadResult,
  type McpFileUploadTarget,
  type McpInspectedFileType
} from './types.js'

const PREFIX = 'mcp-file.'
const managedResults = new WeakMap<object, 'upload' | 'input'>()

export function isManagedFileResult(result: object): boolean {
  return managedResults.has(result)
}

export function canDiscoverFileTool(
  tool: McpToolDefinition,
  modern: boolean,
  files: NormalizedMcpFilesOptions | undefined,
  capabilities: Record<string, unknown>
): boolean {
  const peer = modern && files ? fileCapabilities(capabilities) : undefined
  if (tool.fileDownloads === 'required' && !peer?.download) return false
  return !hasFileSchema(tool.inputSchema) || peer !== undefined
}

export function fileDiscoverySettings(files: NormalizedMcpFilesOptions): Record<string, unknown> {
  return {
    ...(files.upload && { upload: {} }),
    ...(files.maxInlineBytes > 0 && { maxInlineBytes: files.maxInlineBytes })
  }
}

interface Continuation {
  token: string
  state: McpFileContinuation
}

function invalidContinuation(): never {
  throw new McpProtocolError(-32602, 'Invalid file continuation')
}

export async function loadFileContinuation(
  files: NormalizedMcpFilesOptions | undefined,
  params: Record<string, unknown>,
  principal: string | undefined,
  capabilities: Record<string, unknown>,
  request: Request
): Promise<Continuation | undefined> {
  const token = params.requestState
  if (!files?.upload || typeof token !== 'string' || !token.startsWith(PREFIX)) return undefined
  if (!/^mcp-file\.[A-Za-z0-9_-]{32}$/u.test(token)) return invalidContinuation()
  const state = await loadState(files.upload.continuations, token)
  if (
    !state ||
    state.expiresAt <= Date.now() ||
    state.binding !== binding(params, principal, capabilities, request)
  ) {
    return invalidContinuation()
  }
  return { token, state }
}

async function loadState(
  store: NonNullable<NormalizedMcpFilesOptions['upload']>['continuations'],
  token: string
): Promise<McpFileContinuation | undefined> {
  try {
    return await store.read(token)
  } catch {
    throw new McpProtocolError(-32603, 'File continuation storage is unavailable', 500)
  }
}

function binding(
  params: Record<string, unknown>,
  principal: string | undefined,
  capabilities: Record<string, unknown>,
  request: Request
): string {
  const { origin, pathname } = new URL(request.url)
  return requestBinding('tools/call', {
    tool: params.name,
    arguments: params.arguments ?? {},
    principal,
    endpoint: origin + pathname,
    files: fileCapabilities(capabilities)
  })
}

export function fileInputResponses(params: Record<string, unknown>, resume: Continuation) {
  const incoming = parseInputResponses(params)
  if (resume.state.phase === 'upload' && incoming !== undefined) return invalidContinuation()
  return { ...resume.state.inputResponses, ...incoming }
}

interface FileCall {
  files: NormalizedMcpFilesOptions | undefined
  tool: McpToolDefinition
  params: Record<string, unknown>
  invocation: McpInvocationContext
  principal: string | undefined
  resume: Continuation | undefined
  invoke: () => unknown | Promise<unknown>
}

export async function runFileCall(call: FileCall): Promise<unknown> {
  const { files, tool, invocation, invoke } = call
  const peer = fileCapabilities(invocation.clientCapabilities)
  const canDownload = files !== undefined && peer?.download === true
  if (tool.fileDownloads === 'required' && !canDownload) {
    if (!files) return fileFailure('Downloads require the Files extension')
    throw missingCapability('download')
  }

  const result =
    hasFileSchema(tool.inputSchema) || call.resume
      ? await runMarkedFileCall(call, peer?.upload === true)
      : await invoke()
  // Only adapter-issued upload requests may carry targets past download sanitization.
  if (isRecord(result) && managedResults.get(result) === 'upload') return result
  const output = sanitizeFileDownloads(result, canDownload, invocation.request)
  if (
    output !== result &&
    !canDownload &&
    isRecord(output) &&
    isRecord(result) &&
    isManagedFileResult(result)
  ) {
    managedResults.set(output, 'input')
  }
  return output
}

async function runMarkedFileCall(call: FileCall, canUpload: boolean): Promise<unknown> {
  const { files, tool, params, invocation, resume, invoke } = call
  if (!files) return fileFailure('File arguments require the Files extension')
  const args = params.arguments ?? {}
  if (!validateJsonSchema(tool.inputSchema, args).ok)
    return fileFailure('Invalid file tool arguments')

  let prepared
  try {
    prepared = await prepareFiles(files, tool, args)
  } catch {
    return fileFailure('Invalid file arguments')
  }
  if (prepared.pending.length > 0) {
    return runStagedFileCall(call, args, files.upload, prepared, canUpload)
  }
  if (resume) return invalidContinuation()
  invocation.files = { inline: prepared.inline, uploads: new Map() }
  return invoke()
}

async function runStagedFileCall(
  call: FileCall,
  args: unknown,
  upload: UploadOptions | undefined,
  { inline, pending }: Awaited<ReturnType<typeof prepareFiles>>,
  canUpload: boolean
): Promise<unknown> {
  if (!upload) return fileFailure('The server does not accept out-of-band files')
  if (!canUpload) throw missingCapability('upload')
  const { tool, params, principal, invocation, resume, invoke } = call
  const expiresAt = resume?.state.expiresAt ?? Date.now() + upload.ttlMs
  const context = { tool: tool.name, arguments: args, invocation, expiresAt }
  const requestBinding = binding(
    params,
    principal,
    invocation.clientCapabilities ?? {},
    invocation.request
  )
  if (!resume) return issueUpload(upload, pending, context, requestBinding)
  const references = await confirmUpload(upload, pending, context, resume)
  if (!references) return fileFailure('The server could not confirm or finalize the upload')
  invocation.files = { inline, uploads: new Map(Object.entries(references)) }
  const result = await invoke()
  if (!isInputRequiredResult(result)) return result
  return persistFileInputRequest(upload, result, invocation, {
    binding: requestBinding,
    expiresAt,
    references
  })
}

async function persistFileInputRequest(
  upload: UploadOptions,
  result: McpInputRequiredResult,
  invocation: McpInvocationContext,
  continuation: Pick<McpFileContinuation, 'binding' | 'expiresAt' | 'references'>
) {
  assertInputRequiredPayload(result, invocation.clientCapabilities)
  const token = await saveState(upload, {
    ...continuation,
    phase: 'input',
    handlerState: result.requestState,
    inputResponses: invocation.inputResponses
  })
  if (continuation.expiresAt <= Date.now()) return fileFailure('The file continuation expired')
  const output = { ...result, requestState: token }
  managedResults.set(output, 'input')
  return output
}

async function prepareFiles(
  files: NormalizedMcpFilesOptions,
  tool: McpToolDefinition,
  args: unknown
) {
  const inline = new Map<string, Uint8Array>()
  const pending: McpFileUploadRequest[] = []
  let size = 0
  for (const { file, descriptors } of readFileArguments(tool.inputSchema, args)) {
    const { data, ...metadata } = file
    const upload = { file: metadata, descriptors }
    if (!descriptors.every((descriptor) => acceptsMetadata(descriptor, file))) throw new Error()
    if (file.size > 0 && data === undefined) {
      pending.push(upload)
      continue
    }
    size += file.size
    if (size > files.maxInlineBytes) throw new Error()
    const bytes = decodeInline(file)
    await inspectInline(files, upload, bytes)
    inline.set(file.id, bytes)
  }
  return { inline, pending }
}

function acceptsMetadata(descriptor: McpFileDescriptor, file: McpFileInput): boolean {
  return (
    (descriptor.maxSize === undefined || file.size <= descriptor.maxSize) &&
    acceptedType(descriptor.accept, file.mimeType, file.name)
  )
}

async function inspectInline(
  files: NormalizedMcpFilesOptions,
  upload: McpFileUploadRequest,
  bytes: Uint8Array
): Promise<void> {
  const restrictions = typeRestrictions(upload)
  if (bytes.length === 0 || restrictions.length === 0) return
  const actual = await files.inspectInline?.(bytes, upload)
  if (!actual || !matchesContentType(restrictions, actual)) throw new Error()
}

function typeRestrictions(upload: McpFileUploadRequest): (readonly string[])[] {
  return upload.descriptors.flatMap(({ accept }) => (accept?.length ? [accept] : []))
}

function matchesContentType(
  restrictions: readonly (readonly string[])[],
  actual: McpInspectedFileType
): boolean {
  return restrictions.every((accept) => acceptedType(accept, actual.mimeType, actual.extension))
}

type UploadOptions = NonNullable<NormalizedMcpFilesOptions['upload']>

async function issueUpload(
  options: UploadOptions,
  pending: McpFileUploadRequest[],
  context: McpFileTransferContext,
  binding: string
): Promise<McpFileUploadResult | ReturnType<typeof fileFailure>> {
  const staged = await stageUpload(options, pending, context)
  if ('isError' in staged) return staged
  const { references, uploads } = staged
  if (context.expiresAt <= Date.now()) return fileFailure('The server could not issue file uploads')
  const requestState = await saveState(options, {
    binding,
    expiresAt: context.expiresAt,
    references: Object.fromEntries(references),
    phase: 'upload',
    handlerState: context.invocation.requestState,
    inputResponses: context.invocation.inputResponses
  })
  if (!activeUploadTargets(uploads, context)) {
    return fileFailure('The server could not issue file uploads')
  }
  const output: McpFileUploadResult = {
    resultType: 'input_required',
    requestState,
    _meta: { [MCP_FILES_EXTENSION_ID]: { uploads } }
  }
  managedResults.set(output, 'upload')
  return output
}

async function stageUpload(
  options: UploadOptions,
  pending: McpFileUploadRequest[],
  context: McpFileTransferContext
) {
  const references = new Map<string, string>()
  const uploads: McpFileUploadTarget[] = []
  try {
    if (!(await options.provider.authorize(pending, context)))
      return fileFailure('File upload denied')
    const staged = await options.provider.issue(pending, context)
    const expected = new Set(pending.map(({ file }) => file.id))
    for (const { reference, target } of staged) {
      if (
        !reference ||
        !expected.delete(target.fileId) ||
        !validUploadTarget(target, context.invocation.request, context.expiresAt, Date.now())
      ) {
        return fileFailure('The server could not issue file uploads')
      }
      references.set(target.fileId, reference)
      uploads.push(target)
    }
    if (expected.size !== 0) return fileFailure('The server could not issue file uploads')
    return { references, uploads }
  } catch {
    return fileFailure('The server could not issue file uploads')
  }
}

function activeUploadTargets(
  uploads: readonly McpFileUploadTarget[],
  { expiresAt, invocation }: McpFileTransferContext
): boolean {
  const now = Date.now()
  return (
    expiresAt > now &&
    uploads.every((target) => validUploadTarget(target, invocation.request, expiresAt, now))
  )
}

async function confirmUpload(
  options: UploadOptions,
  pending: McpFileUploadRequest[],
  context: McpFileTransferContext,
  resume: Continuation
): Promise<Readonly<Record<string, string>> | undefined> {
  const { references, phase } = resume.state
  if (!(await verifyStagedFiles(options, pending, context, resume.state))) return undefined
  context.invocation.signal?.throwIfAborted()
  if (context.expiresAt <= Date.now() || !(await consumeState(options, resume.token))) {
    return invalidContinuation()
  }
  try {
    if (phase === 'upload') await options.provider.finalize(Object.values(references), context)
    return references
  } catch {
    return undefined
  }
}

async function verifyStagedFiles(
  options: UploadOptions,
  pending: McpFileUploadRequest[],
  context: McpFileTransferContext,
  state: McpFileContinuation
): Promise<boolean> {
  try {
    if (!(await options.provider.authorize(pending, context))) return false
    if (state.phase === 'input') return true
    for (const upload of pending) {
      if (!(await confirmFile(options, upload, context, state.references))) return false
    }
    return true
  } catch {
    return false
  }
}

async function confirmFile(
  options: UploadOptions,
  upload: McpFileUploadRequest,
  context: McpFileTransferContext,
  references: Readonly<Record<string, string>>
): Promise<boolean> {
  const { file } = upload
  const reference = Object.hasOwn(references, file.id) ? references[file.id] : undefined
  if (!reference) return false
  const proof = await options.provider.confirm(reference, upload, context)
  if (!proof || proof.size !== file.size) return false
  if (file.digest && !equalDigest(file.digest, proof.digest)) return false
  return matchesContentType(typeRestrictions(upload), proof)
}

function equalDigest(expected: McpFileDigest, actual: McpFileDigest | undefined): boolean {
  return actual?.algorithm === expected.algorithm && actual.value === expected.value
}

async function consumeState(options: UploadOptions, token: string): Promise<boolean> {
  try {
    return await options.continuations.consume(token)
  } catch {
    throw new McpProtocolError(-32603, 'File continuation storage is unavailable', 500)
  }
}

async function saveState(options: UploadOptions, state: McpFileContinuation): Promise<string> {
  if (state.expiresAt <= Date.now()) return invalidContinuation()
  const token = PREFIX + randomBytes(24).toString('base64url')
  try {
    await options.continuations.save(token, state)
    return token
  } catch {
    throw new McpProtocolError(-32603, 'File continuation storage is unavailable', 500)
  }
}

function missingCapability(mode: 'upload' | 'download'): McpProtocolError {
  return new McpProtocolError(-32021, `Client file ${mode} capability is required`, 400, {
    requiredCapabilities: { extensions: { [MCP_FILES_EXTENSION_ID]: { [mode]: {} } } }
  })
}

function fileFailure(text: string) {
  return { content: [{ type: 'text', text }], isError: true as const }
}
