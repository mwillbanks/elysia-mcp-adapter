import { isRecord, isJsonValue } from '../../internal.js'
import type { McpExtensionOptions } from '../../types.js'
import {
  MCP_DATA_LABELS_ID,
  MCP_PRIMITIVE_ANNOTATIONS_ID,
  type McpAnnotationSchemes
} from './types.js'

const schemeId = /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/u

export function normalizeSchemes<T extends McpAnnotationSchemes>(options?: T): T | undefined {
  if (options === undefined) return
  const { schemes } = options
  if (
    !Array.isArray(schemes) ||
    !schemes.every((id) => typeof id === 'string' && schemeId.test(id)) ||
    new Set(schemes).size !== schemes.length
  )
    throw new TypeError('Annotation schemes must be unique scheme identifiers')
  return { ...options, schemes: [...schemes] }
}

function negotiate(configured: McpAnnotationSchemes, extensions: unknown, id: string): Set<string> {
  const capability = isRecord(extensions) ? extensions[id] : undefined
  const requested = isRecord(capability) ? capability.schemes : undefined
  return new Set(
    configured.schemes.filter((key) => Array.isArray(requested) && requested.includes(key))
  )
}

function selectSchemes(value: unknown, allowed: Set<string>) {
  if (
    !isRecord(value) ||
    !isJsonValue(value) ||
    !Object.keys(value).every((id) => schemeId.test(id))
  ) {
    throw new TypeError('Invalid annotation scheme map')
  }
  return Object.fromEntries(Object.entries(value).filter(([key]) => allowed.has(key)))
}

function labelItem(item: unknown, allowed: Set<string>): unknown {
  if (!isRecord(item)) return item
  let output = item
  if (isRecord(item._meta) && Object.hasOwn(item._meta, MCP_DATA_LABELS_ID)) {
    const { [MCP_DATA_LABELS_ID]: labels, ...meta } = item._meta
    const schemes = selectSchemes(isRecord(labels) ? labels.schemes : undefined, allowed)
    if (Object.keys(schemes).length) meta[MCP_DATA_LABELS_ID] = { schemes }
    output = { ...item, _meta: meta }
  }
  if (item.type === 'resource' && isRecord(item.resource)) {
    output = { ...output, resource: labelItem(item.resource, allowed) }
  }
  return output
}

function labelResult(result: Record<string, unknown>, allowed: Set<string>) {
  const output = { ...(labelItem(result, allowed) as Record<string, unknown>) }
  for (const field of ['content', 'contents']) {
    const items = result[field]
    if (Array.isArray(items)) output[field] = items.map((item) => labelItem(item, allowed))
  }
  if (Array.isArray(result.messages)) {
    output.messages = result.messages.map((message) =>
      isRecord(message) ? { ...message, content: labelItem(message.content, allowed) } : message
    )
  }
  return output
}

const definitions = {
  'tools/list': ['tools', 'name'],
  'resources/list': ['resources', 'uri'],
  'resources/templates/list': ['resourceTemplates', 'uriTemplate'],
  'prompts/list': ['prompts', 'name']
} as const

export function applyAnnotationSchemes(
  method: string,
  result: Record<string, unknown>,
  options: McpExtensionOptions,
  extensions: unknown
): Record<string, unknown> {
  if (options.dataLabels) {
    const allowed = negotiate(options.dataLabels, extensions, MCP_DATA_LABELS_ID)
    result = labelResult(result, allowed)
    if (
      (method === 'tasks/get' ||
        method === 'notifications/tasks' ||
        result.resultType === 'task') &&
      isRecord(result.result)
    ) {
      result.result = labelResult(result.result, allowed)
    }
  }
  const config = options.primitiveAnnotations
  if (!config || !Object.hasOwn(definitions, method)) return result
  const [field, key] = definitions[method as keyof typeof definitions]
  const entries = result[field]
  const sources = config[field]
  if (!Array.isArray(entries) || !sources) return result
  const allowed = negotiate(config, extensions, MCP_PRIMITIVE_ANNOTATIONS_ID)
  return {
    ...result,
    [field]: entries.map((entry) => {
      if (!isRecord(entry)) return entry
      const name = entry[key]
      if (typeof name !== 'string' || !Object.hasOwn(sources, name)) return entry
      const schemes = selectSchemes(sources[name], allowed)
      if (!Object.keys(schemes).length) return entry
      const meta = isRecord(entry._meta) ? entry._meta : {}
      return { ...entry, _meta: { ...meta, [MCP_PRIMITIVE_ANNOTATIONS_ID]: { schemes } } }
    })
  }
}
