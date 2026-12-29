import type { McpInterceptorInvocation } from './types.js'

export function cloneSinkInvocation(
  invocation: McpInterceptorInvocation
): McpInterceptorInvocation {
  const snapshot = structuredClone(invocation)
  assertNoSharedMemory(snapshot)
  return snapshot
}

// Native cloning preserves graph identity but retains shared memory. Inspect the clone so
// getters on the original are not read again and native clone behavior stays intact.
function assertNoSharedMemory(snapshot: McpInterceptorInvocation): void {
  const pending: unknown[] = [snapshot]
  const visited = new WeakSet<object>()
  while (pending.length > 0) {
    const value = pending.pop()
    if (value === null || typeof value !== 'object' || visited.has(value)) continue
    visited.add(value)
    for (const child of snapshotChildren(value)) pending.push(child)
  }
}

function snapshotChildren(value: object): Iterable<unknown> {
  if (value instanceof SharedArrayBuffer || value instanceof WebAssembly.Memory) {
    throw new TypeError('Sink snapshot cannot contain shared memory')
  }
  if (ArrayBuffer.isView(value)) return [value.buffer]
  if (value instanceof Map) return value.entries()
  if (value instanceof Set) return value.values()
  return Object.getOwnPropertyNames(value).map(
    (key) => Object.getOwnPropertyDescriptor(value, key)?.value
  )
}
