// Native snapshots discard inherited and non-enumerable contract fields.
export function assertSnapshotFields(value: unknown, fields: readonly string[]): void {
  if (!value || typeof value !== 'object') return
  const hidden = fields.find(
    (field) => field in value && !Object.prototype.propertyIsEnumerable.call(value, field)
  )
  if (hidden !== undefined) throw new TypeError(`Interceptor snapshot cannot omit ${hidden}`)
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
