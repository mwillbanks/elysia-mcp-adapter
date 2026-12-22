import { assertTrustResultMetadata } from '../extensions/annotations/index.js'
import { applyAnnotationSchemes } from '../extensions/annotations/schemes.js'
import { isManagedFileResult } from '../extensions/files/runtime.js'
import {
  reportInputRequestNotices,
  reportToolAnnotationNotices
} from '../extensions/specification-notices.js'
import { isRecord } from '../internal.js'
import type {
  McpInputRequiredResult,
  McpInvocationContext,
  NormalizedMcpPluginOptions
} from '../types.js'
import {
  cachePolicy,
  isInputRequiredResult,
  modernResultMeta,
  prepareInputRequiredResult
} from './core.js'
import { localizeLanguageResult } from './language-response.js'
import type { McpRequestProtocolContext } from './protocol.js'
import { taskResultInputRequests } from './task-input-requests.js'

export interface ResultSerializationRuntime {
  error: (code: number, message: string) => Error
}

const CACHEABLE_METHODS = new Set([
  'server/discover',
  'tools/list',
  'resources/list',
  'resources/templates/list',
  'resources/read',
  'prompts/list'
])

function assertLegacyResult(
  result: Record<string, unknown>,
  runtime: ResultSerializationRuntime
): Record<string, unknown> {
  if (isInputRequiredResult(result)) {
    throw runtime.error(-32603, 'Input-required results require MCP 2026-07-28')
  }
  return result
}

function modernMetadata(
  result: Record<string, unknown>,
  options: NormalizedMcpPluginOptions
): Record<string, unknown> {
  return {
    ...result,
    resultType:
      result.resultType === 'task' || isManagedFileResult(result) ? result.resultType : 'complete',
    _meta: {
      ...modernResultMeta(options),
      ...(isRecord(result._meta) ? result._meta : {})
    }
  }
}

function inputRequiredMetadata(
  result: McpInputRequiredResult,
  options: NormalizedMcpPluginOptions
): Record<string, unknown> {
  return {
    ...result,
    _meta: { ...modernResultMeta(options), ...(result._meta ?? {}) }
  }
}

function variesByExtension(method: string, { extensions }: NormalizedMcpPluginOptions): boolean {
  if (method === 'resources/read') return !!extensions.dataLabels
  if (method === 'tools/list' && extensions.files) return true
  return method.endsWith('/list') && !!extensions.primitiveAnnotations
}

async function addCachePolicy(
  method: string,
  result: Record<string, unknown>,
  params: Record<string, unknown>,
  context: McpInvocationContext,
  options: NormalizedMcpPluginOptions
): Promise<Record<string, unknown>> {
  if (!CACHEABLE_METHODS.has(method)) return result
  if (variesByExtension(method, options)) {
    return { ...result, ttlMs: 0, cacheScope: 'private' }
  }
  if (params.inputResponses !== undefined || params.requestState !== undefined) return result
  return { ...result, ...(await cachePolicy(method, context, options)) }
}

async function serializeModernResult(
  method: string,
  result: Record<string, unknown>,
  params: Record<string, unknown>,
  context: McpInvocationContext,
  options: NormalizedMcpPluginOptions
): Promise<Record<string, unknown>> {
  const prepared = prepareInputRequiredResult(
    result,
    method,
    params,
    context,
    options,
    !isManagedFileResult(result)
  )
  if (isInputRequiredResult(prepared)) return inputRequiredMetadata(prepared, options)
  return addCachePolicy(method, modernMetadata(result, options), params, context, options)
}

export async function serializeProtocolResult(
  method: string,
  result: unknown,
  protocol: McpRequestProtocolContext,
  params: Record<string, unknown>,
  context: McpInvocationContext,
  options: NormalizedMcpPluginOptions,
  runtime: ResultSerializationRuntime
): Promise<unknown> {
  if (!isRecord(result)) return result
  if (method === 'tools/call') assertTrustResultMetadata(result._meta)
  const pendingTaskInputs = protocol.modern ? taskResultInputRequests(method, result) : undefined
  const serialized = protocol.modern
    ? await serializeModernResult(method, result, params, context, options)
    : assertLegacyResult(result, runtime)
  const inputRequests = isInputRequiredResult(serialized)
    ? serialized.inputRequests
    : pendingTaskInputs
  const reportNotice = options.diagnostics.reportSpecificationNotice
  reportInputRequestNotices(reportNotice, inputRequests)
  reportToolAnnotationNotices(reportNotice, method, serialized)
  const annotated = applyAnnotationSchemes(
    method,
    serialized,
    options.extensions,
    protocol.clientCapabilities.extensions
  )
  return localizeLanguageResult(
    method,
    annotated,
    protocol.language,
    options.core.language,
    pendingTaskInputs !== undefined
  )
}
