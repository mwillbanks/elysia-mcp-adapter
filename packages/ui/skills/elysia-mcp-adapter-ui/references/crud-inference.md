# CRUD, inference, and include

The manifest is built at resource-read time from the core registry plus
`getMcpRouteMetadata(app)` — route shapes win over tool names when they
conflict, and nested routes are never grouped into an entity.

Zero-config path: a canonical REST set (`GET /users`, `POST /users`,
`GET|PUT|DELETE /users/:id` exposed as `users.list|create|get|update|delete`)
infers one entity with all verbs, `idField: 'id'`, a `collectionKey` when
list payloads wrap the array (`{ users: [...] }`), and fields mapped from
the schemas (email → `email` widget, enum → `select`, boolean → `switch`,
required taken from the create body). Partial sets keep the verbs they
have and warn (`ambiguous-verb`, `ungrouped-route`, …) instead of guessing
writes.

Declared path: `crud(key, {...})` merges over the inferred entity —
explicit `tools` per verb, `idField`, `collectionKey`, `fields` overrides
(`label`, `widget`, `component`, `hidden`, `required`, `readOnly`,
`options`, `relation`), `columns` order, `views` (modes `page`/`dialog`/
`sheet`/`false`), per-verb `transport`, and `relations`. Unmentioned
fields keep inferred config. Declared tools that are not in the registry
produce `unknown-tool` warnings — check `manifest.warnings`.

Debugging: `inspectMcpUiManifest(app, def, principal?)` from
`@mwillbanks/elysia-mcp-adapter-ui/server` returns the manifest, warnings,
and `can`-stripped entries. Use it whenever an entity or verb is missing
before changing route or tool names.
