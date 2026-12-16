# Builder

```ts
import { crud, mcpApp, widget } from '@mwillbanks/elysia-mcp-adapter-ui'

export default mcpApp({ name: 'admin', title: 'Admin' })
  .include('users.*')
  .entity(crud('orders', { fields: { total: { label: 'Order total' } } }))
  .widget('orders.track', OrderCard, { tool: 'orders.track' })
  .build()
```

`mcpApp(init)` returns a builder whose methods only append to one plain
`McpAppConfig` — `createMcpApp({...})` with `entities`/`widgets`/`include`
arrays produces identical config. There is no hidden app state.

- `.entity(crud(key, declared))` declares an entity fragment that merges
  over inference (see crud-inference.md).
- `.widget(name, component, { tool })` binds a component to a tool whose
  `structuredContent` feeds it.
- `.route(path, component)` adds a custom app route; `.routing({...})`
  sets `basePath` and per-view path templates; `.theme(...)` and
  `.registry(...)` set tokens and component overrides.
- `.include(...patterns)` / `.exclude(...patterns)` scope which inferred
  entities ship. Patterns match by segment (`users.*`) or entity key.
  **Scoping is mandatory**: an inferred entity with no matching include
  pattern is dropped from the manifest. This is deliberate — an admin
  surface must never silently absorb every REST resource on the server.
  Declared entities ship on their own declaration.

Pass the built config (or the builder, via its `.config`) to
`registerMcpApp` and `buildMcpApp`; both accept `McpAppDefinition`.
