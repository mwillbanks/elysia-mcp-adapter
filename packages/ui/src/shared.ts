/** Shared guards/formatters used across manifest, runtime, and data layers. */
import type { JsonSchema } from '@mwillbanks/elysia-mcp-adapter'
import { objectSchemaProperties, schemaRequiredKeys } from '@mwillbanks/elysia-mcp-adapter/schema'
export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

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
        if (isRecord(branch) && branch.type === 'null') continue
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
      const branchKeys = branches
        .filter((b) => !(isRecord(b) && b.type === 'null'))
        .map((b) => requiredKeys(b))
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

/** All enum/const values across a schema and its union branches (deduped, order-stable). */
export function schemaEnumValues(schema: unknown): unknown[] | undefined {
  if (!isRecord(schema)) return undefined
  const out: unknown[] = []
  const push = (v: unknown) => {
    if (!out.includes(v)) out.push(v)
  }
  const collect = (s: unknown): void => {
    if (!isRecord(s)) return
    if (Array.isArray(s.enum)) for (const v of s.enum) push(v)
    if ('const' in s) push(s.const)
    if (Array.isArray(s.allOf)) for (const layer of s.allOf) collect(layer)
    for (const group of ['anyOf', 'oneOf'] as const) {
      const branches = s[group]
      if (!Array.isArray(branches)) continue
      for (const branch of branches) {
        if (isRecord(branch) && branch.type === 'null') continue
        collect(branch)
      }
    }
  }
  collect(schema)
  return out.length ? out : undefined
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
      if (!isRecord(branch) || branch.type === 'null') continue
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
      if (isRecord(layer) && layer.type === 'null') continue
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
