# `@mwillbanks/elysia-mcp-adapter-ui` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship an optional `@mwillbanks/elysia-mcp-adapter-ui` package that generates customizable MCP Apps, standalone Elysia-served apps, and tool-linked widgets — including schema-inferred CRUD — from one builder definition.

**Architecture:** A hybrid builder accumulates plain serializable-except-components config. On the server, `registerMcpApp` generates a per-session entity manifest from the live core registry (inference merged under declaration, mandatory opt-in inclusion, server-side `can` stripping) and injects it into self-contained HTML resources built per-surface by default. On the client, one transport interface (bridge / MCP-HTTP / direct-REST adapters) feeds TanStack Query/Table/Form wrappers; generated views render through a replaceable component registry whose defaults are the lazy theme+slots layer.

**Tech Stack:** Bun 1.4.5 (`bun build`, `bun test`, `bun fmt`, `bun check`), TypeScript ≥5.8 (repo pins TS 7), Elysia `^1.4.0 || ^2.0.0-rc.5`, React 19, Tailwind CSS v4 + `bun-plugin-tailwind`, `@modelcontextprotocol/ext-apps`, TanStack Query/Table/Form/Router/Pacer/Hotkeys, shadcn-style source components vendored under `packages/ui/src/components/ui/`.

**Spec:** `docs/superpowers/specs/2026-12-15-elysia-mcp-adapter-ui-design.md`

## Global Constraints

- Node.js `>=22.18`; Bun `1.4.5` tested baseline; TypeScript `>=5.8`; native ESM-only package output.
- Preserve Elysia semantics: route-backed MCP calls go through `app.handle(new Request(...))`; never invoke route handlers directly. UI package must not bypass parsing, validation, hooks, guards, auth, or error handling.
- Keep base package (`src/`) protocol-focused; no second application framework inside either package.
- Builder calls are config-shaped only (no imperative side effects mid-chain). No global mutable theme singleton; theme is per-app with optional package default beneath.
- MCP “resource” means the `ui://` HTML artifact. Entity definitions are `.entity()` / `crud()`, never `.resource()`.
- App inclusion is mandatory/opt-in: no inferred entity enters a manifest unless declared or matched by `.include(...)` (minus `.exclude(...)`).
- Inference is conservative: route shape primary for route-backed tools, name prefix fallback; mutations only on unambiguous groups; ambiguity degrades to read-only + warning; nested routes ungrouped in v1.
- `can` is visibility only. Server-side `can` strips existence in the manifest; client-side `can` refines per-record; tools/routes remain the enforcement. Tool `authorization.requiredScopes` continues to be enforced by the core dispatcher regardless of `can`.
- Security defaults inherited: Origin validation, no model-controlled headers/cookies/credentials, credential response-header redaction, binary output disabled by default. Manifest must never contain credential values.
- Shipped UI is TypeScript/React source via subpath exports with generated `.d.ts` alongside; React/TanStack/core adapter are peers, not bundled deps (single-file HTML builds inline them anyway).
- UI HTML builds must produce exactly one self-contained `.html` per surface (per-surface default) — reuse the verifier pattern in `scripts/verify-app-build.ts` / `examples/apps-react/build.ts`.
- Repo gates per task as applicable: `bun run lint`, `bun run typecheck`, `bun test`, `bun run fallow`, `bun run build`; commits are Conventional Commits (husky commitlint + fmt).

## Review Focus

1. **Irregular list/record payloads** (bare array, `{items}`, `{users}`, cursor/page shapes, text-only tool results): extraction must normalize identically across bridge/MCP-HTTP/REST or every generated CRUD view breaks differently per transport — owned by Tasks 3 and 6 tests.
2. **Ambiguous inference groups** (name vs route disagreement, partial verb sets): a wrong grouping wires mutation forms to the wrong tool — must degrade read-only, never guess writes — owned by Task 3 tests.
3. **Multi-app shared server bleed**: entities from app B appearing in app A's manifest when only A was included — owned by Tasks 3 and 4 tests.
4. **No-auth-context and async server `can`**: with neither auth extension nor resolver, manifest generation must still succeed (allow-by-default visibility) while tool enforcement still denies — owned by Task 4 tests.
5. **Surface/manifest injection under host caching**: shared-bundle mode must never serve app A's injected manifest/surface for app B's URI; per-surface mode is the safe default — owned by Tasks 4 and 5 tests.

## File Map

Core repo:

- Modify: `src/route-inspector.ts` (reuse `listRouteOperations`, `routeSchemaSources`)
- Create: `src/route-metadata.ts` — additive route-metadata-by-tool-name helper
- Modify: `src/index.ts` (export helper + types), `src/types.ts` (metadata types only)
- Test: `test/route-metadata.test.ts`

New package `packages/ui/`:

- `package.json`, `tsconfig.json`, `README.md`
- `src/index.ts` — public client entry: `mcpApp`, `createMcpApp`, `mountMcpApp`
- `src/config.ts` — config types the builder accumulates into (theme, entities, routes, widgets, includes/excludes, routing defaults)
- `src/builder.ts` — `mcpApp()` / `createMcpApp()` builder + `crud()` / `widget()` helpers
- `src/theme/` — theme tokens → Tailwind v4/shadcn CSS variables; `theme.css` entry
- `src/manifest/types.ts` — manifest wire types shared server↔client (no React imports)
- `src/manifest/infer.ts` — conservative inference from registry tools + route metadata
- `src/manifest/merge.ts` — declared-over-inferred merge, include/exclude scoping, view allowlist intersection
- `src/manifest/extract.ts` — canonical payload extraction (shared by all transports)
- `src/server/register.ts` — `registerMcpApp(app, def, options)`: opener tool, `ui://` resources, manifest injection at read, standalone routes
- `src/server/can.ts` — server `can` context assembly (auth-extension principal / standalone resolver), async support
- `src/server/inspect.ts` — dev inspect output (inferred entities, warnings, stripped hides)
- `src/build/index.ts` — `buildMcpApp(def, options)` Bun.build helpers (per-surface + shared)
- `src/runtime/client.ts` — client interface types + host context
- `src/runtime/bridge.ts`, `src/runtime/http.ts`, `src/runtime/rest.ts` — adapters
- `src/data/hooks.ts` — `useMcpQuery`, `useMcpInfinite`, `useMcpMutation` over TanStack Query
- `src/data/table.ts`, `src/data/form.ts` — table-state mapping, JSON-Schema→form validator + server-issue→field mapping
- `src/shell/` — app shell/sidebar/menus/layout (registry defaults)
- `src/components/ui/` — vendored shadcn-style primitives (source)
- `src/crud/` — generated list/detail/create/update/delete views + registry parts
- `src/registry.tsx` — component registry context (slots/parts/whole-view overrides)
- `src/widgets/` — widget runtime, context hook, agent-loop verbs
- `src/standalone.ts` — standalone boot (path routing, transport selection)
- `test/` — `bun:test` suites mirroring src areas; DOM tests with happy-dom where needed (as in ContextRx `packages/mcp-apps`)

Repo-level:

- Modify: root `package.json` (workspace entry `packages/ui`), `release-please-config.json` (packages/ui entry — default independent versioning)
- Create: `examples/ui-admin/`, `examples/ui-widget/` (workspace examples with build/typecheck/smoke scripts mirroring `examples/apps-react`)
- Create: `skills/elysia-mcp-adapter-ui/SKILL.md` (+ references) shipped in the UI package `files`
- Modify: `CHANGELOG.md` (`[Unreleased]`), `website/content/docs/` (UI guide pages)

---

### Task 1: Core route-metadata helper

**Files:**
- Create: `src/route-metadata.ts`, `test/route-metadata.test.ts`
- Modify: `src/index.ts`, `src/types.ts` (additive types only)

**Interfaces:**
- Consumes: `listRouteOperations(app)` and `routeSchemaSources(op, key)` from `src/route-inspector.ts`; `getMcpRegistry(app)` from `src/registry.ts`; existing JSON-Schema normalization in `src/schema/normalize.ts`.
- Produces: `getMcpRouteMetadata(app): Map<string, McpRouteMetadata>` keyed by final post-collision tool name, where `McpRouteMetadata = { toolName, method, path, paramsSchema?, querySchema?, bodySchema?, responseSchema? }` (normalized JSON Schemas, undefined when absent). Exported from package root.

- [ ] **Step 1: Write the failing test** — fixture Elysia app with `GET /users/:id` (params+query schemas), `POST /users` (body schema), a route with `mcp: { inputSchema }` override, an explicit `.mcpTool()` (must be absent from the map), and a name-collision pair resolved by suffix (metadata keyed under the suffixed final name). Assert method/path/per-slot schemas for each.
- [ ] **Step 2: Run test to verify it fails** — `bun test test/route-metadata.test.ts` → FAIL (function not defined).
- [ ] **Step 3: Implement `getMcpRouteMetadata(app)`** in `src/route-metadata.ts`. Join operations to registry route tools by recomputing the name the registry assigned (same resolver + `uniqueName` logic position); fetch per-slot schemas via `routeSchemaSources` + existing normalization. Do not mutate `McpToolDefinition` shapes.
- [ ] **Step 4: Run test to verify it passes** — `bun test test/route-metadata.test.ts` → PASS; also `bun run typecheck`.
- [ ] **Step 5: Commit** — `feat(core): expose route metadata by tool name for UI package`.

### Task 2: UI package skeleton, builder/config, theme

**Files:**
- Create: `packages/ui/package.json`, `packages/ui/tsconfig.json`, `packages/ui/src/config.ts`, `packages/ui/src/builder.ts`, `packages/ui/src/index.ts`, `packages/ui/src/theme/*`, `packages/ui/test/builder.test.ts`
- Modify: root `package.json` workspaces

**Interfaces:**
- Consumes: nothing from Tasks 3+; peer deps declared: `react`, `react-dom`, `@tanstack/react-query`, `@tanstack/react-table`, `@tanstack/react-form`, `@tanstack/react-router`, `@tanstack/react-pacer`, `@tanstack/react-hotkeys`, `@mwillbanks/elysia-mcp-adapter`, `@modelcontextprotocol/ext-apps`.
- Produces: `mcpApp(init: McpAppInit): McpAppBuilder`; `createMcpApp(init): McpAppConfig` (same object, builder is a view over it); builder methods `.theme(t)`, `.entity(e)`, `.route(path, component)`, `.widget(name, component, opts?)`, `.include(...patterns)`, `.exclude(...patterns)`, `.routing(defaults)`, `.build()` (returns config); `crud(key, declared?)` and `widget(name, component, opts?)` helpers returning plain config fragments. Exports map: `.`, `./server`, `./build`, `./manifest`, `./styles.css` (→ `src/theme/theme.css`), `./crud`, `./widgets`. Package `files` ships `src` TSX + generated `.d.ts` tree + `skills/`; `prepack` runs typecheck + declaration emit.

- [ ] **Step 1: Write the failing test** — build an app via the fluent chain from the spec sketch, assert the resulting config deep-equals the equivalent `createMcpApp({...})` literal; assert include/exclude patterns accumulate in order; assert a second app's theme does not mutate the first (no singleton).
- [ ] **Step 2: Run test to verify it fails** — `bun test packages/ui/test/builder.test.ts` → FAIL.
- [ ] **Step 3: Implement** `config.ts` types + `builder.ts` accumulation methods + `theme/` tokens→CSS-variable mapping (Tailwind v4 `@theme`, shadcn var names) + `package.json` exports/peers. Keep builder methods pure appends to config arrays/objects.
- [ ] **Step 4: Run test to verify it passes** — builder test PASS; `bun run typecheck` in `packages/ui`.
- [ ] **Step 5: Commit** — `feat(ui): add package skeleton with builder, config, and theme tokens`.

### Task 3: Manifest types, conservative inference, merge/scoping, extraction

**Files:**
- Create: `packages/ui/src/manifest/types.ts`, `infer.ts`, `merge.ts`, `extract.ts`, `packages/ui/test/manifest-infer.test.ts`, `packages/ui/test/manifest-merge.test.ts`, `packages/ui/test/manifest-extract.test.ts`

**Interfaces:**
- Consumes: `McpToolDefinition[]` (name/title/description/inputSchema/outputSchema/annotations/source/app) from `getMcpRegistry`; `Map<string, McpRouteMetadata>` from Task 1; declared entity fragments from Task 2 config.
- Produces: `McpUiManifest = { version: 1, app: { name, title? }, entities: ManifestEntity[], warnings: ManifestWarning[] }`; `ManifestEntity = { key, title, idField, collectionKey?, tools: Partial<Record<Verb, string>>, routeOps: Partial<Record<Verb, McpRouteMetadata>>, fields: ManifestField[], relations: ManifestRelation[], views: ResolvedViews, transports: Partial<Record<Verb, 'mcp'|'rest'>> }`; `inferEntities(tools, routeMeta): { entities, warnings }`; `buildManifest({ config, tools, routeMeta }): McpUiManifest` (merge + include/exclude + view intersection); `extractList(entity, payload): { items, page?, total?, nextCursor? }` and `extractRecord(entity, payload): unknown` implementing the canonical rule (structuredContent → text-JSON → raw body handled by callers; here: bare array / `{items}` / `{<collectionKey>}` / bare object).

Inference rules to pin in tests: route shape primary; name-prefix fallback; verb detection from method+path (`GET` collection=list, `GET` item=get, `POST` collection=create, `PUT/PATCH` item=update, `DELETE` item=delete); ambiguous/partial groups → mutations withheld + warning (read-only degradation); nested paths (`/users/:id/posts`) never grouped; fields from output schema (detail/columns) and create/update inputs (forms) with `required`, `enum`, `format`, type mapping; relations only on `<entity>_id`/`<entity>Id` match, `$ref`, or declaration; pagination shape detection incl. opaque cursor passthrough.

- [ ] **Step 1: Write failing tests** — (a) canonical REST set `GET/POST /users`, `GET/PUT/DELETE /users/:id` infers one entity with all verbs, correct fields/required/enum; (b) name-only set `orders.list/create` (no get/update/delete) infers read+create only, update/delete absent with warnings; (c) conflicting name vs route → route wins; (d) nested route ungrouped; (e) `include('*')` + `exclude('secrets.*')` scoping, and default (no include) yields zero inferred entities; (f) declared entity overrides inferred tools/fields/idField; (g) extraction across bare array/`{items}`/`{users}`/cursor envelopes. Include Review Focus #1/#2 cases.
- [ ] **Step 2: Run tests to verify they fail** — `bun test packages/ui/test/manifest-*.test.ts` → FAIL.
- [ ] **Step 3: Implement** types, `inferEntities`, `buildManifest`, extraction. Pure functions; no React/Elysia imports in `manifest/` except type imports from core.
- [ ] **Step 4: Run tests to verify they pass** — all manifest suites PASS.
- [ ] **Step 5: Commit** — `feat(ui): add manifest inference, merge/scoping, and payload extraction`.

### Task 4: Server registration (`registerMcpApp`), server `can`, inspect

**Files:**
- Create: `packages/ui/src/server/register.ts`, `src/server/can.ts`, `src/server/inspect.ts`, `packages/ui/test/server-register.test.ts`
- Modify: `packages/ui/src/index.ts` / server subpath exports

**Interfaces:**
- Consumes: `McpAppConfig` (Task 2), `buildManifest` (Task 3), core `getMcpRegistry`/`getMcpRouteMetadata`, `MCP_APPS_RESOURCE_MIME_TYPE` and apps extension types from core, `McpAuthorizationContext` from core auth types.
- Produces: `registerMcpApp(app, def, options): { resourceUris, openerTool, inspect(): McpUiManifest }` where `options = { html: string | { perSurface: Record<string,string>, shared?: string }, resolvePrincipal?: (req: Request) => McpPrincipalLike | Promise<...>, standalone?: StandaloneOptions }`; `McpPrincipalLike = { subject?, scopes: readonly string[], claims? }`. Registers: `<appName>.open` tool (`app: { resourceUri: 'ui://<app>/index.html', visibility: ['model','app'] }`, structuredContent `{}`), one `ui://` resource per surface, resource read handler injecting manifest JSON into the HTML placeholder `<!--mcp-ui-manifest-->` after server-side `can` filtering (auth-extension principal from invocation context, else `resolvePrincipal`, else allow-all). `inspectMcpUiManifest(app, def, principal?): { manifest, warnings, stripped }` exported for dev tooling.

- [ ] **Step 1: Write failing tests** — Elysia fixture app: routes-style tools for users; register with `include('users.*')`; assert opener tool exists with correct `app` meta and a `tools/call` returns structuredContent; assert `resources/read` HTML contains injected manifest with only `users` entity; second app including only `orders.*` gets no `users` (Review Focus #3); server `can` denying `users.delete` for scope-less principal strips delete view/tool while `requiredScopes`-protected tool remains registered (enforcement untouched, Review Focus #4); async `can` + no-auth-context allow-all case; opener structuredContent reaches resource handler with correct surface manifest (Review Focus #5, per-surface half).
- [ ] **Step 2: Run test to verify it fails** — `bun test packages/ui/test/server-register.test.ts` → FAIL.
- [ ] **Step 3: Implement** `can.ts` context assembly + `register.ts` (opener via `.mcpTool`, resources via `.mcpResource` with `MCP_APPS_RESOURCE_MIME_TYPE`, CSP default empty connect/resource domains for bridge surfaces) + `inspect.ts`.
- [ ] **Step 4: Run test to verify it passes** — PASS; `bun run typecheck` for both packages.
- [ ] **Step 5: Commit** — `feat(ui): register MCP app surfaces with per-session manifest`.

### Task 5: HTML build helpers (per-surface + shared)

**Files:**
- Create: `packages/ui/src/build/index.ts`, `packages/ui/test/build.test.ts`
- Modify: `packages/ui/package.json` (`./build` subpath is this entry)

**Interfaces:**
- Consumes: `McpAppConfig` (Task 2) — needs an entry component per surface: app entry is package-provided `src/client-app.tsx` created in this task; widget entries come from config widget components.
- Produces: `buildMcpApp(def, options?): Promise<{ outputs: string[] }>` using `Bun.build` + `bun-plugin-tailwind` (mirroring `examples/apps-react/build.ts`): per-surface mode builds one single `.html` per app/widget surface into `options.outdir` (default `./dist/mcp-ui`), throws unless exactly one HTML output per entry; shared mode builds one HTML and the server injects surface id alongside manifest (placeholder `<!--mcp-ui-surface-->`). Returns written paths. Also exports `mcpUiManifestPlaceholder` / `mcpUiSurfacePlaceholder` constants shared with Task 4.

- [ ] **Step 1: Write failing test** — fixture def with one app + one widget; run `buildMcpApp` per-surface into a temp dir; assert exactly two `.html` outputs, each self-contained (pass existing `scripts/verify-app-build.ts` logic or inline equivalent assertions: no external script/link refs), each containing both placeholders; run shared mode; assert one output. (Review Focus #5, build half.)
- [ ] **Step 2: Run test to verify it fails** — FAIL (function not defined).
- [ ] **Step 3: Implement** `src/client-app.tsx` shell entry (reads injected manifest/surface, mounts app or widget by surface id) + build helper.
- [ ] **Step 4: Run test to verify it passes** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): add single-HTML app/widget build helpers`.

### Task 6: Runtime clients (bridge / HTTP / REST) + data hooks

**Files:**
- Create: `packages/ui/src/runtime/client.ts`, `bridge.ts`, `http.ts`, `rest.ts`, `packages/ui/src/data/hooks.ts`, `packages/ui/test/runtime.test.ts`, `packages/ui/test/data-hooks.test.tsx`
- Modify: `packages/ui/src/manifest/extract.ts` (only if Task 3 extraction needs transport-result adaptation — keep signature stable)

**Interfaces:**
- Consumes: manifest entity tool/routeOps mapping (Task 3); `@modelcontextprotocol/ext-apps` React SDK (`useApp`) for bridge; fetch for http/rest.
- Produces: `McpUiClient = { call(tool: string, args?: Record<string,unknown>): Promise<unknown>, callEntity(entity: ManifestEntity, verb: Verb, args): Promise<unknown>, host: HostContext, mode: 'bridge'|'http'|'rest' }`; `HostContext = { theme: 'light'|'dark'|..., locale?, displayMode?, sendMessage?(msg), publishModelContext?(data), openLink?(url) }` (all optional except mode-specific). Canonical result normalization: `normalizeToolResult(result): unknown` (structuredContent → text-JSON parse → raw) then Task 3 extraction. `createBridgeClient()`, `createHttpClient({ endpoint, fetch?, getToken? })` (JSON-RPC `tools/call` POST to `/mcp`, credentials same-origin), `createRestClient({ baseUrl?, fetch? })` (method/path/param placement from `routeOps`, query serialization, JSON body for non-GET). Data: `useMcpQuery(entity, verb, args)`, `useMcpInfinite(entity)` (cursor lists), `useMcpMutation(entity, verb)` invalidating `[entity.key, verb]` query keys.

- [ ] **Step 1: Write failing tests** — fake transports: bridge result `{structuredContent:{users:[...]}}`, text-only result, MCP-HTTP result, REST raw body — assert `callEntity(list)` returns identical `{items, nextCursor}` for all transports (Review Focus #1); REST adapter places params/query/body correctly and omits undefined; HTTP adapter sends JSON-RPC envelope with `tools/call`; mutation invalidates list+detail keys; `isError` tool result rejects with server message (form-usable error).
- [ ] **Step 2: Run tests to verify they fail** — FAIL.
- [ ] **Step 3: Implement** client interface + three adapters + normalization + hooks. Adapters must not import React except bridge's `useApp` wrapper hook (`useBridgeClient`).
- [ ] **Step 4: Run tests to verify they pass** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): add unified MCP client adapters and data hooks`.

### Task 7: Generated CRUD views + table/form data mapping

**Files:**
- Create: `packages/ui/src/data/table.ts`, `src/data/form.ts`, `src/crud/*.tsx` (list, detail, form, delete-dialog, states), `packages/ui/test/crud-views.test.tsx`
- Modify: `packages/ui/src/index.ts` (`./crud` subpath)

**Interfaces:**
- Consumes: `McpUiClient` + hooks (Task 6), `ManifestEntity` (Task 3), component registry (Task 8 — build against the registry interface defined in Task 8 Step 3 if ordering requires; otherwise against placeholder registry types fixed here: `CrudViewProps = { entity, client }`).
- Produces: `EntityListView`, `EntityDetailView`, `EntityFormView` (create+update), `EntityDeleteDialog` components; `entityColumns(entity): ColumnDef[]` (TanStack Table, server-side pagination/filter/sort when list contract exposes those args via manifest mapping, else client-side); `entityFormSchema(entity, mode): validator` (TanStack Form `StandardSchema`-compatible validator derived from JSON Schema: required, enum, types, formats) and `applyServerIssues(form, issues)` mapping `{path,message}[]` to fields; relation fields render select populated via the related entity's list query when a confident relation exists (Task 3), else plain input.

- [ ] **Step 1: Write failing tests** — fake `McpUiClient` seeded with users entity: list renders rows + pagination controls; detail renders fields incl. relation label; create form submits typed payload (enum/boolean coercion), server issue `{path:'email'}` lands on the email field; update prefills and omits untouched secret fields; delete requires confirm dialog then calls delete verb; read-only entity (from Task 3 ambiguous fixture) shows no create/edit/delete affordances.
- [ ] **Step 2: Run tests to verify they fail** — FAIL.
- [ ] **Step 3: Implement** table/form mapping + CRUD views using vendored primitives (Task 8 provides `components/ui/`; if sequencing needs them earlier, Task 8's primitive vendoring moves here — keep the task boundary at the reviewer gate, not the calendar).
- [ ] **Step 4: Run tests to verify they pass** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): add generated CRUD views with table and form mapping`.

### Task 8: Shell, theme application, component registry, routing defaults

**Files:**
- Create: `packages/ui/src/components/ui/*` (vendored shadcn-style Button, Input, Table primitives, Dialog/Sheet, Select, Switch, Sidebar-set subset — only what Tasks 7/9 consume in v1), `packages/ui/src/shell/*`, `packages/ui/src/registry.tsx`, `packages/ui/src/routing.ts`, `packages/ui/test/registry.test.tsx`, `packages/ui/test/shell.test.tsx`

**Interfaces:**
- Consumes: config theme/routing (Task 2), CRUD views (Task 7), client host context (Task 6).
- Produces: `McpUiRegistry` type — named parts: `Shell, Sidebar, DataTable, FieldWidget: Record<fieldKind, Component>, FormLayout, DetailSection, Dialog, EmptyState, LoadingState, ErrorState` plus slots `header, sidebarFooter, pageActions`; `RegistryProvider({ registry, manifest, client, children })`; `useMcpUiRegistry()` merging app > entity > field overrides over defaults. Routing: `resolveEntityRoutes(config, entity)` implementing app-level `routing.basePath` + per-view templates with per-entity override, memory/hash mode for bridge, path mode standalone; `views` resolved by intersecting allowlist ∩ manifest views ∩ `can` output. Shell renders sidebar nav from manifest entities (post-`can`) + custom routes from config.

- [ ] **Step 1: Write failing tests** — registry override at app level replaces `EmptyState` everywhere; per-field override replaces one field widget only; theme tokens emit CSS vars and host `dark` flips root data attribute; route resolution: default paths, custom `basePath`, per-entity override, `create:'dialog'` yields no create route; shell nav lists only manifest entities and respects `views:{delete:false}` (no delete affordance downstream).
- [ ] **Step 2: Run tests to verify they fail** — FAIL.
- [ ] **Step 3: Implement** vendored primitives, shell, registry context, routing resolution. Whole-view escape: custom route/entity component receives `{ entity, client, navigate }` props (same surface CRUD views get).
- [ ] **Step 4: Run tests to verify they pass** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): add shell, theming, component registry, and routing defaults`.

### Task 9: Widgets runtime

**Files:**
- Create: `packages/ui/src/widgets/*` (`context.tsx`, `useWidget.ts`, `WidgetShell.tsx`), `packages/ui/test/widgets.test.tsx`

**Interfaces:**
- Consumes: client interface (Task 6), registry/theme (Task 8), widget config entries (Task 2), build entries (Task 5).
- Produces: `useWidget<TData>(): { data: TData, call, sendMessage, publishModelContext, openLink, host }` narrow context; `WidgetShell` applying theme/host styles with no router/shell; widget definition resolution `widgetForTool(manifest, toolName)`. Same widget component must render standalone (card/section) via Task 10 without bridge.

- [ ] **Step 1: Write failing tests** — widget receives tool structuredContent as `data`; `publishModelContext` forwards selection payload to fake host; `call` restricted to app-visible tools rejects model-visible tool names per manifest; standalone render (no host) still displays data with `call` routed through injected client.
- [ ] **Step 2: Run tests to verify they fail** — FAIL.
- [ ] **Step 3: Implement** widget context + shell + resolution.
- [ ] **Step 4: Run tests to verify they pass** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): add widget runtime and agent-loop context`.

### Task 10: Standalone serving

**Files:**
- Create: `packages/ui/src/standalone.ts`, `packages/ui/test/standalone.test.ts`
- Modify: `packages/ui/src/server/register.ts` (Task 4 `standalone` option wiring)

**Interfaces:**
- Consumes: built HTML (Task 5), manifest generation (Task 4), clients (Task 6), routing (Task 8).
- Produces: `registerMcpApp(..., { standalone: { basePath: '/admin', transport: 'mcp'|'rest' } })` additionally registers Elysia GET routes serving the app HTML at `basePath/*` (SPA fallback to index) with manifest injected using `resolvePrincipal(req)`; client boots with `createHttpClient` or `createRestClient` per entity transport defaults (per-entity override wins). Docs note: standalone auth = host app's own Elysia auth/Origin config; package invents none.

- [ ] **Step 1: Write failing tests** — fixture server: `GET /admin/users` returns HTML with manifest containing only included entities; deep link route serves index; resolver-provided principal drives server `can` stripping (reuse Task 4 fixture shape); default transport `mcp` sends calls to `/mcp`, entity with `transport:'rest'` sends to route path.
- [ ] **Step 2: Run tests to verify it fails** — FAIL.
- [ ] **Step 3: Implement** standalone routes + client boot selection in `standalone.ts`.
- [ ] **Step 4: Run tests to verify they pass** — PASS.
- [ ] **Step 5: Commit** — `feat(ui): serve standalone app from Elysia with MCP/REST transports`.

### Task 11: Examples, docs, skill, release wiring, full gates

**Files:**
- Create: `examples/ui-admin/` (Elysia CRUD server + `mcp-ui.tsx` + build script mirroring `examples/apps-react`), `examples/ui-widget/`, `packages/ui/skills/elysia-mcp-adapter-ui/SKILL.md` + references, `website/content/docs/extensions/apps/ui-package.md` (name finalized against site structure at implementation time)
- Modify: root `package.json` examples workspaces if following that pattern, `release-please-config.json`, `CHANGELOG.md` (`[Unreleased]`), `packages/ui/package.json` `files` (add `skills/`), `packages/ui/README.md`

**Interfaces:**
- Consumes: all prior tasks end-to-end.
- Produces: runnable proof (inferred-only entity + declared entity with overrides + one widget + standalone route), docs page, agent skill, release config entry `packages/ui` (independent versioning default per spec).

- [ ] **Step 1: Write the failing check** — example smoke scripts (`build`, `typecheck`, `smoke` mirroring `examples/apps-react/package.json`) run before examples exist → FAIL.
- [ ] **Step 2: Implement examples/docs/skill/wiring.** Example server uses zero-config inferred entity with `.include('users.*')`, one declared entity with field override + `can`, one widget; build via `buildMcpApp`; register via `registerMcpApp` with standalone at `/admin`.
- [ ] **Step 3: Run full gates** — `bun run lint && bun run typecheck && bun test && bun run fallow && bun run build` at root; `bun run examples:build && bun run examples:smoke` for the new examples; packed-consumer check including the UI package (`bun scripts/check-packed-consumer.ts` extended or a UI-package consumer fixture asserting source+`.d.ts` imports typecheck and build).
- [ ] **Step 4: Commit** — `feat(ui): add examples, docs, skill, and release wiring` (split into conventional commits per repo practice if the diff warrants).

## Self-Review Notes

- Spec coverage: composition (T2), manifest/inference/merge/extraction (T3), server registration/opener/scoping/server-`can`/inspect (T4), builds (T5), transports+data hooks (T6), CRUD+table/form (T7), shell/theme/registry/routing (T8), widgets (T9), standalone (T10), examples/docs/skill/release (T11), core route metadata (T1). TanStack DB intentionally absent (spec non-goal); devtools opt-in wiring rides along in T6/T10 boot options — confirm during T6 if a concrete toggle is needed in v1 examples.
- Type consistency: `ManifestEntity`, `Verb`, `McpUiClient`, `buildManifest`, `registerMcpApp`, `buildMcpApp` signatures are defined once (T3/T6/T4/T5) and consumed unchanged downstream.
- Proportion: signatures + test assertions carry the decisions; bodies are left to implementers except where existing code (route inspector, apps-react build) is the pattern to copy.
