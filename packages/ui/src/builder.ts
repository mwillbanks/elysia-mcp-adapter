import type { ComponentType } from 'react'
import type {
  DeclaredEntity,
  McpAppConfig,
  McpAppInit,
  McpUiTheme,
  RoutingDefaults,
  WidgetDefinition,
  WidgetOptions
} from './config.js'

/** Normalize an init literal into a complete config. Arrays/objects are copied, never aliased. */
export function createMcpApp(init: McpAppInit): McpAppConfig {
  return {
    name: init.name,
    ...(init.title !== undefined ? { title: init.title } : {}),
    ...(init.theme !== undefined ? { theme: { ...init.theme } } : {}),
    entities: [...(init.entities ?? [])],
    routes: [...(init.routes ?? [])],
    widgets: [...(init.widgets ?? [])],
    include: [...(init.include ?? [])],
    exclude: [...(init.exclude ?? [])],
    ...(init.routing !== undefined ? { routing: { ...init.routing } } : {}),
    ...(init.transport !== undefined ? { transport: init.transport } : {}),
    ...(init.registry !== undefined ? { registry: { ...init.registry } } : {})
  }
}

/** Declared-entity fragment for `createMcpApp({ entities: [...] })` / `.entity(...)`. */
export function crud(key: string, declared: Omit<DeclaredEntity, 'key'> = {}): DeclaredEntity {
  return { ...declared, key }
}

/** Widget fragment for `createMcpApp({ widgets: [...] })` / `.widget(...)`. */
export function widget(
  name: string,
  component: ComponentType<any>,
  opts: WidgetOptions = {}
): WidgetDefinition {
  return { ...opts, name, component }
}

/**
 * Fluent view over an `McpAppConfig`. Every method only appends to (or sets a
 * field on) the config object — no side effects, no module state — so the
 * chain and `createMcpApp({...})` produce identical config.
 */
export class McpAppBuilder {
  constructor(public readonly config: McpAppConfig) {}

  theme(theme: McpUiTheme): this {
    this.config.theme = { ...theme }
    return this
  }

  // fallow-ignore-next-line unused-class-member
  entity(entity: DeclaredEntity): this {
    this.config.entities.push(entity)
    return this
  }

  // fallow-ignore-next-line unused-class-member
  route(path: string, component: ComponentType<any>): this {
    this.config.routes.push({ path, component })
    return this
  }

  // fallow-ignore-next-line unused-class-member
  widget(name: string, component: ComponentType<any>, opts?: WidgetOptions): this {
    this.config.widgets.push(widget(name, component, opts))
    return this
  }

  include(...patterns: string[]): this {
    this.config.include.push(...patterns)
    return this
  }

  // fallow-ignore-next-line unused-class-member
  exclude(...patterns: string[]): this {
    this.config.exclude.push(...patterns)
    return this
  }

  routing(defaults: RoutingDefaults): this {
    this.config.routing = { ...this.config.routing, ...defaults }
    return this
  }

  // fallow-ignore-next-line unused-class-member
  registry(overrides: import('./crud/registry-parts.js').RegistryOverrides): this {
    this.config.registry = { ...this.config.registry, ...overrides }
    return this
  }

  build(): McpAppConfig {
    return this.config
  }
}

export function mcpApp(init: McpAppInit): McpAppBuilder {
  return new McpAppBuilder(createMcpApp(init))
}
