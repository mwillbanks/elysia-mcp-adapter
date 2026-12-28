import { getMcpRegistry, getMcpRouteMetadata } from '@mwillbanks/elysia-mcp-adapter'
import type { Elysia } from 'elysia'
import type { McpAppConfig } from '../config.js'
import { buildManifest } from '../manifest/index.js'
import type { ManifestWarning, McpUiManifest } from '../manifest/types.js'
import { applyServerCan, type McpPrincipalLike, type StrippedEntry } from './can.js'

export type McpAppDefinition = McpAppConfig | { readonly config: McpAppConfig }

export function resolveAppConfig(def: McpAppDefinition): McpAppConfig {
  return 'config' in def && def.config ? def.config : (def as McpAppConfig)
}

export interface InspectMcpUiManifestResult {
  manifest: McpUiManifest
  warnings: ManifestWarning[]
  stripped: StrippedEntry[]
}

export async function resolveUiManifest(
  app: typeof Elysia.prototype,
  config: McpAppConfig,
  principal?: McpPrincipalLike
): Promise<{ manifest: McpUiManifest; stripped: StrippedEntry[] }> {
  const manifest = buildManifest({
    config,
    tools: getMcpRegistry(app as never).tools.values(),
    routeMeta: getMcpRouteMetadata(app as never)
  })
  return applyServerCan(manifest, config, principal)
}

/** Dev-tooling view of one principal's manifest: what ships, plus what `can` hid. */
export async function inspectMcpUiManifest(
  app: typeof Elysia.prototype,
  def: McpAppDefinition,
  principal?: McpPrincipalLike
): Promise<InspectMcpUiManifestResult> {
  const { manifest, stripped } = await resolveUiManifest(app, resolveAppConfig(def), principal)
  return { manifest, warnings: manifest.warnings, stripped }
}
