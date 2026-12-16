export { createMcpApp, crud, McpAppBuilder, mcpApp, widget } from './builder.js'
export type {
  AppRouteDefinition,
  CanAction,
  CanContext,
  DeclaredEntity,
  DeclaredFieldOverride,
  DeclaredRelation,
  EntityCan,
  EntityRouteTemplates,
  EntityVerb,
  EntityViewMode,
  McpAppConfig,
  McpAppInit,
  McpTransport,
  RoutingDefaults,
  WidgetDefinition,
  WidgetOptions
} from './config.js'
export {
  defaultTheme,
  resolveTheme,
  themeCssVariables,
  themeToCssText,
  type McpUiTheme
} from './theme/index.js'
export {
  McpUiConnectionError,
  McpUiError,
  McpUiToolError,
  McpUiTransportError,
  normalizeToolResult,
  type ClientMode,
  type HostContext,
  type McpUiClient
} from './runtime/client.js'
export { createBridgeClient, useBridgeClient, type BridgeAppLike } from './runtime/bridge.js'
export { createHttpClient, type HttpClientOptions } from './runtime/http.js'
export { createRestClient, type RestClientOptions } from './runtime/rest.js'
export {
  McpUiProvider,
  invalidateEntityQueries,
  mcpQueryKey,
  stableStringify,
  useMcpInfinite,
  useMcpMutation,
  useMcpQuery,
  useMcpUiClient
} from './data/hooks.js'
