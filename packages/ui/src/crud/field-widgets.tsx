import { highlightToHtml } from '@tanstack/highlight'
import { Markdown } from '@tanstack/markdown/react'
import { Input } from '../components/ui/input.js'
import { decodeOptionValue, encodeOptionValue, NULL_OPTION_VALUE } from '../data/form.js'
import { Select } from '../components/ui/select.js'
import { Switch } from '../components/ui/switch.js'
import type { ManifestField } from '../manifest/index.js'
import { fieldKindFor, type FieldWidgetComponent, type FieldWidgetProps } from './registry-parts.js'

/** Default field widgets by kind. Custom kinds fall back to `text`. */
function DefaultTextFieldWidget({ field, id, value, onChange, disabled }: FieldWidgetProps) {
  return (
    <Input
      id={id}
      type={field.format === 'password' ? 'password' : 'text'}
      value={value === undefined || value === null ? '' : String(value)}
      disabled={disabled}
      onInput={(e) => onChange?.(e.currentTarget.value)}
    />
  )
}

function typedInput(type: string): FieldWidgetComponent {
  return function TypedFieldWidget({ id, value, onChange, disabled }) {
    return (
      <Input
        id={id}
        type={type}
        // Native step validation (60s / 1) would block fractional numbers and
        // second/millisecond timestamps before submit; numeric coercion is ours.
        step={type === 'number' || type === 'datetime-local' ? 'any' : undefined}
        value={value === undefined || value === null ? '' : String(value)}
        disabled={disabled}
        onInput={(e) => onChange?.(e.currentTarget.value)}
      />
    )
  }
}

export const defaultFieldWidgets: Record<string, FieldWidgetComponent> = {
  text: DefaultTextFieldWidget,
  email: typedInput('email'),
  password: typedInput('password'),
  date: typedInput('date'),
  datetime: typedInput('datetime-local'),
  number: typedInput('number'),
  select: function DefaultSelectFieldWidget({ field, id, value, onChange, disabled }) {
    // Rendered set = enum ∪ declared options (matching decode/validation);
    // declared labels win for shared values, enum-only values append.
    const byEncoded = new Map<string, { value: unknown; label: string }>()
    for (const v of field.enum ?? []) {
      byEncoded.set(encodeOptionValue(field, v), {
        value: v,
        label: v === null ? '(null)' : String(v)
      })
    }
    for (const o of field.options ?? []) {
      byEncoded.set(encodeOptionValue(field, o.value), { value: o.value, label: o.label })
    }
    const options = [...byEncoded.values()]
    return (
      <Select
        id={id}
        value={
          value === null
            ? decodeOptionValue(field, null).found
              ? NULL_OPTION_VALUE
              : ''
            : value === undefined
              ? ''
              : String(value)
        }
        disabled={disabled}
        onInput={(e) => onChange?.(e.currentTarget.value)}
      >
        <option value="">Select…</option>
        {options.map((o) => (
          <option key={encodeOptionValue(field, o.value)} value={encodeOptionValue(field, o.value)}>
            {o.label}
          </option>
        ))}
      </Select>
    )
  },
  switch: function DefaultSwitchFieldWidget({ field, id, value, onChange, disabled }) {
    return (
      <Switch
        id={id}
        aria-label={field.label}
        checked={value === true}
        disabled={disabled}
        onCheckedChange={(v) => onChange?.(v)}
      />
    )
  },
  textarea: function DefaultTextareaFieldWidget({ field, id, value, onChange, disabled }) {
    return (
      <textarea
        id={id}
        aria-label={field.label}
        className="flex min-h-[60px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={value === undefined || value === null ? '' : String(value)}
        disabled={disabled}
        onInput={(e) => onChange?.(e.currentTarget.value)}
      />
    )
  },
  code: function DefaultCodeFieldWidget({ value }: FieldWidgetProps) {
    const code = value === undefined || value === null ? '' : String(value)
    return (
      <pre
        className="overflow-x-auto rounded-md border border-input bg-muted p-3 text-sm"
        dangerouslySetInnerHTML={{ __html: highlightToHtml(code) }}
      />
    )
  },
  markdown: function DefaultMarkdownFieldWidget({ value }: FieldWidgetProps) {
    const text = value === undefined || value === null ? '' : String(value)
    return <Markdown>{text}</Markdown>
  }
}

/** Display widget for a field's kind. Input-kind defaults (email, select,
 * switch, …) are excluded: they are form controls, not read renderers. */
const DISPLAY_WIDGET_KINDS = new Set(['code', 'markdown'])

export function widgetForField(field: ManifestField): FieldWidgetComponent | undefined {
  const kind = fieldKindFor(field)
  return DISPLAY_WIDGET_KINDS.has(kind) ? defaultFieldWidgets[kind] : undefined
}
