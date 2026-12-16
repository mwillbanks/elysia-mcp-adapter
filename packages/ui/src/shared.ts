/** Shared guards/formatters used across manifest, runtime, and data layers. */
export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Merge `properties` across a JSON Schema and its `allOf` layers (core emits allOf for layered slots). */
export function schemaProperties(schema: unknown): Record<string, unknown> {
  if (!isRecord(schema)) return {}
  const out: Record<string, unknown> = {}
  if (isRecord(schema.properties)) Object.assign(out, schema.properties)
  if (Array.isArray(schema.allOf)) {
    for (const layer of schema.allOf) Object.assign(out, schemaProperties(layer))
  }
  return out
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
