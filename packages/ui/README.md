# `@mwillbanks/elysia-mcp-adapter-ui`

React UI surfaces for Elysia MCP servers: full MCP Apps, tool-linked widgets, and
schema-driven CRUD from one builder definition.

This package ships TypeScript/React source via subpath exports (with generated
`.d.ts` produced on `prepack`), so components can be copied and overridden in
consumer repos. React, TanStack, and the core adapter are peer dependencies.

```ts
import { crud, mcpApp } from '@mwillbanks/elysia-mcp-adapter-ui'

export const admin = mcpApp({ name: 'admin', title: 'Admin' })
  .entity(crud('users', { tools: { list: 'users.list', get: 'users.get' } }))
  .include('users.*')
  .build()
```

Subpaths: `.` (builder/config/theme), `./server`, `./build`, `./manifest`,
`./styles.css`, `./crud`, `./widgets`.

Status: package skeleton (builder, config, theme). Server registration, manifest
inference, runtime transports, and generated CRUD views land in subsequent tasks.
