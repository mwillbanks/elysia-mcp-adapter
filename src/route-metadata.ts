import { normalizeOptions } from './options.js'
import { getMcpRegistry } from './registry.js'
import {
  composeRouteOutputSchema,
  normalizeRouteInputSchema,
  routeInputSchemaForSlot
} from './schema/compose.js'
import { ensureMcpState } from './state.js'
import type { AnyElysiaApp, McpRouteMetadata } from './types.js'

/**
 * Per-slot route schemas keyed by final (post-collision) tool name.
 * Joins each registry tool to its operation via the `route` reference
 * set by `createRouteTool`, so filtering, explicit tools, and name
 * collisions cannot shift the association.
 */
export function getMcpRouteMetadata(app: AnyElysiaApp): Map<string, McpRouteMetadata> {
  const options = ensureMcpState(app).pluginOptions ?? normalizeOptions()
  const metadata = new Map<string, McpRouteMetadata>()

  for (const tool of getMcpRegistry(app).tools.values()) {
    const operation = tool.route
    if (!operation) continue
    metadata.set(tool.name, {
      toolName: tool.name,
      method: operation.method,
      path: operation.path,
      // Same predicate invocation uses: only a normalized (object-producing)
      // override flattens; boolean/non-object overrides normalize away.
      inputMode:
        routeInputSchemaForSlot(operation, 'input', options) !== undefined
          ? 'flatten'
          : options.inputMode,
      paramsSchema: normalizeRouteInputSchema(operation, 'tool', 'params', options),
      querySchema: normalizeRouteInputSchema(operation, 'tool', 'query', options),
      bodySchema: normalizeRouteInputSchema(operation, 'tool', 'body', options),
      responseSchema: composeRouteOutputSchema(operation, 'tool', options)
    })
  }

  return metadata
}
