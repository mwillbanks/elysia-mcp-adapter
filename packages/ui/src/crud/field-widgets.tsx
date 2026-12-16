import { Input } from '../components/ui/input.js'
import { NULL_OPTION_VALUE } from '../data/form.js'
import { Select } from '../components/ui/select.js'
import { Switch } from '../components/ui/switch.js'
import type { FieldWidgetComponent, FieldWidgetProps } from './registry-parts.js'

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
    const options = field.options ?? (field.enum ?? []).map((v) => ({ value: v, label: String(v) }))
    // Encode a real null option distinctly from the string "null" so the two
    // stay selectable side by side (coerceValues decodes the sentinel).
    const encode = (v: unknown) => (v === null ? NULL_OPTION_VALUE : String(v))
    return (
      <Select
        id={id}
        value={value === null ? NULL_OPTION_VALUE : String(value ?? '')}
        disabled={disabled}
        onInput={(e) => onChange?.(e.currentTarget.value)}
      >
        <option value="">Select…</option>
        {options.map((o) => (
          <option key={encode(o.value)} value={encode(o.value)}>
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
  textarea: function DefaultTextareaFieldWidget({ id, value, onChange, disabled }) {
    return (
      <textarea
        id={id}
        className="flex min-h-[60px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={value === undefined || value === null ? '' : String(value)}
        disabled={disabled}
        onInput={(e) => onChange?.(e.currentTarget.value)}
      />
    )
  }
}
