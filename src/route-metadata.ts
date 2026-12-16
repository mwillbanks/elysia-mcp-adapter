import { normalizeOptions } from './options.js'
import { getMcpRegistry } from './registry.js'
import { shouldExposeRoute } from './route-filters.js'
import { listRouteOperations } from './route-inspector.js'
import { composeRouteOutputSchema, normalizeRouteInputSchema } from './schema/compose.js'
import { ensureMcpState } from './state.js'
import type { AnyElysiaApp, McpRouteMetadata } from './types.js'

/**
 * Per-slot route schemas keyed by final (post-collision) tool name.
 * Route tools appear in the registry in operation order after explicit
 * tools, so joining exposed tool operations to route-sourced registry
 * tools by position yields the exact names the registry assigned.
 */
export function getMcpRouteMetadata(app: AnyElysiaApp): Map<string, McpRouteMetadata> {
  const options = ensureMcpState(app).pluginOptions ?? normalizeOptions()
  const routeTools = [...getMcpRegistry(app).tools.values()].filter(
    (tool) => tool.source === 'route'
  )
  const metadata = new Map<string, McpRouteMetadata>()
  let index = 0

  for (const operation of listRouteOperations(app)) {
    if (!shouldExposeRoute(operation, options)) continue
    const routeMcp = operation.mcp === false ? undefined : operation.mcp
    if ((routeMcp?.kind ?? options.defaultRouteKind) !== 'tool') continue

    const tool = routeTools[index++]
    if (!tool) break
    metadata.set(tool.name, {
      toolName: tool.name,
      method: operation.method,
      path: operation.path,
      paramsSchema: normalizeRouteInputSchema(operation, 'tool', 'params', options),
      querySchema: normalizeRouteInputSchema(operation, 'tool', 'query', options),
      bodySchema: normalizeRouteInputSchema(operation, 'tool', 'body', options),
      responseSchema: composeRouteOutputSchema(operation, 'tool', options)
    })
  }

  return metadata
}
