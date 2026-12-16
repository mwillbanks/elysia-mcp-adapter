import { useMcpAllRows } from '../data/hooks.js'
import { decodeOptionValue, encodeOptionValue } from '../data/form.js'
import type { ManifestEntity, ManifestField, ManifestRelation } from '../manifest/index.js'
import { Select } from '../components/ui/select.js'
import type { Row } from '../data/table.js'

function optionLabel(item: Row, relation: ManifestRelation): string {
  const labelField = relation.labelField ?? 'name'
  const v = item[labelField] ?? item.title ?? item[relation.targetField]
  return v === undefined ? String(item[relation.targetField] ?? '') : String(v)
}

function isCurrentMissing(
  items: readonly Row[],
  relation: ManifestRelation,
  value: unknown
): boolean {
  if (value === null || value === undefined || value === '') return false
  return !items.some(
    (item) =>
      item[relation.targetField] === value || String(item[relation.targetField]) === String(value)
  )
}

/**
 * Display encoding follows the matched option's own id (cross-type FK
 * `1` vs `"1"`); form state keeps the record's typed value untouched.
 * `undefined` is the clear signal, never a genuine id: it must not
 * exact-match rows that lack the target field. Clear-looking values
 * (''/null) display their genuine option when an item exactly matches;
 * only unmatched ones fall back to the placeholder.
 */
function relationDisplayValue(
  items: readonly Row[],
  relation: ManifestRelation,
  value: unknown,
  encodeId: (v: unknown) => string
): string {
  const exactItem =
    value === undefined ? undefined : items.find((item) => item[relation.targetField] === value)
  if (exactItem) return encodeId(exactItem[relation.targetField])
  if (value === null || value === undefined || value === '') return ''
  const matchedItem = items.find((item) => String(item[relation.targetField]) === String(value))
  return encodeId(matchedItem ? matchedItem[relation.targetField] : value)
}

export function RelationSelect({
  related,
  relation,
  id,
  value,
  onChange
}: {
  related: ManifestEntity
  relation: ManifestRelation
  id: string
  value: unknown
  onChange(value: unknown): void
}) {
  const query = useMcpAllRows(related)
  const items = (query.data ?? []) as Row[]
  // Option values go through the shared codec with the fetched id set as the
  // enum: cross-type collisions (1 vs "1") stay distinct DOM values, and
  // onChange decodes back to the typed id.
  const idField = {
    name: relation.field,
    type: 'string',
    label: relation.field,
    required: false,
    enum: items.map((i) => i[relation.targetField])
  } as ManifestField
  const encodeId = (v: unknown) => encodeOptionValue(idField, v)

  const handleInput = (raw: string): void => {
    // Placeholder is a clear signal (undefined), distinct from a
    // genuine '' id, which arrives decoded from its escaped DOM value.
    if (raw === '') {
      onChange(undefined)
      return
    }
    const decoded = decodeOptionValue(idField, raw)
    onChange(decoded.found ? decoded.value : raw)
  }

  return (
    <>
      {query.error ? (
        <p role="alert" className="text-sm text-destructive">
          {query.error instanceof Error ? query.error.message : 'Could not load options'}
        </p>
      ) : null}
      <Select
        id={id}
        value={relationDisplayValue(items, relation, value, encodeId)}
        onInput={(e) => handleInput(e.currentTarget.value)}
      >
        <option value="">Select…</option>
        {isCurrentMissing(items, relation, value) ? (
          <option value={encodeId(value)}>{String(value)}</option>
        ) : null}
        {items.map((item) => (
          <option
            key={encodeId(item[relation.targetField])}
            value={encodeId(item[relation.targetField])}
          >
            {optionLabel(item, relation)}
          </option>
        ))}
      </Select>
    </>
  )
}
