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
  /** Dark-mode overrides, selected when the host reports a dark theme. */
  dark?: McpUiTheme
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

/** Package-level dark defaults, layered under a per-app `dark` override. */
export const defaultDarkTheme: Readonly<McpUiTheme> = Object.freeze({
  background: '#0a0a0a',
  foreground: '#fafafa',
  card: '#0a0a0a',
  cardForeground: '#fafafa',
  popover: '#0a0a0a',
  popoverForeground: '#fafafa',
  primary: '#fafafa',
  primaryForeground: '#171717',
  secondary: '#262626',
  secondaryForeground: '#fafafa',
  muted: '#262626',
  mutedForeground: '#a3a3a3',
  accent: '#262626',
  accentForeground: '#fafafa',
  border: '#262626',
  input: '#262626'
})

function applyTokens(target: McpUiTheme, theme: McpUiTheme | undefined): void {
  for (const [token, value] of Object.entries(theme ?? {}) as [keyof McpUiTheme, string][]) {
    if (value !== undefined && token !== 'dark') target[token] = value
  }
}

/**
 * Merge a per-app theme over the package default. Undefined tokens fall back
 * to the default. With mode `'dark'`, the dark defaults and the theme's own
 * `dark` overrides layer on top (host light/dark selects this).
 */
export function resolveTheme(theme?: McpUiTheme, mode: 'light' | 'dark' = 'light'): McpUiTheme {
  const resolved: McpUiTheme = { ...defaultTheme }
  applyTokens(resolved, theme)
  if (mode === 'dark') {
    applyTokens(resolved, defaultDarkTheme)
    applyTokens(resolved, theme?.dark)
  }
  return resolved
}
