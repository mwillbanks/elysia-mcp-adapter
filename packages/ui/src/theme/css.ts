import type { McpUiTheme } from './tokens.js'

const tokenVariables: Record<Exclude<keyof McpUiTheme, 'dark'>, string> = {
  background: '--background',
  foreground: '--foreground',
  card: '--card',
  cardForeground: '--card-foreground',
  popover: '--popover',
  popoverForeground: '--popover-foreground',
  primary: '--primary',
  primaryForeground: '--primary-foreground',
  secondary: '--secondary',
  secondaryForeground: '--secondary-foreground',
  muted: '--muted',
  mutedForeground: '--muted-foreground',
  accent: '--accent',
  accentForeground: '--accent-foreground',
  destructive: '--destructive',
  destructiveForeground: '--destructive-foreground',
  border: '--border',
  input: '--input',
  ring: '--ring',
  radius: '--radius',
  fontSans: '--font-sans',
  fontMono: '--font-mono'
}

/** CSS custom properties for the tokens defined on `theme` (undefined tokens are omitted). */
export function themeCssVariables(theme: McpUiTheme): Record<string, string> {
  const variables: Record<string, string> = {}

  for (const [token, variable] of Object.entries(tokenVariables) as [
    Exclude<keyof McpUiTheme, 'dark'>,
    string
  ][]) {
    const value = theme[token]
    if (value !== undefined) variables[variable] = value
  }

  return variables
}

/** A CSS rule assigning `theme`'s variables under `selector` (default `:root`). */
export function themeToCssText(theme: McpUiTheme, selector = ':root'): string {
  const declarations = Object.entries(themeCssVariables(theme))
    .map(([variable, value]) => `  ${variable}: ${value};`)
    .join('\n')

  return `${selector} {\n${declarations}\n}`
}
