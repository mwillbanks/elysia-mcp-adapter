import { createHash } from 'node:crypto'
import { isRecord } from '../../internal.js'
import { mapSchemaChild } from '../../schema/resources.js'
import { useInputValidator, validateJsonSchema } from '../../schema/validate.js'
import type { JsonSchema } from '../../types.js'
import { schemaReferences, type SchemaReferences } from './schema-references.js'
import type { McpFileDescriptor, McpFileDigest, McpFileInput } from './types.js'

const FILE_SCHEMA_KEYWORD = 'x-mcp-file'
// A SHA-256 digest has two unused bits in the last base64url character. Both must be zero.
const SHA256_BASE64URL = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u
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
        value: { type: 'string', pattern: SHA256_BASE64URL.source }
      },
      required: ['algorithm', 'value']
    },
    data: { type: 'string' }
  },
  required: ['id', 'mimeType', 'size']
}

export function requireFileInputShape(schema: JsonSchema): JsonSchema {
  const composed = composeFileInputShape(schema)
  if (hasFileSchema(composed) && needsItemAnnotations(composed)) {
    useInputValidator(composed, (input) => {
      try {
        evaluateSchema(composed, input)
        return { ok: true }
      } catch {
        return {
          ok: false,
          issues: [{ path: '/', keyword: 'schema', message: 'Invalid file tool arguments' }]
        }
      }
    })
  }
  return composed
}

function composeFileInputShape(schema: JsonSchema): JsonSchema {
  const composed = Object.fromEntries(
    Object.entries(schema).map(([key, value]) => [
      key,
      key === 'not'
        ? value
        : mapSchemaChild(key, value, (child) =>
            isRecord(child) ? composeFileInputShape(child) : child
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

function isApplicableDiscoveryKeyword(key: string, node: Record<string, unknown>): boolean {
  if (!DISCOVERY_APPLICATORS.has(key)) return false
  if (key === 'then' || key === 'else') return 'if' in node
  return true
}

export function hasFileSchema(schema: JsonSchema): boolean {
  const references = schemaReferences(schema)
  const seen = new Map<Scope, Set<JsonSchema>>()
  function discover(node: unknown, outerScope: Scope): boolean {
    if (!isRecord(node)) return false
    const scope = references.extendScope(node, outerScope)
    const schemas = seen.get(scope) ?? new Set()
    if (schemas.has(node)) return false
    schemas.add(node)
    seen.set(scope, schemas)
    if (FILE_SCHEMA_KEYWORD in node) return true
    const descend = (child: unknown) => discover(child, scope)
    if (referencedBranches(node, references, scope).some(descend)) return true
    for (const [key, value] of Object.entries(node)) {
      if (!isApplicableDiscoveryKeyword(key, node)) continue
      let found = false
      mapSchemaChild(key, value, (child) => {
        found ||= descend(child)
        return child
      })
      if (found) return true
    }
    return false
  }
  return discover(schema, [])
}

const DISCOVERY_APPLICATORS = new Set([
  'allOf',
  'anyOf',
  'oneOf',
  'if',
  'then',
  'else',
  'dependentSchemas',
  'dependencies',
  'properties',
  'patternProperties',
  'additionalProperties',
  'unevaluatedProperties',
  'prefixItems',
  'items',
  'contains',
  'unevaluatedItems'
])

export function readFileArguments(schema: JsonSchema, args: unknown): FileArgument[] {
  const files = new Map<unknown, FileArgument>()
  const identifiers = new Set<string>()
  const root = evaluateSchema(schema, args)
  for (const annotation of fileAnnotations(root)) {
    const descriptor = readDescriptor(annotation.descriptor)
    const existing = files.get(annotation.value)
    if (existing) {
      existing.descriptors.push(descriptor)
      continue
    }
    const file = readFile(annotation.value)
    if (identifiers.has(file.id)) throw new TypeError('File identifiers must be unique')
    identifiers.add(file.id)
    files.set(annotation.value, { file, descriptors: [descriptor] })
  }
  return [...files.values()]
}

function* fileAnnotations(root: Evaluation) {
  const visited = new Set<Evaluation>()
  const pending = [root]
  for (let evaluation = pending.pop(); evaluation; evaluation = pending.pop()) {
    if (visited.has(evaluation)) continue
    visited.add(evaluation)
    if (evaluation.file) yield evaluation.file
    for (let i = evaluation.children.length - 1; i >= 0; i--) {
      pending.push(evaluation.children[i]!)
    }
  }
}

function evaluateSchema(schema: JsonSchema, input: unknown): Evaluation {
  return visit(
    schema,
    input,
    {
      references: schemaReferences(schema),
      evaluated: new Map(),
      annotateItems: needsItemAnnotations(schema)
    },
    []
  )
}

const itemAnnotationCache = new WeakMap<JsonSchema, boolean>()

function needsItemAnnotations(schema: JsonSchema): boolean {
  const cached = itemAnnotationCache.get(schema)
  if (cached !== undefined) return cached
  let contains = false
  let unevaluated = false
  function scan(node: JsonSchema): void {
    contains ||= node.contains !== undefined
    unevaluated ||= node.unevaluatedItems !== undefined
    if (contains && unevaluated) return
    for (const [key, value] of Object.entries(node)) {
      mapSchemaChild(key, value, (child) => {
        if (isRecord(child)) scan(child)
        return child
      })
    }
  }
  scan(schema)
  const needed = contains && unevaluated
  itemAnnotationCache.set(schema, needed)
  return needed
}

type Scope = ReturnType<SchemaReferences['extendScope']>
type Visit = (schema: unknown, value: unknown) => Evaluation
type Match = (schema: unknown, value: unknown) => Evaluation | undefined
type Key = string | number

interface Evaluation {
  keys: Set<Key>
  children: Evaluation[]
  pending?: boolean
  file?: { descriptor: unknown; value: unknown }
}

const EMPTY: Evaluation = { keys: new Set(), children: [] }
const INVALID_EVALUATION = Symbol('Invalid file schema evaluation')

interface SchemaWalk {
  references: SchemaReferences
  evaluated: Map<Scope, Map<JsonSchema, Map<unknown, Evaluation>>>
  annotateItems: boolean
}

function visit(schema: unknown, value: unknown, walk: SchemaWalk, outerScope: Scope): Evaluation {
  if (walk.annotateItems && schema === false) throw INVALID_EVALUATION
  if (!isRecord(schema)) return EMPTY
  const scope = walk.references.extendScope(schema, outerScope)
  const schemas = walk.evaluated.get(scope) ?? new Map()
  walk.evaluated.set(scope, schemas)
  const values = schemas.get(schema) ?? new Map()
  schemas.set(schema, values)
  const cached = values.get(value)
  if (cached) return completedEvaluation(cached, walk.annotateItems)
  const evaluation: Evaluation = { keys: new Set(), children: [], pending: true }
  values.set(value, evaluation)
  try {
    evaluateNode(schema, value, walk, scope, evaluation)
    evaluation.pending = false
    return evaluation
  } catch (error) {
    values.delete(value)
    throw error
  }
}

function completedEvaluation(evaluation: Evaluation, validating: boolean): Evaluation {
  if (validating && evaluation.pending) throw new TypeError('Cyclic file schema evaluation')
  return evaluation
}

function evaluateNode(
  schema: JsonSchema,
  value: unknown,
  walk: SchemaWalk,
  scope: Scope,
  evaluation: Evaluation
): void {
  const next: Visit = (child, input) => visit(child, input, walk, scope)
  const match = branchMatcher(walk, scope, next)
  if (walk.annotateItems) assertNode(schema, value, match)
  if (FILE_SCHEMA_KEYWORD in schema) {
    evaluation.file = { descriptor: schema[FILE_SCHEMA_KEYWORD], value }
  }
  const branches = schemaBranches(schema, value, next, match)
  branches.push(...legacyDependencies(schema.dependencies, value, next, walk.annotateItems))
  branches.push(...evaluateReferences(schema, value, walk, scope, next))
  for (const branch of branches) {
    evaluation.children.push(branch)
    for (const key of branch.keys) evaluation.keys.add(key)
  }
  if (Array.isArray(value)) visitItems(schema, value, next, match, evaluation)
  else if (isRecord(value)) visitProperties(schema, value, next, evaluation)
}

function branchMatcher(walk: SchemaWalk, scope: Scope, next: Visit): Match {
  return (branch, input) => {
    if (branch === undefined) return undefined
    if (!walk.annotateItems && !walk.references.matches(branch, input, scope)) return undefined
    try {
      return next(branch, input)
    } catch (error) {
      if (error === INVALID_EVALUATION) return undefined
      throw error
    }
  }
}

function assertNode(schema: JsonSchema, value: unknown, match: Match): void {
  if (!validateJsonSchema(localAssertions(schema), value).ok || match(schema.not, value)) {
    throw INVALID_EVALUATION
  }
  if (schema.propertyNames !== undefined && isRecord(value)) {
    for (const key of Object.keys(value)) {
      if (!match(schema.propertyNames, key)) throw INVALID_EVALUATION
    }
  }
}

function evaluateReferences(
  schema: JsonSchema,
  value: unknown,
  walk: SchemaWalk,
  scope: Scope,
  next: Visit
): Evaluation[] {
  return referencedBranches(schema, walk.references, scope).map((reference) => {
    if (reference === undefined && walk.annotateItems) {
      throw new TypeError('Unresolved file schema reference')
    }
    return next(reference, value)
  })
}

function legacyDependencies(
  dependencies: unknown,
  value: unknown,
  next: Visit,
  validate: boolean
): Evaluation[] {
  if (!isRecord(dependencies) || !isRecord(value)) return []
  const branches = []
  for (const [name, branch] of Object.entries(dependencies)) {
    if (!Object.hasOwn(value, name)) continue
    if (!Array.isArray(branch)) branches.push(next(branch, value))
    else if (validate && branch.some((key) => !Object.hasOwn(value, key))) throw INVALID_EVALUATION
  }
  return branches
}

const ASSERTION_EXCLUSIONS = new Set([
  ...DISCOVERY_APPLICATORS,
  '$id',
  '$ref',
  '$dynamicRef',
  '$anchor',
  '$dynamicAnchor',
  '$defs',
  'definitions',
  'not',
  'propertyNames',
  'minContains',
  'maxContains'
])
const assertionCache = new WeakMap<JsonSchema, JsonSchema>()

function localAssertions(schema: JsonSchema): JsonSchema {
  const existing = assertionCache.get(schema)
  if (existing) return existing
  const assertions = Object.fromEntries(
    Object.entries(schema).filter(([keyword]) => !ASSERTION_EXCLUSIONS.has(keyword))
  )
  assertionCache.set(schema, assertions)
  return assertions
}

function schemaBranches(
  schema: JsonSchema,
  value: unknown,
  next: Visit,
  match: Match
): Evaluation[] {
  const branches = [
    ...matchingAlternatives(schema.anyOf, value, match, false),
    ...matchingAlternatives(schema.oneOf, value, match, true)
  ]
  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) branches.push(next(branch, value))
  }
  branches.push(...conditionalBranches(schema, value, match))
  for (const branch of triggeredDependencies(schema.dependentSchemas, value)) {
    branches.push(next(branch, value))
  }
  return branches
}

function conditionalBranches(schema: JsonSchema, value: unknown, match: Match): Evaluation[] {
  if (!('if' in schema)) return []
  const condition = match(schema.if, value)
  const branches = condition ? [condition] : []
  const selected = condition ? schema.then : schema.else
  if (selected === undefined) return branches
  const outcome = match(selected, value)
  if (!outcome) throw INVALID_EVALUATION
  return [...branches, outcome]
}

function matchingAlternatives(
  alternatives: unknown,
  value: unknown,
  match: Match,
  exclusive: boolean
): Evaluation[] {
  if (!Array.isArray(alternatives)) return []
  const matches = alternatives.flatMap((branch) => match(branch, value) ?? [])
  if (matches.length === 0 || (exclusive && matches.length !== 1)) throw INVALID_EVALUATION
  return matches
}

function triggeredDependencies(dependencies: unknown, value: unknown): unknown[] {
  if (!isRecord(dependencies) || !isRecord(value)) return []
  return Object.entries(dependencies)
    .filter(([key]) => Object.hasOwn(value, key))
    .map(([, branch]) => branch)
}

function referencedBranches(
  schema: JsonSchema,
  references: SchemaReferences,
  scope: Scope
): unknown[] {
  const branches = []
  if (typeof schema.$ref === 'string') branches.push(references.resolve(schema, schema.$ref))
  if (typeof schema.$dynamicRef === 'string') {
    branches.push(references.resolve(schema, schema.$dynamicRef, scope))
  }
  return branches
}

function visitProperties(
  schema: JsonSchema,
  value: Record<string, unknown>,
  next: Visit,
  evaluated: Evaluation
): void {
  const properties = isRecord(schema.properties) ? schema.properties : {}
  const patterns = isRecord(schema.patternProperties) ? schema.patternProperties : {}
  const patternEntries = Object.entries(patterns).map(([pattern, child]) => ({
    regex: new RegExp(pattern, 'u'),
    child
  }))
  for (const [key, input] of Object.entries(value)) {
    const fixed = Object.hasOwn(properties, key)
    const matched = patternEntries.filter(({ regex }) => regex.test(key))
    if (fixed) applyChild(properties[key], key, input, next, evaluated)
    for (const { child } of matched) applyChild(child, key, input, next, evaluated)
    if (!fixed && matched.length === 0) {
      applyChild(schema.additionalProperties, key, input, next, evaluated)
    }
    if (!evaluated.keys.has(key)) {
      applyChild(schema.unevaluatedProperties, key, input, next, evaluated)
    }
  }
}

function applyChild(
  schema: unknown,
  key: Key,
  value: unknown,
  next: Visit,
  evaluated: Evaluation
): void {
  if (schema !== undefined) recordChild(next(schema, value), key, evaluated)
}

function recordChild(child: Evaluation, key: Key, evaluated: Evaluation): void {
  if (child !== EMPTY) evaluated.children.push(child)
  evaluated.keys.add(key)
}

function visitItems(
  schema: JsonSchema,
  value: unknown[],
  next: Visit,
  match: Match,
  evaluated: Evaluation
): void {
  const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : []
  const { items, contains, unevaluatedItems } = schema
  let contained = 0
  for (const [index, item] of value.entries()) {
    applyChild(prefix[index] ?? items, index, item, next, evaluated)
    const matching = match(contains, item)
    if (matching) {
      recordChild(matching, index, evaluated)
      contained++
    }
    if (evaluated.keys.has(index) || unevaluatedItems === undefined) continue
    // Ajv can treat all items as evaluated by contains. Validate the remainder here.
    const remainder = match(unevaluatedItems, item)
    if (!remainder) throw INVALID_EVALUATION
    recordChild(remainder, index, evaluated)
  }
  checkContainsCount(schema, contained)
}

function checkContainsCount(schema: JsonSchema, count: number): void {
  if (schema.contains === undefined) return
  const min = typeof schema.minContains === 'number' ? schema.minContains : 1
  if (count < min || (typeof schema.maxContains === 'number' && count > schema.maxContains)) {
    throw INVALID_EVALUATION
  }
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
    SHA256_BASE64URL.test(value.value)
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
