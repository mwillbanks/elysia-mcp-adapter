import type { ManifestEntity, ManifestField } from '../manifest/types.js'
import type { Row } from './table.js'
import { isRecord } from '../shared.js'

export type FormMode = 'create' | 'update'

export interface ServerIssue {
  path: string
  message: string
}

/** Structural slice of a TanStack FormApi used by applyServerIssues. */
export interface FormLike {
  setFieldMeta(field: string, updater: (meta: never) => unknown): void
  getFieldInfo?(field: string): unknown
  getFieldMeta?(field: string): { errors?: readonly unknown[] } | undefined
}

/** DOM value encoding a real `null` enum option (distinct from the string "null"). */
export const NULL_OPTION_VALUE = '__mcp_ui_null__'

/** Whether the field offers a real `null` choice (enum or declared options). */
function hasNullOption(field: ManifestField): boolean {
  return Boolean(field.enum?.includes(null) || field.options?.some((o) => o.value === null))
}

function optionValues(field: ManifestField): unknown[] | undefined {
  // Union of enum and declared options (the set the select widget renders):
  // either alone would miss values the other layer legitimately offers.
  const out: unknown[] = []
  for (const v of field.enum ?? []) if (!out.includes(v)) out.push(v)
  for (const o of field.options ?? []) if (!out.includes(o.value)) out.push(o.value)
  return out.length ? out : undefined
}

/**
 * Encode an option value for a DOM select: `null` uses the sentinel, values
 * whose string form collides with another option's get a type tag
 * (`number:1` vs `string:1`), everything else is its plain string form.
 */
const TAG_PATTERN = /^(string|number|boolean):/

export function encodeOptionValue(field: ManifestField, value: unknown): string {
  if (value === null) return NULL_OPTION_VALUE
  const all = optionValues(field)
  // A cross-type record value (1 where options offer "1") that is not itself
  // an option encodes as its sole string-match option: tagging it would
  // produce a DOM value no <option> carries and validation would reject.
  // Exact members keep tagging below when they collide with another option.
  if (all && !all.some((o) => o === value)) {
    const stringMatches = all.filter((o) => String(o) === String(value))
    if (stringMatches.length === 1) value = stringMatches[0]
  }
  const collides = all?.some((o) => o !== value && String(o) === String(value)) ?? false
  if (collides) return `${typeof value}:${String(value)}`
  // Escapes so encoding stays injective: '' would read as the placeholder,
  // the sentinel would read as null, and tag-shaped strings as typed values.
  if (
    typeof value === 'string' &&
    (value === '' || value === NULL_OPTION_VALUE || TAG_PATTERN.test(value))
  ) {
    return `string:${value}`
  }
  return String(value)
}

/**
 * Encode a typed widget change for form state, passing clear signals
 * through: `''`/`undefined` mean "no selection" unless `''` is itself a
 * declared option (then it encodes escaped, like any option value).
 */
export function encodeOptionChange(field: ManifestField, value: unknown): unknown {
  if (value === undefined) return value
  if (value === null && !hasNullOption(field)) return value
  if (value === '' && !optionValues(field)?.includes('')) return value
  return encodeOptionValue(field, value)
}

/** Index of the option a type-tagged encoding (`number:1`) denotes, or -1.
 * Tag parse runs BEFORE exact match for string raws: DOM encodings of
 * colliding values are tagged, and a tagged hit is unambiguous. */
function taggedOptionIndex(all: readonly unknown[], raw: string): number {
  const tagged = raw.match(/^(string|number|boolean):([\s\S]*)$/)
  if (!tagged) return -1
  const parsed =
    tagged[1] === 'number'
      ? Number(tagged[2])
      : tagged[1] === 'boolean'
        ? tagged[2] === 'true'
        : tagged[2]
  return all.findIndex((o) => o === parsed)
}

/** Decode a DOM/form value back to the typed option value, if it is one. */
export function decodeOptionValue(
  field: ManifestField,
  raw: unknown
): { found: true; value: unknown } | { found: false } {
  const all = optionValues(field)
  if (!all) return { found: false }
  if (raw === NULL_OPTION_VALUE && hasNullOption(field)) return { found: true, value: null }
  if (typeof raw === 'string') {
    const taggedIndex = taggedOptionIndex(all, raw)
    if (taggedIndex >= 0) return { found: true, value: all[taggedIndex] }
  }
  const exact = all.findIndex((o) => o === raw)
  if (exact >= 0) return { found: true, value: all[exact] }
  // Clear signals never string-match "null"/"undefined" options.
  if (raw === null || raw === undefined) return { found: false }
  const stringIndex = all.findIndex((o) => String(o) === String(raw))
  return stringIndex >= 0 ? { found: true, value: all[stringIndex] } : { found: false }
}

/** Secret fields are never prefilled on update and omitted when left empty. */
export function isSecretField(field: ManifestField): boolean {
  return (
    field.format === 'password' ||
    field.widget === 'password' ||
    /password|secret/i.test(field.name)
  )
}

/**
 * Editable fields for a mode: non-readOnly, identity excluded, ordered.
 * Array/object fields are excluded in v1 (no list/group widget yet): they
 * cannot round-trip through a text input (`String([])` / `"[object Object]"`),
 * so editing them would corrupt server data. On update the form resubmits
 * their original record values unchanged (see EntityFormView).
 */
export function editableFields(entity: ManifestEntity, mode: FormMode): ManifestField[] {
  return entity.fields
    .filter(
      (f) => !f.readOnly && f.name !== entity.idField && f.type !== 'array' && f.type !== 'object'
    )
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

function defaultValue(field: ManifestField): unknown {
  if (field.type === 'boolean') return false
  if (field.enum?.length) return ''
  return ''
}

/** Format a record value for its input: datetime-local needs local `YYYY-MM-DDTHH:mm`, date needs `YYYY-MM-DD`. */
const pad2 = (n: number): string => String(n).padStart(2, '0')

/** Local `YYYY-MM-DDTHH:mm[:ss[.fff]]` for datetime-local inputs, or
 * undefined when the value is not a parseable date/date-time. */
function dateTimeInputValue(value: unknown): string | undefined {
  if (typeof value !== 'string' && !(value instanceof Date)) return undefined
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return undefined
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  const sec = d.getSeconds()
  const ms = d.getMilliseconds()
  // Keep precision: dropping seconds/millis would zero them on resubmit.
  if (!sec && !ms) return base
  return `${base}:${pad2(sec)}${ms ? `.${String(ms).padStart(3, '0')}` : ''}`
}

function inputValue(field: ManifestField, value: unknown): unknown {
  if (field.format === 'date-time') {
    const formatted = dateTimeInputValue(value)
    if (formatted !== undefined) return formatted
  }
  if (field.format === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return value.slice(0, 10)
  }
  return value
}

interface FieldCodec {
  /** Record value -> form-state value (DOM-encoded for option fields). */
  toInput(value: unknown): unknown
  /** Form-state value -> typed payload value. */
  fromInput(raw: unknown): unknown
  /** Format-level validation messages (type/enum membership lives in validateFieldValue). */
  validateValue(value: unknown): string[]
}

function dateTimeFromInput(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

function numericFromInput(field: ManifestField, raw: unknown): unknown {
  const n = Number(raw)
  if (Number.isNaN(n)) return raw
  return field.type === 'integer' ? Math.trunc(n) : n
}

const isNumericField = (field: ManifestField): boolean =>
  field.type === 'number' || field.type === 'integer'

function fromInputValue(field: ManifestField, raw: unknown): unknown {
  const decoded = decodeOptionValue(field, raw)
  if (decoded.found) return decoded.value
  if (field.format === 'date-time') {
    const converted = dateTimeFromInput(raw)
    if (converted !== undefined) return converted
  }
  if (field.type === 'boolean') return raw === true || raw === 'true'
  if (isNumericField(field)) return numericFromInput(field, raw)
  return raw
}

function formatErrors(field: ManifestField, v: unknown): string[] {
  const checks: ReadonlyArray<readonly [boolean, string]> = [
    [isNumericField(field) && Number.isNaN(Number(v)), `${field.label} must be a number`],
    [field.format === 'email' && !EMAIL_RE.test(String(v)), `${field.label} must be a valid email`],
    [
      field.format === 'date' && Number.isNaN(Date.parse(String(v))),
      `${field.label} must be a valid date`
    ],
    [
      field.format === 'date-time' && Number.isNaN(Date.parse(String(v))),
      `${field.label} must be a valid date-time`
    ]
  ]
  return checks.filter(([fails]) => fails).map(([, message]) => message)
}

function validateCodecValue(field: ManifestField, value: unknown): string[] {
  // Form state is DOM-encoded for option fields: validate the typed value.
  const decoded = decodeOptionValue(field, value)
  const v = decoded.found ? decoded.value : value
  if (v === null) return []
  return formatErrors(field, v)
}

/** The one per-field value codec: initialValues, coerceValues, and validation all route through it. */
function fieldCodec(field: ManifestField): FieldCodec {
  return {
    toInput: (value) =>
      optionValues(field) ? encodeOptionChange(field, value) : inputValue(field, value),
    fromInput: (raw) => fromInputValue(field, raw),
    validateValue: (value) => validateCodecValue(field, value)
  }
}

/** Initial form values; secrets start empty even on update (never prefilled). */
export function initialValues(entity: ManifestEntity, mode: FormMode, record?: Row): Row {
  const values: Row = {}
  for (const field of editableFields(entity, mode)) {
    if (mode === 'update' && record && !isSecretField(field) && record[field.name] !== undefined) {
      // Option fields store the DOM-encoded form in state (single
      // representation): typed tag-shaped/sentinel values would otherwise
      // be mis-decoded on submit by the tag-first decoder.
      values[field.name] = fieldCodec(field).toInput(record[field.name])
    } else {
      values[field.name] = defaultValue(field)
    }
  }
  return values
}

type CoercedField = { include: true; value: unknown } | { include: false }

const SKIP_FIELD: CoercedField = { include: false }

/** Empty-state coercion: secrets omitted on update, declared null submits
 * as null, other empties submit only when required. `undefined` when the
 * value is not an empty-state case. */
function isEmptySecretUpdate(field: ManifestField, mode: FormMode, raw: unknown): boolean {
  return isSecretField(field) && mode === 'update' && (raw === '' || raw === null)
}

function emptyCoercedField(
  field: ManifestField,
  mode: FormMode,
  raw: unknown
): CoercedField | undefined {
  if (isEmptySecretUpdate(field, mode, raw)) return SKIP_FIELD
  // A real null selection (prefilled record value) submits as null when
  // the field offers a null option, instead of being dropped as empty.
  if (raw === null && hasNullOption(field)) return { include: true, value: null }
  if (raw === '' || raw === null) {
    return field.required ? { include: true, value: raw } : SKIP_FIELD
  }
  return undefined
}

function isNonNumericString(field: ManifestField, raw: unknown): boolean {
  return isNumericField(field) && typeof raw === 'string' && Number.isNaN(Number(raw))
}

function coerceFieldValue(field: ManifestField, mode: FormMode, raw: unknown): CoercedField {
  if (raw === undefined) return SKIP_FIELD
  const empty = emptyCoercedField(field, mode, raw)
  if (empty) return empty
  const decoded = decodeOptionValue(field, raw)
  if (decoded.found) return { include: true, value: decoded.value }
  if (isNonNumericString(field, raw)) return SKIP_FIELD
  if (field.enum?.length) return { include: true, value: raw }
  return { include: true, value: fieldCodec(field).fromInput(raw) }
}

/** Coerce raw form strings to the typed payload the tool expects. */
export function coerceValues(entity: ManifestEntity, mode: FormMode, values: Row): Row {
  const payload: Row = {}
  for (const field of editableFields(entity, mode)) {
    const coerced = coerceFieldValue(field, mode, values[field.name])
    if (coerced.include) payload[field.name] = coerced.value
  }
  return payload
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Client-side validation for one field from its manifest schema facts. */
export function validateFieldValue(field: ManifestField, value: unknown, mode: FormMode): string[] {
  const errors: string[] = []
  if (value === null && hasNullOption(field)) return errors
  const empty = value === undefined || value === null || value === ''
  const required = field.required && !(mode === 'update' && isSecretField(field))
  if (empty) {
    if (required) errors.push(`${field.label} is required`)
    return errors
  }
  if (field.enum?.length && !decodeOptionValue(field, value).found) {
    const allowed = (optionValues(field) ?? []).map((v) => (v === null ? '(null)' : String(v)))
    errors.push(`${field.label} must be one of: ${allowed.join(', ')}`)
  }
  errors.push(...fieldCodec(field).validateValue(value))
  return errors
}

interface FormIssue {
  message: string
  path: readonly (string | number | { key: string })[]
}

/**
 * StandardSchema-compatible validator derived from the manifest fields
 * (required/enum/type/format). Hand-rolled: no Zod translation of TypeBox.
 */
export function entityFormSchema(entity: ManifestEntity, mode: FormMode) {
  const fields = editableFields(entity, mode)
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'mcp-ui',
      validate(value: unknown) {
        const record = isRecord(value) ? value : {}
        const issues: FormIssue[] = []
        for (const field of fields) {
          for (const message of validateFieldValue(field, record[field.name], mode)) {
            issues.push({ message, path: [field.name] })
          }
        }
        return issues.length ? { issues } : { value: record as Row }
      }
    }
  }
}

function issueFrom(raw: unknown): ServerIssue | undefined {
  if (!isRecord(raw) || typeof raw.message !== 'string') return undefined
  const p = raw.path
  const path = Array.isArray(p) ? p.map(String).join('.') : typeof p === 'string' ? p : ''
  return { path, message: raw.message }
}

/** Parse `{path,message}[]` server issues out of typed errors / tool-error JSON. */
export function extractServerIssues(error: unknown): ServerIssue[] {
  const direct = isRecord(error) ? error.issues : undefined
  if (Array.isArray(direct)) return direct.map(issueFrom).filter((i): i is ServerIssue => !!i)
  const message = error instanceof Error ? error.message : undefined
  if (!message) return []
  try {
    const parsed: unknown = JSON.parse(message)
    if (Array.isArray(parsed)) return parsed.map(issueFrom).filter((i): i is ServerIssue => !!i)
    if (isRecord(parsed)) {
      for (const key of ['issues', 'errors'] as const) {
        const list = parsed[key]
        if (Array.isArray(list)) return list.map(issueFrom).filter((i): i is ServerIssue => !!i)
        if (isRecord(list)) {
          return Object.entries(list).flatMap(([path, v]) =>
            typeof v === 'string' ? [{ path, message: v }] : []
          )
        }
      }
    }
  } catch {
    return []
  }
  return []
}

/**
 * Map server issues onto TanStack Form fields by dotted path. Known fields
 * (present in `knownFields`, defaulting to an editable-field probe via the
 * form itself) receive meta errors; the rest are returned for a form-level
 * summary.
 */
export function applyServerIssues(
  form: FormLike,
  issues: readonly ServerIssue[],
  knownFields?: readonly string[]
): ServerIssue[] {
  const unmapped: ServerIssue[] = []
  const knownPaths = knownFields && new Set(knownFields)
  for (const issue of issues) {
    const known = knownPaths ? knownPaths.has(issue.path) : isKnownField(form, issue.path)
    if (!known) {
      unmapped.push(issue)
      continue
    }
    form.setFieldMeta(issue.path, ((
      meta:
        | {
            errors?: readonly unknown[]
            errorMap?: Record<string, unknown>
          }
        | undefined
    ) => {
      const base = meta ?? {}
      const serverErrors = Array.isArray(base.errorMap?.onServer)
        ? (base.errorMap.onServer as unknown[])
        : []
      return {
        ...base,
        errors: [...(base.errors ?? []), issue.message],
        errorMap: { ...(base.errorMap ?? {}), onServer: [...serverErrors, issue.message] }
      }
    }) as never)
  }
  return unmapped
}

function isKnownField(form: FormLike, path: string): boolean {
  try {
    if (form.getFieldInfo) return !!form.getFieldInfo(path)
  } catch {
    return false
  }
  return false
}
