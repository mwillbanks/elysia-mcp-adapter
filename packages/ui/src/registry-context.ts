import { createContext, useContext } from 'react'
import type { McpAppConfig } from './config.js'
import type {
  FieldWidgetComponent,
  RegistryOverrides,
  ResolvedRegistry
} from './crud/registry-parts.js'
import type { ManifestEntity, ManifestField, McpUiManifest } from './manifest/types.js'
import type { McpUiClient } from './runtime/client.js'

/** Value carried by RegistryProvider; resolution itself lives in registry.tsx. */
export interface RegistryContextValue {
  manifest?: McpUiManifest
  client?: McpUiClient
  config?: McpAppConfig
  /** App-level resolved registry. */
  registry: ResolvedRegistry
  /** Raw app overrides (for consumers needing entity/field layers). */
  overrides: RegistryOverrides
  /** Resolved registry for one entity (app > entity > defaults). */
  forEntity(entity: ManifestEntity): ResolvedRegistry
  /**
   * Field widget for a field: per-field override (app `fields` map or declared
   * `fields[name].component`) > per-kind override > default. `custom` is false
   * when the default widget applies, so CRUD forms keep their built-in
   * relation/enum handling unless an override exists.
   */
  fieldWidgetFor(
    entity: ManifestEntity,
    field: ManifestField
  ): { component: FieldWidgetComponent; custom: boolean; perField: boolean }
}

export const RegistryContext = createContext<RegistryContextValue | null>(null)

export function useMcpUiRegistry(): RegistryContextValue {
  const value = useContext(RegistryContext)
  if (!value) throw new Error('useMcpUiRegistry must be used within <RegistryProvider>')
  return value
}

/** Optional variant for CRUD primitives, which also render without a provider. */
export function useOptionalMcpUiRegistry(): RegistryContextValue | null {
  return useContext(RegistryContext)
}
