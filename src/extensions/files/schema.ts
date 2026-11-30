import { createHash } from 'node:crypto'
import { isRecord } from '../../internal.js'
import { mapSchemaChild } from '../../schema/resources.js'
import { validateTransientJsonSchema } from '../../schema/validate.js'
import type { JsonSchema } from '../../types.js'
import { schemaReferences, type SchemaReferences } from './schema-references.js'
import type { McpFileDescriptor, McpFileDigest, McpFileInput } from './types.js'

const FILE_SCHEMA_KEYWORD = 'x-mcp-file'
const FILE_INPUT_SHAPE = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 128 },
    name: { type: 'string' },
    mimeType: { type: 'string' },
    size: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    digest: {
      type: 'object',
      properties: {
        algorithm: { const: 'sha-256' },
        value: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' }
      },
      required: ['algorithm', 'value']
    },
    data: { type: 'string' }
  },
  required: ['id', 'mimeType', 'size']
}

export function requireFileInputShape(schema: JsonSchema): JsonSchema {
  const composed = Object.fromEntries(
    Object.entries(schema).map(([key, value]) => [
      key,
      mapSchemaChild(key, value, (child) =>
        isRecord(child) ? requireFileInputShape(child) : child
      )
    ])
  )
  if (FILE_SCHEMA_KEYWORD in schema) {
    const constraints = Array.isArray(composed.allOf) ? composed.allOf : []
    composed.allOf = [...constraints, structuredClone(FILE_INPUT_SHAPE)]
  }
  return composed
}

interface FileArgument {
  file: McpFileInput
  descriptors: McpFileDescriptor[]
}

export function hasFileSchema(schema: JsonSchema): boolean {
  return visit(
    schema,
    undefined,
    schemaReferences(schema),
    new Map(),
    (node) => FILE_SCHEMA_KEYWORD in node,
    true
  )
}

export function readFileArguments(schema: JsonSchema, args: unknown): FileArgument[] {
  const files = new Map<unknown, FileArgument>()
  const identifiers = new Set<string>()
  visit(schema, args, schemaReferences(schema), new Map(), (node, value) => {
    if (!(FILE_SCHEMA_KEYWORD in node)) return false
    const descriptor = readDescriptor(node[FILE_SCHEMA_KEYWORD])
    const existing = files.get(value)
    if (existing) {
      existing.descriptors.push(descriptor)
      return false
    }
    const file = readFile(value)
    if (identifiers.has(file.id)) throw new TypeError('File identifiers must be unique')
    identifiers.add(file.id)
    files.set(value, { file, descriptors: [descriptor] })
    return false
  })
  return [...files.values()]
}

type SchemaVisitor = (schema: unknown, value: unknown) => boolean

function visit(
  schema: unknown,
  value: unknown,
  references: SchemaReferences,
  seen: Map<JsonSchema, Set<unknown>>,
  check: (schema: JsonSchema, value: unknown) => boolean,
  discovery = false
): boolean {
  if (!isRecord(schema)) return false
  const values = seen.get(schema) ?? new Set()
  if (values.has(value)) return false
  values.add(value)
  seen.set(schema, values)

  const next: SchemaVisitor = (child, input) =>
    visit(child, input, references, seen, check, discovery)
  return (
    check(schema, value) ||
    schemaBranches(schema, value, references, discovery).some((branch) => next(branch, value)) ||
    visitProperties(schema, value, next, discovery) ||
    visitItems(schema, value, references.resource(schema), next, discovery)
  )
}

function schemaBranches(
  schema: JsonSchema,
  value: unknown,
  references: SchemaReferences,
  discovery: boolean
): unknown[] {
  const variants = [schema.anyOf, schema.oneOf]
    .flatMap((branch) => (Array.isArray(branch) ? branch : []))
    .filter((branch) => discovery || validBranch(branch, value, references.resource(schema)))
  return [
    ...variants,
    ...conditionalBranches(schema, value, references.resource(schema), discovery),
    ...dependentBranches(schema.dependentSchemas, value, discovery),
    ...referencedBranches(schema, references)
  ]
}

function conditionalBranches(
  schema: JsonSchema,
  value: unknown,
  root: JsonSchema,
  discovery: boolean
): unknown[] {
  const branches = Array.isArray(schema.allOf) ? [...schema.allOf] : []
  if ('if' in schema) {
    if (discovery) branches.push(schema.then, schema.else)
    else branches.push(validBranch(schema.if, value, root) ? schema.then : schema.else)
  }
  return branches
}

function dependentBranches(
  dependentSchemas: unknown,
  value: unknown,
  discovery: boolean
): unknown[] {
  if (!isRecord(dependentSchemas)) return []
  if (discovery) return Object.values(dependentSchemas)
  if (!isRecord(value)) return []
  return Object.entries(dependentSchemas)
    .filter(([key]) => Object.hasOwn(value, key))
    .map(([, branch]) => branch)
}

function referencedBranches(schema: JsonSchema, references: SchemaReferences): unknown[] {
  return [schema.$ref, schema.$dynamicRef]
    .filter((reference): reference is string => typeof reference === 'string')
    .map((reference) => references.resolve(schema, reference))
}

function validBranch(branch: unknown, value: unknown, root: JsonSchema): boolean {
  if (!isRecord(branch)) return branch === true
  const result = validateTransientJsonSchema(
    { $defs: root.$defs, definitions: root.definitions, ...branch },
    value
  )
  return result.ok || Boolean(result.issues?.some(({ keyword }) => keyword === 'schema'))
}

function visitProperties(
  schema: JsonSchema,
  value: unknown,
  next: SchemaVisitor,
  discovery: boolean
): boolean {
  const properties = isRecord(schema.properties) ? schema.properties : {}
  const patterns = isRecord(schema.patternProperties) ? schema.patternProperties : {}
  if (discovery) {
    return [
      ...Object.values(properties),
      ...Object.values(patterns),
      schema.additionalProperties
    ].some((child) => next(child, undefined))
  }
  if (!isRecord(value)) return false
  const patternEntries = Object.entries(patterns).map(([pattern, child]) => ({
    regex: new RegExp(pattern, 'u'),
    child
  }))
  return Object.entries(value).some(([key, input]) => {
    const fixed = Object.hasOwn(properties, key)
    if (fixed && next(properties[key], input)) return true
    const matched = patternEntries.filter(({ regex }) => regex.test(key))
    if (matched.length > 0) return matched.some(({ child }) => next(child, input))
    return !fixed && next(schema.additionalProperties, input)
  })
}

function visitItems(
  schema: JsonSchema,
  value: unknown,
  root: JsonSchema,
  next: SchemaVisitor,
  discovery: boolean
): boolean {
  const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : []
  const { items, contains } = schema
  if (discovery) return [...prefix, items, contains].some((child) => next(child, undefined))
  if (!Array.isArray(value)) return false
  return value.some((item, i) => {
    if (next(prefix[i] ?? items, item)) return true
    return contains !== undefined && validBranch(contains, item, root) && next(contains, item)
  })
}

function readDescriptor(value: unknown): McpFileDescriptor {
  if (!isRecord(value)) throw new TypeError('Invalid file descriptor')
  const { accept, maxSize } = value
  if (
    accept !== undefined &&
    (!Array.isArray(accept) || !accept.every((type) => typeof type === 'string' && type.length > 0))
  ) {
    throw new TypeError('Invalid file type restriction')
  }
  if (maxSize !== undefined && !isSize(maxSize))
    throw new TypeError('Invalid file size restriction')
  return { accept, maxSize } as McpFileDescriptor
}

function readFile(value: unknown): McpFileInput {
  if (!isRecord(value)) throw new TypeError('Invalid file argument')
  const { id, name, mimeType, size, digest, data } = value
  if (!isFileId(id) || !isMediaType(mimeType) || !isSize(size))
    throw new TypeError('Invalid file metadata')
  if (!optionalString(name) || !optionalString(data) || (digest !== undefined && !isDigest(digest)))
    throw new TypeError('Invalid file metadata')
  return { id, name, mimeType, size, digest, data }
}

function isFileId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && [...value].length <= 128
}

function optionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string'
}

export function isSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isMediaType(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(value)
}

export function isDigest(value: unknown): value is McpFileDigest {
  return (
    isRecord(value) &&
    value.algorithm === 'sha-256' &&
    typeof value.value === 'string' &&
    /^[A-Za-z0-9_-]{43}$/.test(value.value) &&
    Buffer.from(value.value, 'base64url').toString('base64url') === value.value
  )
}

export function acceptedType(
  accept: readonly string[] | undefined,
  mimeType: string | undefined,
  name: string | undefined
): boolean {
  if (!accept?.length) return true
  const type = mimeType?.toLowerCase()
  return accept.some((entry) => {
    const rule = entry.toLowerCase()
    if (rule.startsWith('.')) return name?.toLowerCase().endsWith(rule) ?? false
    if (rule.endsWith('/*')) return type?.startsWith(rule.slice(0, -1)) ?? false
    return type === rule
  })
}

export function decodeInline(file: McpFileInput): Uint8Array {
  const data = file.data ?? ''
  if (data.length !== Math.ceil(file.size / 3) * 4) throw new TypeError('Invalid inline file size')
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length !== file.size || bytes.toString('base64') !== data) {
    throw new TypeError('Invalid inline file encoding')
  }
  if (file.digest && createHash('sha256').update(bytes).digest('base64url') !== file.digest.value) {
    throw new TypeError('Invalid inline file digest')
  }
  return bytes
}
