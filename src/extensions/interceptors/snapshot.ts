// Capture presence before any getters run. Reject contract fields lost during cloning.
export function requireSnapshotFields(
  value: unknown,
  fields: readonly string[]
): (snapshot: unknown) => void {
  const present = value && typeof value === 'object' ? fields.filter((field) => field in value) : []
  for (const field of present) {
    if (!Object.prototype.propertyIsEnumerable.call(value, field)) throw omittedField(field)
  }
  return (snapshot) => {
    for (const field of present) {
      if (!snapshot || typeof snapshot !== 'object' || !Object.hasOwn(snapshot, field)) {
        throw omittedField(field)
      }
    }
  }
}

function omittedField(field: string): TypeError {
  return new TypeError(`Interceptor snapshot cannot omit ${field}`)
}

// Native clone flattens user-defined classes, but can preserve opaque platform objects.
// Admit built-ins with known isolation semantics, not arbitrary cloneable prototypes.
const DATA_PROTOTYPES = new Set([
  null,
  Object.prototype,
  Array.prototype,
  Map.prototype,
  Set.prototype,
  ArrayBuffer.prototype,
  Boolean.prototype,
  Number.prototype,
  String.prototype,
  BigInt.prototype,
  Date.prototype,
  RegExp.prototype,
  Error.prototype,
  AggregateError.prototype,
  EvalError.prototype,
  RangeError.prototype,
  ReferenceError.prototype,
  SyntaxError.prototype,
  TypeError.prototype,
  URIError.prototype,
  DOMException.prototype
])

export function cloneInterceptorSnapshot<T>(value: T): T {
  const snapshot = structuredClone(value)
  assertIsolatedGraph(snapshot)
  return snapshot
}

// Inspect the cloned graph without reading the original getters again.
function assertIsolatedGraph(snapshot: unknown): void {
  const pending: unknown[] = [snapshot]
  const visited = new WeakSet<object>()
  while (pending.length > 0) {
    const value = pending.pop()
    if (value === null || typeof value !== 'object' || visited.has(value)) continue
    visited.add(value)
    for (const child of snapshotChildren(value)) pending.push(child)
  }
}

function* snapshotChildren(value: object): Iterable<unknown> {
  if (value instanceof SharedArrayBuffer || value instanceof WebAssembly.Memory) {
    throw new TypeError('Interceptor snapshot cannot contain shared memory')
  }
  if (ArrayBuffer.isView(value)) {
    yield value.buffer
    return
  }
  const prototype = Object.getPrototypeOf(value)
  if (!DATA_PROTOTYPES.has(prototype)) {
    throw new TypeError('Interceptor snapshot contains an unsupported object')
  }
  if (prototype === Map.prototype) yield* Map.prototype.entries.call(value)
  if (prototype === Set.prototype) yield* Set.prototype.values.call(value)
  // Some runtimes preserve own properties on Maps and Sets in addition to their entries.
  for (const key of Reflect.ownKeys(value)) yield Object.getOwnPropertyDescriptor(value, key)?.value
}
