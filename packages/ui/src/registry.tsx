import { useMemo, type CSSProperties, type ReactNode } from 'react'
import type { McpAppConfig } from './config.js'
import type { RegistryOverrides } from './crud/registry-parts.js'
import type { McpUiManifest } from './manifest/types.js'
import type { McpUiClient } from './runtime/client.js'
import { RegistryContext } from './registry-context.js'
import { buildRegistryContextValue, defaultRegistry, resolveRegistry } from './registry-resolve.js'
import { resolveTheme, themeCssVariables, type McpUiTheme } from './theme/index.js'

export { useMcpUiRegistry, useOptionalMcpUiRegistry } from './registry-context.js'
export type { RegistryContextValue } from './registry-context.js'
export { defaultRegistry, resolveRegistry } from './registry-resolve.js'
export type {
  CrudRegistryParts,
  DataTableProps,
  DetailSectionProps,
  DialogPartProps,
  EmptyStateProps,
  ErrorStateProps,
  FieldKind,
  FieldWidgetComponent,
  FieldWidgetProps,
  FormLayoutProps,
  LoadingStateProps,
  McpUiRegistry,
  NavItem,
  RegistryOverrides,
  ResolvedRegistry,
  ShellProps,
  SidebarProps,
  SlotComponent,
  SlotProps
} from './crud/registry-parts.js'
export { fieldKindFor } from './crud/registry-parts.js'

export interface RegistryProviderProps {
  /** App-level overrides. */
  registry?: RegistryOverrides
  manifest?: McpUiManifest
  client?: McpUiClient
  config?: McpAppConfig
  children?: ReactNode
}

/** Provides the resolved component registry (app > entity > field > defaults). */
export function RegistryProvider({
  registry,
  manifest,
  client,
  config,
  children
}: RegistryProviderProps) {
  const value = useMemo(
    () => buildRegistryContextValue({ overrides: registry, manifest, client, config }),
    [registry, manifest, client, config]
  )
  return <RegistryContext.Provider value={value}>{children}</RegistryContext.Provider>
}

export interface ThemedRootProps {
  theme?: McpUiTheme
  /** Explicit dark override; otherwise host/client theme decides. */
  dark?: boolean
  hostTheme?: string
  client?: McpUiClient
  className?: string
  children?: ReactNode
}

/**
 * Scoped theme root: emits token CSS variables on this element only and sets
 * `data-mcp-ui-theme` from the host light/dark selection. Host `dark` (via
 * HostContext `theme: 'dark'`) flips the attribute and selects the `dark`
 * token layer. No global CSS is touched.
 */
export function ThemedRoot({
  theme,
  dark,
  hostTheme,
  client,
  className = '',
  children
}: ThemedRootProps) {
  const isDark = dark ?? (hostTheme === 'dark' || client?.host.theme === 'dark')
  const style = themeCssVariables(resolveTheme(theme, isDark ? 'dark' : 'light')) as CSSProperties
  return (
    <div
      data-mcp-ui-theme={isDark ? 'dark' : 'light'}
      className={`${isDark ? 'dark ' : ''}${className}`}
      style={style}
    >
      {children}
    </div>
  )
}
