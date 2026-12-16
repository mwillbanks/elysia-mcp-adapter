/** Per-app theme tokens, keyed by shadcn CSS-variable names (without the `--` prefix). */
export interface McpUiTheme {
  background?: string
  foreground?: string
  card?: string
  cardForeground?: string
  popover?: string
  popoverForeground?: string
  primary?: string
  primaryForeground?: string
  secondary?: string
  secondaryForeground?: string
  muted?: string
  mutedForeground?: string
  accent?: string
  accentForeground?: string
  destructive?: string
  destructiveForeground?: string
  border?: string
  input?: string
  ring?: string
  radius?: string
  fontSans?: string
  fontMono?: string
}

/** Package-level default theme. Plain frozen constant; per-app themes layer over it via `resolveTheme`. */
export const defaultTheme: Readonly<McpUiTheme> = Object.freeze({
  background: '#ffffff',
  foreground: '#171717',
  card: '#ffffff',
  cardForeground: '#171717',
  popover: '#ffffff',
  popoverForeground: '#171717',
  primary: '#171717',
  primaryForeground: '#fafafa',
  secondary: '#f5f5f5',
  secondaryForeground: '#171717',
  muted: '#f5f5f5',
  mutedForeground: '#737373',
  accent: '#f5f5f5',
  accentForeground: '#171717',
  destructive: '#ef4444',
  destructiveForeground: '#fafafa',
  border: '#e5e5e5',
  input: '#e5e5e5',
  ring: '#a3a3a3',
  radius: '0.625rem',
  fontSans: 'ui-sans-serif, system-ui, sans-serif',
  fontMono: 'ui-monospace, monospace'
})

/** Merge a per-app theme over the package default. Undefined tokens fall back to the default. */
export function resolveTheme(theme?: McpUiTheme): McpUiTheme {
  const resolved: McpUiTheme = { ...defaultTheme }

  for (const [token, value] of Object.entries(theme ?? {}) as [keyof McpUiTheme, string][]) {
    if (value !== undefined) resolved[token] = value
  }

  return resolved
}
