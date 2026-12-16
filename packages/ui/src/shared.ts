/** Shared guards/formatters used across manifest, runtime, and data layers. */
import type { JsonSchema } from '@mwillbanks/elysia-mcp-adapter'
import { objectSchemaProperties, schemaRequiredKeys } from '@mwillbanks/elysia-mcp-adapter/schema'
export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** A union branch that only matches null (`type: 'null'` or `const: null` spellings). */
function isNullBranch(schema: unknown): boolean {
  return isRecord(schema) && (schema.type === 'null' || schema.const === null)
}

/** Deterministic stringify with recursively sorted object keys (cursor/query-key equality by value). */
export function stableStringify(value: unknown): string {
  if (value === undefined) return ''
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? ''
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
}

/** A usable scalar id: string/number/boolean, finite, non-empty when stringified. */
export function isScalarId(value: unknown): boolean {
  if (typeof value === 'string') return value !== ''
  if (typeof value === 'number') return Number.isFinite(value)
  return typeof value === 'boolean'
}

/** Visit each direct `allOf` layer of a schema (shared traversal for the projections below). */
function forEachAllOfLayer(schema: unknown, fn: (layer: unknown) => void): void {
  if (!isRecord(schema) || !Array.isArray(schema.allOf)) return
  for (const layer of schema.allOf) fn(layer)
}

/**
 * Merged `properties` across a schema and its `allOf` layers, via the core
 * adapter's own projection (the same code that builds MCP input schemas).
 */
function fillMissingProperties(
  out: Record<string, unknown>,
  source: Record<string, unknown>
): void {
  for (const [key, value] of Object.entries(source)) {
    if (!(key in out)) out[key] = value
  }
}

export function schemaProperties(schema: unknown): Record<string, unknown> {
  const out = objectSchemaProperties(isRecord(schema) ? (schema as JsonSchema) : undefined)
  if (!isRecord(schema)) return out
  // Unions nested inside allOf layers are invisible to the core projection:
  // recurse with this helper, filling only keys the core merge missed.
  forEachAllOfLayer(schema, (layer) => fillMissingProperties(out, schemaProperties(layer)))
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    for (const branch of branches) {
      if (!isNullBranch(branch)) fillMissingProperties(out, schemaProperties(branch))
    }
  }
  return out
}

/** Required keys across a schema and its `allOf` layers (core `schemaRequiredKeys`). */
function appendMissingKeys(out: string[], keys: readonly string[]): void {
  for (const key of keys) if (!out.includes(key)) out.push(key)
}

function appendUnionRequiredKeys(out: string[], schema: Record<string, unknown>): void {
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    const branchKeys = branches.filter((b) => !isNullBranch(b)).map((b) => requiredKeys(b))
    if (!branchKeys.length) continue
    // Union variants are alternatives: only keys required by EVERY
    // non-null variant are required overall (intersection, not union).
    appendMissingKeys(
      out,
      branchKeys[0]!.filter((key) => branchKeys.every((keys) => keys.includes(key)))
    )
  }
}

export function requiredKeys(schema: unknown): string[] {
  const out = schemaRequiredKeys(isRecord(schema) ? (schema as JsonSchema) : undefined)
  if (!isRecord(schema)) return out
  forEachAllOfLayer(schema, (layer) => appendMissingKeys(out, requiredKeys(layer)))
  appendUnionRequiredKeys(out, schema)
  return out
}

/**
 * Exhaustive enum values for a schema, or `undefined` when the schema's
 * values are not a closed set. `allOf` layers intersect; a union contributes
 * only when EVERY non-null branch is exhaustive (union of branch values);
 * null branches (`type: 'null'` or `const: null`) contribute `[null]`.
 */
export function schemaEnumValues(schema: unknown): unknown[] | undefined {
  const values = enumSetOf(schema)
  return values?.length ? values : undefined
}

const TYPE_CHECKS: Record<string, (value: unknown) => boolean> = {
  string: (v) => typeof v === 'string',
  integer: (v) => Number.isInteger(v),
  number: (v) => typeof v === 'number',
  boolean: (v) => typeof v === 'boolean',
  array: (v) => Array.isArray(v),
  object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
  null: (v) => v === null
}

function typeAllows(type: unknown, value: unknown): boolean {
  const types = Array.isArray(type) ? type : [type]
  return types.some((t) => TYPE_CHECKS[t as string]?.(value) ?? true)
}

function branchAllowsValue(branch: unknown, value: unknown): boolean {
  if (!isRecord(branch)) return true
  // Recurse through the full filter so allOf/anyOf nesting is honored.
  return filterValuesForSchema(branch, [value]).length === 1
}

/** Narrow `values` to those provably allowed by every constraint layer of `schema`. */
function filterValuesForSchema(schema: unknown, values: unknown[]): unknown[] {
  if (!isRecord(schema)) return values
  let out = values
  if (schema.type !== undefined) out = out.filter((v) => typeAllows(schema.type, v))
  if (Array.isArray(schema.enum)) out = out.filter((v) => (schema.enum as unknown[]).includes(v))
  if ('const' in schema) out = out.filter((v) => v === schema.const)
  if (Array.isArray(schema.allOf)) {
    for (const layer of schema.allOf) out = filterValuesForSchema(layer, out)
  }
  return filterByUnionGroups(schema, out)
}

function filterByUnionGroups(schema: Record<string, unknown>, out: unknown[]): unknown[] {
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    if (branches.length) out = out.filter((v) => branches.some((b) => branchAllowsValue(b, v)))
  }
  return out
}

function intersectEnum(result: unknown[] | undefined, vals: readonly unknown[]): unknown[] {
  return result === undefined ? [...new Set(vals)] : result.filter((v) => vals.includes(v))
}

function unionBranchSets(branches: readonly unknown[]): unknown[][] | undefined {
  const branchSets: unknown[][] = []
  for (const branch of branches) {
    if (isNullBranch(branch)) {
      branchSets.push([null])
      continue
    }
    const sub = enumSetOf(branch)
    if (sub === undefined) return undefined
    branchSets.push(sub)
  }
  return branchSets
}

function unionOfSets(branchSets: readonly unknown[][]): unknown[] {
  const union: unknown[] = []
  for (const set of branchSets) for (const v of set) if (!union.includes(v)) union.push(v)
  return union
}

function intersectAllOfLayers(
  result: unknown[] | undefined,
  layers: readonly unknown[]
): unknown[] | undefined {
  let out = result
  for (const layer of layers) {
    const sub = enumSetOf(layer)
    if (sub !== undefined) out = intersectEnum(out, sub)
  }
  return out
}

function intersectUnionGroups(
  result: unknown[] | undefined,
  schema: Record<string, unknown>
): unknown[] | undefined {
  let out = result
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    const branchSets = unionBranchSets(branches)
    if (branchSets?.length) out = intersectEnum(out, unionOfSets(branchSets))
  }
  return out
}

function enumSetOf(schema: unknown): unknown[] | undefined {
  if (!isRecord(schema)) return undefined
  let result: unknown[] | undefined
  if (Array.isArray(schema.enum)) result = intersectEnum(result, schema.enum)
  if ('const' in schema) result = intersectEnum(result, [schema.const])
  if (Array.isArray(schema.allOf)) result = intersectAllOfLayers(result, schema.allOf)
  result = intersectUnionGroups(result, schema)
  // A sibling closed enum next to a non-exhaustive union must not offer
  // values no branch admits (see filterValuesForSchema).
  if (result !== undefined) result = filterValuesForSchema(schema, result)
  return result
}

/** First defined value of `key` on a schema or any of its `allOf` layers (recursive). */
function firstPropInLayers(
  layers: readonly unknown[],
  key: string,
  skipNullBranches: boolean
): unknown {
  for (const layer of layers) {
    if (skipNullBranches && isNullBranch(layer)) continue
    const value = schemaProp(layer, key)
    if (value !== undefined) return value
  }
  return undefined
}

export function schemaProp(schema: unknown, key: string): unknown {
  if (!isRecord(schema)) return undefined
  if (schema[key] !== undefined) return schema[key]
  if (Array.isArray(schema.allOf)) {
    const fromLayer = firstPropInLayers(schema.allOf, key, false)
    if (fromLayer !== undefined) return fromLayer
  }
  // Unions: nullable scalars resolve to their non-null branch's value.
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    const fromBranch = firstPropInLayers(branches, key, true)
    if (fromBranch !== undefined) return fromBranch
  }
  return undefined
}

/** `user-profile` / `orderItems` → `User profile` / `Order Items`. */
export const humanize = (name: string): string => {
  const spaced = name.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
