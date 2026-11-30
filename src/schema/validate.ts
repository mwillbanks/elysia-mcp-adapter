import type { ValidateFunction } from 'ajv'
import Ajv2020Import from 'ajv/dist/2020.js'
import addFormatsImport from 'ajv-formats'
import type { JsonSchema } from '../types.js'

const Ajv2020: typeof import('ajv/dist/2020.js').Ajv2020 =
  (Ajv2020Import as any).default ?? Ajv2020Import
const addFormats = (addFormatsImport as any).default ?? addFormatsImport

function createCompiler() {
  const compiler = new Ajv2020({
    // Schema identifiers are scoped to each validator, including standalone schemas.
    addUsedSchema: false,
    allErrors: true,
    strict: false,
    allowUnionTypes: true
  })
  addFormats(compiler)
  compiler.addKeyword({ keyword: 'x-mcp-file', schemaType: 'object' })
  compiler.addFormat('numeric', true)
  compiler.addFormat('boolean', true)
  compiler.addFormat('ObjectString', true)
  compiler.addFormat('ArrayString', true)
  return compiler
}

const ajv = createCompiler()
const cache = new WeakMap<object, ValidateFunction>()
const inputValidators = new WeakMap<JsonSchema, (input: unknown) => SchemaValidationResult>()
const referenceCompilers = new WeakMap<JsonSchema, InstanceType<typeof Ajv2020>>()
const transientCache = new Map<string, ValidateFunction>()
const MAX_TRANSIENT_VALIDATORS = 128
const MAX_TRANSIENT_SCHEMA_LENGTH = 16_384
const URI_SCHEMA: JsonSchema = Object.freeze({ type: 'string', format: 'uri' })

export interface SchemaValidationResult {
  ok: boolean
  issues?: Array<{
    path: string
    message: string
    keyword: string
  }>
}

export function validateJsonSchema(schema: JsonSchema, input: unknown): SchemaValidationResult {
  const validate = inputValidators.get(schema)
  return validate ? validate(input) : validateSchema(input, () => getValidator(schema))
}

export function useInputValidator(
  schema: JsonSchema,
  validate: (input: unknown) => SchemaValidationResult
): void {
  inputValidators.set(schema, (input) => {
    const compiled = validateSchema(input, () => getValidator(schema))
    // Preserve native schema compilation errors. Assertion results come from the same
    // evaluation that supplies the Files annotations.
    if (compiled.issues?.some(({ keyword }) => keyword === 'schema')) return compiled
    return validate(input)
  })
}

export function validateTransientJsonSchema(
  schema: JsonSchema,
  input: unknown
): SchemaValidationResult {
  return validateSchema(input, () => getTransientValidator(schema))
}

export function validateSchemaReference(
  document: JsonSchema,
  rootUri: string,
  reference: string,
  input: unknown,
  anchors: ReadonlyMap<string, string>
): SchemaValidationResult {
  try {
    let compiler = referenceCompilers.get(document)
    if (!compiler) {
      compiler = createCompiler()
      compiler.addSchema(document, rootUri)
      referenceCompilers.set(document, compiler)
    }
    const validate = referenceValidator(compiler, reference)
    const dynamicAnchors = Object.fromEntries(
      Array.from(anchors, ([name, uri]) => [name, referenceValidator(compiler, uri)])
    )
    // Ajv's root may be scalar and has no parent during fragment validation.
    const context = { instancePath: '', rootData: input, dynamicAnchors }
    return validateSchema(input, () => validate, context as Parameters<ValidateFunction>[1])
  } catch {
    return { ok: false }
  }
}

function referenceValidator(compiler: InstanceType<typeof Ajv2020>, uri: string): ValidateFunction {
  const validate = compiler.getSchema(uri) ?? compileSync(compiler, { $ref: uri })
  if ('$async' in validate && validate.$async) {
    throw new TypeError('Asynchronous JSON Schema validation is unsupported')
  }
  return validate
}

function validateSchema(
  input: unknown,
  getValidator: () => ValidateFunction,
  context?: Parameters<ValidateFunction>[1]
): SchemaValidationResult {
  try {
    const validate = getValidator()
    const ok = validate(input, context)

    if (ok) return { ok: true }

    return {
      ok: false,
      issues: (validate.errors ?? []).map((error) => ({
        path: error.instancePath || '/',
        message: error.message ?? 'invalid value',
        keyword: error.keyword
      }))
    }
  } catch (error) {
    return {
      ok: false,
      issues: [
        {
          path: '/',
          message: error instanceof Error ? error.message : 'schema validation failed',
          keyword: 'schema'
        }
      ]
    }
  }
}

export function isValidUri(input: unknown): input is string {
  return typeof input === 'string' && validateJsonSchema(URI_SCHEMA, input).ok
}

function getValidator(schema: JsonSchema): ValidateFunction {
  const cached = cache.get(schema)
  if (cached) return cached

  const validate = compileSync(ajv, schema)
  cache.set(schema, validate)
  return validate
}

function getTransientValidator(schema: JsonSchema): ValidateFunction {
  const key = JSON.stringify(schema)
  const cacheable = key.length <= MAX_TRANSIENT_SCHEMA_LENGTH
  if (cacheable) {
    const cached = transientCache.get(key)
    if (cached) {
      transientCache.delete(key)
      transientCache.set(key, cached)
      return cached
    }
  }

  // Ajv also retains nested IDs and anchors. Give each new form its own reference scope.
  const compiler = createCompiler()
  try {
    const validate = compileSync(compiler, JSON.parse(key))
    if (cacheable) {
      const oldest = transientCache.keys().next().value
      if (transientCache.size >= MAX_TRANSIENT_VALIDATORS && oldest !== undefined) {
        transientCache.delete(oldest)
      }
      transientCache.set(key, validate)
    }
    return validate
  } finally {
    compiler.removeSchema()
  }
}

function compileSync(compiler: InstanceType<typeof Ajv2020>, schema: JsonSchema): ValidateFunction {
  const validate = compiler.compile(schema)
  if ('$async' in validate && validate.$async) {
    throw new TypeError('Asynchronous JSON Schema validation is unsupported')
  }
  return validate
}
