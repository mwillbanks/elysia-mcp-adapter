export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function isJsonValue(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (!Array.isArray(value)) {
    if (!isRecord(value)) return false
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== null && prototype !== Object.prototype) return false
  }
  if (seen.has(value)) return false
  seen.add(value)
  const valid = Object.values(value).every((entry) => isJsonValue(entry, seen))
  seen.delete(value)
  return valid
}
