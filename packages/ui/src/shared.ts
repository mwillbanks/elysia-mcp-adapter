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

/**
 * Merged `properties` across a schema and its `allOf` layers, via the core
 * adapter's own projection (the same code that builds MCP input schemas).
 */
export function schemaProperties(schema: unknown): Record<string, unknown> {
  const out = objectSchemaProperties(isRecord(schema) ? (schema as JsonSchema) : undefined)
  if (isRecord(schema)) {
    // Unions nested inside allOf layers are invisible to the core projection:
    // recurse with this helper, filling only keys the core merge missed.
    if (Array.isArray(schema.allOf)) {
      for (const layer of schema.allOf) {
        for (const [key, value] of Object.entries(schemaProperties(layer))) {
          if (!(key in out)) out[key] = value
        }
      }
    }
    for (const group of ['anyOf', 'oneOf'] as const) {
      const branches = schema[group]
      if (!Array.isArray(branches)) continue
      for (const branch of branches) {
        if (isNullBranch(branch)) continue
        for (const [key, value] of Object.entries(schemaProperties(branch))) {
          if (!(key in out)) out[key] = value
        }
      }
    }
  }
  return out
}

/** Required keys across a schema and its `allOf` layers (core `schemaRequiredKeys`). */
export function requiredKeys(schema: unknown): string[] {
  const out = schemaRequiredKeys(isRecord(schema) ? (schema as JsonSchema) : undefined)
  if (isRecord(schema)) {
    if (Array.isArray(schema.allOf)) {
      for (const layer of schema.allOf) {
        for (const key of requiredKeys(layer)) if (!out.includes(key)) out.push(key)
      }
    }
    for (const group of ['anyOf', 'oneOf'] as const) {
      const branches = schema[group]
      if (!Array.isArray(branches)) continue
      const branchKeys = branches.filter((b) => !isNullBranch(b)).map((b) => requiredKeys(b))
      if (!branchKeys.length) continue
      // Union variants are alternatives: only keys required by EVERY
      // non-null variant are required overall (intersection, not union).
      for (const key of branchKeys[0]!) {
        if (branchKeys.every((keys) => keys.includes(key)) && !out.includes(key)) out.push(key)
      }
    }
  }
  return out
}

/**
 * Exhaustive enum values for a schema, or `undefined` when the schema's
 * values are not a closed set. `allOf` layers intersect; a union contributes
 * only when EVERY non-null branch is exhaustive (union of branch values);
 * `const: null` branches count as null branches and are skipped in unions.
 */
export function schemaEnumValues(schema: unknown): unknown[] | undefined {
  const values = enumSetOf(schema)
  return values?.length ? values : undefined
}

function branchAllowsValue(branch: unknown, value: unknown): boolean {
  if (!isRecord(branch)) return true
  if (Array.isArray(branch.enum)) return branch.enum.includes(value)
  if ('const' in branch) return branch.const === value
  switch (branch.type) {
    case 'string':
      return typeof value === 'string'
    case 'integer':
      return Number.isInteger(value)
    case 'number':
      return typeof value === 'number'
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value)
    default:
      return true
  }
}

/** Narrow `values` to those provably allowed by every constraint layer of `schema`. */
function filterValuesForSchema(schema: unknown, values: unknown[]): unknown[] {
  if (!isRecord(schema)) return values
  let out = values
  if (Array.isArray(schema.enum)) out = out.filter((v) => (schema.enum as unknown[]).includes(v))
  if ('const' in schema) out = out.filter((v) => v === schema.const)
  if (Array.isArray(schema.allOf)) {
    for (const layer of schema.allOf) out = filterValuesForSchema(layer, out)
  }
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    const live = branches.filter((b) => !isNullBranch(b))
    if (live.length) out = out.filter((v) => live.some((b) => branchAllowsValue(b, v)))
  }
  return out
}

function enumSetOf(schema: unknown): unknown[] | undefined {
  if (!isRecord(schema)) return undefined
  let result: unknown[] | undefined
  const intersectWith = (vals: unknown[]) => {
    result = result === undefined ? [...new Set(vals)] : result.filter((v) => vals.includes(v))
  }
  if (Array.isArray(schema.enum)) intersectWith(schema.enum)
  if ('const' in schema) intersectWith([schema.const])
  if (Array.isArray(schema.allOf)) {
    for (const layer of schema.allOf) {
      const sub = enumSetOf(layer)
      if (sub !== undefined) intersectWith(sub)
    }
  }
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    const branchSets: unknown[][] = []
    let exhaustive = true
    for (const branch of branches) {
      if (isNullBranch(branch)) continue
      const sub = enumSetOf(branch)
      if (sub === undefined) {
        exhaustive = false
        break
      }
      branchSets.push(sub)
    }
    if (exhaustive && branchSets.length) {
      const union: unknown[] = []
      for (const set of branchSets) for (const v of set) if (!union.includes(v)) union.push(v)
      intersectWith(union)
    }
  }
  // A sibling closed enum next to a non-exhaustive union must not offer
  // values no branch admits (see filterValuesForSchema).
  if (result !== undefined) result = filterValuesForSchema(schema, result)
  return result
}

/** Literal values when every non-null union branch (or the schema itself) is a `const`. */
export function schemaLiteralEnum(schema: unknown): unknown[] | undefined {
  if (!isRecord(schema)) return undefined
  if ('const' in schema) return [schema.const]
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    const values: unknown[] = []
    for (const branch of branches) {
      if (!isRecord(branch) || branch.type === 'null' || branch.const === null) continue
      if (!('const' in branch)) return undefined
      values.push(branch.const)
    }
    return values.length ? values : undefined
  }
  return undefined
}

/** First defined value of `key` on a schema or any of its `allOf` layers (recursive). */
export function schemaProp(schema: unknown, key: string): unknown {
  if (!isRecord(schema)) return undefined
  if (schema[key] !== undefined) return schema[key]
  if (Array.isArray(schema.allOf)) {
    for (const layer of schema.allOf) {
      const value = schemaProp(layer, key)
      if (value !== undefined) return value
    }
  }
  // Unions: nullable scalars resolve to their non-null branch's value.
  for (const group of ['anyOf', 'oneOf'] as const) {
    const branches = schema[group]
    if (!Array.isArray(branches)) continue
    for (const layer of branches) {
      if (isNullBranch(layer)) continue
      const value = schemaProp(layer, key)
      if (value !== undefined) return value
    }
  }
  return undefined
}

/** `user-profile` / `orderItems` → `User profile` / `Order Items`. */
export const humanize = (name: string): string => {
  const spaced = name.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
