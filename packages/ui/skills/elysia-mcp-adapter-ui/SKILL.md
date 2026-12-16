---
name: elysia-mcp-adapter-ui
description: Use when adding @mwillbanks/elysia-mcp-adapter-ui surfaces to an Elysia MCP server — schema-driven CRUD apps, tool-linked widgets, standalone admin serving, manifest inference/scoping, or the server-side `can` visibility boundary.
license: MIT
metadata:
  type: core
  library: '@mwillbanks/elysia-mcp-adapter-ui'
  library_version: '0.1.0'
sources:
  - packages/ui/README.md
  - website/content/docs/extensions/apps/ui-package.mdx
  - examples/ui-admin/def.tsx
  - examples/ui-admin/server.ts
  - examples/ui-widget/def.tsx
---

# Elysia MCP Adapter UI

One definition (`mcpApp(...).build()`) drives three surfaces: an iframe MCP
App, a standalone app served by Elysia at a base path, and tool-linked
widgets. The core adapter stays in charge of transport, validation, hooks,
and authorization; this package only builds the manifest and the React
surfaces that consume it.

Open the reference that matches the task:

- [Builder](references/builder.md) for `mcpApp`/`createMcpApp`, `crud`,
  `widget`, and mandatory `include` scoping.
- [CRUD, inference, and include](references/crud-inference.md) for
  zero-config inferred entities, declared overrides, and field merging.
- [The `can` boundary](references/can-boundary.md) for server visibility vs.
  real tool authorization, and principal resolution.
- [Transports](references/transports.md) for bridge (host), HTTP MCP, and
  REST client paths, plus the data hooks.
- [Widgets and builds](references/widgets-build.md) for `useWidget`,
  `buildMcpApp`, the `defModule` primary path, and `registerMcpApp`.

Rules that bite if ignored:

- Inferred entities never ship unscoped: `.include('users.*')` (or an
  explicit `exclude` decision via `inspectMcpUiManifest`) is required.
- Server `can` is visibility only. Tools and routes still enforce
  authorization; never treat a stripped manifest entry as a security gate.
- Build with components through `defModule` (required whenever the config
  carries widgets/routes/overrides or client `can`); `buildMcpApp` throws
  without it instead of embedding component source that breaks on imports.

Verify with `inspectMcpUiManifest(app, def, principal)` (inferred entities,
warnings, stripped-by-`can` hides) and by exercising the opener tool call
and one list call through the mounted MCP endpoint before handing off.
