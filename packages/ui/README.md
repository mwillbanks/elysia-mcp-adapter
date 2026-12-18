# `@mwillbanks/elysia-mcp-adapter-ui`

React UI surfaces for Elysia MCP servers: full MCP Apps, tool-linked widgets,
and schema-driven CRUD from one builder definition. The core adapter
(`@mwillbanks/elysia-mcp-adapter`) stays in charge of transport, validation,
hooks, and authorization.

This package ships TypeScript/React source via subpath exports (with generated
`.d.ts` produced on `prepack`), so components can be copied and overridden in
consumer repos. React, TanStack, and the core adapter are peer dependencies.

## Quick start

```tsx
// def.tsx
import { crud, mcpApp } from '@mwillbanks/elysia-mcp-adapter-ui'
import { OrderCard } from './order-card.js'

export default mcpApp({ name: 'admin', title: 'Admin' })
  // users: zero-config inferred entity — include() is the mandatory scoping step
  .include('users.*')
  // orders: declared entity with a field override + server-side `can`
  .entity(
    crud('orders', {
      fields: { total: { label: 'Order total' } },
      can: ({ action, scopes }) => action !== 'delete' || scopes.includes('orders:delete')
    })
  )
  .widget('orders.track', OrderCard, { tool: 'orders.track' })
  .build()
```

```ts
// build.ts — defModule is the primary widget path (imports stay intact)
import { fileURLToPath } from 'node:url'
import { buildMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/build'
import def from './def.js'

await buildMcpApp(def, {
  outdir: './dist/mcp-ui',
  defModule: fileURLToPath(new URL('./def.tsx', import.meta.url))
})
```

```ts
// server.ts
import { registerMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/server'

registerMcpApp(app, def, {
  html: { perSurface: { index: indexHtml, 'orders.track': widgetHtml } },
  standalone: { basePath: '/admin' } // also serve the app over plain HTTP
})
```

Server `can` is visibility only — it strips manifest entries per principal;
tools and routes still enforce authorization. Debug inference and `can`
hides with `inspectMcpUiManifest(app, def)` from
`@mwillbanks/elysia-mcp-adapter-ui/server`.

Subpaths: `.` (builder/config/theme/runtime/shell/data), `./server`,
`./build`, `./manifest`, `./styles.css`, `./crud`, `./widgets`, `./runtime`,
`./data`, `./shell`, `./registry`, `./routing`.

Runnable proof: `examples/ui-admin` (inferred + declared entities, widget,
standalone at `/admin`) and `examples/ui-widget` (widget-only) in the
repository. An Intent skill ships at `skills/elysia-mcp-adapter-ui`.
