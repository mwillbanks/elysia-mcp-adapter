import { isRecord } from '../../internal.js'
import { EMBEDDED_SCHEMA_BASE, mapSchemaChild } from '../../schema/resources.js'
import type { JsonSchema } from '../../types.js'

const DEFAULT_BASE = new URL(EMBEDDED_SCHEMA_BASE)
const cached = new WeakMap<JsonSchema, SchemaReferences>()

type Resource = { root: JsonSchema; url: URL }

export class SchemaReferences {
  readonly #scopes = new WeakMap<JsonSchema, Resource>()
  readonly #resources = new Map<string, JsonSchema>()
  readonly #anchors = new Map<string, JsonSchema>()

  constructor(root: JsonSchema) {
    this.#index(root, { root, url: DEFAULT_BASE })
  }

  resource(schema: JsonSchema): JsonSchema {
    return this.#scopes.get(schema)?.root ?? schema
  }

  resolve(from: JsonSchema, reference: string): unknown {
    const scope = this.#scopes.get(from)
    const target = scope && URL.parse(reference, scope.url)
    if (!target) return undefined
    const anchor = this.#anchors.get(target.href)
    if (anchor) return anchor
    const fragment = target.hash
    target.hash = ''
    const root = this.#resources.get(target.href)
    if (!root || !fragment) return root
    return pointer(root, fragment)
  }

  #index(schema: JsonSchema, parent: Resource): void {
    const scope = resourceScope(schema, parent)
    this.#scopes.set(schema, scope)
    if (schema === scope.root) this.#resources.set(scope.url.href, schema)
    this.#indexAnchors(schema, scope.url)
    for (const [key, value] of Object.entries(schema)) {
      mapSchemaChild(key, value, (child) => {
        if (isRecord(child)) this.#index(child, scope)
        return child
      })
    }
  }

  #indexAnchors(schema: JsonSchema, url: URL): void {
    for (const anchor of [schema.$anchor, schema.$dynamicAnchor]) {
      if (typeof anchor === 'string') this.#anchors.set(`${url.href}#${anchor}`, schema)
    }
  }
}

export function schemaReferences(schema: JsonSchema): SchemaReferences {
  const existing = cached.get(schema)
  if (existing) return existing
  const value = new SchemaReferences(schema)
  cached.set(schema, value)
  return value
}

function resourceScope(schema: JsonSchema, parent: Resource): Resource {
  if (typeof schema.$id !== 'string') return parent
  const url = URL.parse(schema.$id, parent.url)
  if (!url) return parent
  url.hash = ''
  return { root: schema, url }
}

function pointer(root: JsonSchema, fragment: string): unknown {
  let path: string
  try {
    path = decodeURIComponent(fragment.slice(1))
  } catch {
    return undefined
  }
  if (!path.startsWith('/')) return undefined
  return path
    .slice(1)
    .split('/')
    .map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce<unknown>(pointerStep, root)
}

function pointerStep(value: unknown, key: string): unknown {
  if (Array.isArray(value)) return /^(?:0|[1-9]\d*)$/u.test(key) ? value[Number(key)] : undefined
  return isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined
}
