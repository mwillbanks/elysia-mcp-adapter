export {
  applyServerCan,
  resolveServerPrincipal,
  type McpPrincipalLike,
  type ResolvePrincipal,
  type StrippedEntry
} from './can.js'
export {
  inspectMcpUiManifest,
  resolveUiManifest,
  type InspectMcpUiManifestResult,
  type McpAppDefinition
} from './inspect.js'
export {
  MCP_UI_MANIFEST_PLACEHOLDER,
  MCP_UI_SURFACE_PLACEHOLDER,
  registerMcpApp,
  type RegisterMcpAppOptions,
  type RegisterMcpAppResult,
  type StandaloneOptions
} from './register.js'
