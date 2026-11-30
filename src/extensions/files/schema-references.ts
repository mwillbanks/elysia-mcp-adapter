import { isRecord } from '../../internal.js'
import { EMBEDDED_SCHEMA_BASE, mapSchemaChild } from '../../schema/resources.js'
import { validateSchemaReference } from '../../schema/validate.js'
import type { JsonSchema } from '../../types.js'

const DEFAULT_BASE = new URL(EMBEDDED_SCHEMA_BASE)
const cached = new WeakMap<JsonSchema, SchemaReferences>()

type Resource = { root: JsonSchema; url: URL; dynamicAnchors: Map<string, JsonSchema> }
type Location = { resource: Resource; uri: string }

export class SchemaReferences {
  readonly #locations = new WeakMap<JsonSchema, Location>()
  readonly #resources = new Map<string, Resource>()
  readonly #anchors = new Map<string, JsonSchema>()
  readonly #extensions = new WeakMap<readonly Resource[], Map<Resource, readonly Resource[]>>()

  constructor(private readonly document: JsonSchema) {
    this.#index(document, { root: document, url: DEFAULT_BASE, dynamicAnchors: new Map() }, [])
  }

  extendScope(schema: JsonSchema, scope: readonly Resource[]): readonly Resource[] {
    const resource = this.#locations.get(schema)?.resource
    if (!resource || scope.includes(resource)) return scope
    const extensions = this.#extensions.get(scope) ?? new Map()
    this.#extensions.set(scope, extensions)
    const existing = extensions.get(resource)
    if (existing) return existing
    const extended = [...scope, resource]
    extensions.set(resource, extended)
    return extended
  }

  resolve(from: JsonSchema, reference: string, dynamicScope?: readonly Resource[]): unknown {
    const location = this.#locations.get(from)
    const target = location && URL.parse(reference, location.resource.url)
    if (!target) return undefined
    const anchor = this.#anchors.get(target.href)
    const fragment = target.hash
    target.hash = ''
    const resource = this.#resources.get(target.href)
    if (anchor) return resolveAnchor(anchor, resource, fragment, dynamicScope)
    if (!resource || !fragment) return resource?.root
    return pointer(resource.root, fragment)
  }

  matches(schema: unknown, value: unknown, scope: readonly Resource[]): boolean {
    if (!isRecord(schema)) return schema === true
    const location = this.#locations.get(schema)
    const root = this.#locations.get(this.document)
    if (!location || !root) return false
    const anchors = new Map<string, string>()
    for (const resource of scope) {
      for (const [name, anchor] of resource.dynamicAnchors) {
        const uri = this.#locations.get(anchor)?.uri
        if (uri && !anchors.has(name)) anchors.set(name, uri)
      }
    }
    return validateSchemaReference(this.document, root.uri, location.uri, value, anchors).ok
  }

  #index(schema: JsonSchema, parent: Resource, path: readonly string[]): void {
    const resource = resourceScope(schema, parent)
    const localPath = resource === parent ? path : []
    const fragment = localPath.map(pointerSegment).join('/')
    const uri = resource.url.href + (fragment ? '#/' + fragment : '')
    this.#locations.set(schema, { resource, uri })
    if (schema === resource.root) this.#resources.set(resource.url.href, resource)
    this.#indexAnchors(schema, resource)
    for (const [key, value] of Object.entries(schema)) {
      mapSchemaChild(key, value, (child, relativePath) => {
        if (isRecord(child)) this.#index(child, resource, [...localPath, ...relativePath])
        return child
      })
    }
  }

  #indexAnchors(schema: JsonSchema, resource: Resource): void {
    for (const anchor of [schema.$anchor, schema.$dynamicAnchor]) {
      if (typeof anchor === 'string') this.#anchors.set(`${resource.url.href}#${anchor}`, schema)
    }
    if (typeof schema.$dynamicAnchor === 'string') {
      resource.dynamicAnchors.set(schema.$dynamicAnchor, schema)
    }
  }
}

function resolveAnchor(
  anchor: JsonSchema,
  resource: Resource | undefined,
  fragment: string,
  scope: readonly Resource[] = []
): JsonSchema {
  const name = anchor.$dynamicAnchor
  if (
    typeof name !== 'string' ||
    fragment !== `#${name}` ||
    resource?.dynamicAnchors.get(name) !== anchor
  ) {
    return anchor
  }
  for (const outer of scope) {
    const binding = outer.dynamicAnchors.get(name)
    if (binding) return binding
  }
  return anchor
}

function pointerSegment(key: string): string {
  return encodeURIComponent(key.replaceAll('~', '~0').replaceAll('/', '~1'))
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
  return { root: schema, url, dynamicAnchors: new Map() }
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
