import { isJsonValue } from '../../internal.js'
import { requireSnapshotFields } from './snapshot.js'
import type { McpInterceptorInvocationContext } from './types.js'

export function captureInterceptorContext(value: unknown): unknown {
  if (!isRecord(value)) return value
  const requireFields = requireSnapshotFields(value, [
    'principal',
    'traceId',
    'spanId',
    'timestamp',
    'sessionId',
    'interceptorState'
  ])
  const candidate = { ...value }
  requireFields(candidate)
  const { principal } = candidate
  if (isRecord(principal)) {
    const requirePrincipal = requireSnapshotFields(principal, ['type', 'id', 'claims'])
    candidate.principal = { ...principal }
    requirePrincipal(candidate.principal)
  }
  return candidate
}

export function validInterceptorConfig(value: unknown): boolean {
  return value === undefined || (isRecord(value) && isJsonValue(value))
}

export function validInterceptorContext(
  value: unknown
): value is McpInterceptorInvocationContext | undefined {
  if (value === undefined) return true
  if (!isRecord(value) || !isJsonValue(value)) return false
  return (
    validTimestamp(value.timestamp) &&
    ['traceId', 'spanId', 'sessionId'].every((field) => optionalString(value[field])) &&
    (value.interceptorState === undefined || isRecord(value.interceptorState)) &&
    validPrincipal(value.principal)
  )
}

function validTimestamp(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    validCalendarDate(value.slice(0, 10))
  )
}

function validCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validPrincipal(value: unknown): boolean {
  if (value === undefined) return true
  if (!isRecord(value) || typeof value.type !== 'string') return false
  return (
    ['user', 'service', 'anonymous'].includes(value.type) &&
    optionalString(value.id) &&
    (value.claims === undefined || isRecord(value.claims))
  )
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
