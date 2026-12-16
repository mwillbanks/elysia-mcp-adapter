# `@mwillbanks/elysia-mcp-adapter-ui` — Design

Date: 2026-12-15
Status: Approved direction, pending final review

## Intent and why

Ship an optional companion package, `@mwillbanks/elysia-mcp-adapter-ui`, that turns an
existing Elysia + adapter server into a polished React surface with minimal new code:
full MCP Apps (shell, sidebar, menus, theming, layout), tool-linked widgets that enrich
agent conversations, and CRUD interfaces generated from schemas the server already has.

The audience is Elysia developers adopting MCP Apps, and coding agents building those
surfaces for them. DX is the product: the lazy path must be a few lines, and every
generated part must be replaceable without forking the package.

## Goals

- One definition drives three outputs: iframe MCP App (primary), standalone app served
  by Elysia, and widgets. Same components, same data layer.
- CRUD generated from server schemas: filterable datatable list, detail view, create,
  update, delete — plus relations where they can be known confidently.
- Generated-but-customizable: theme tokens → slots → component registry overrides →
  whole-view replacement, each level usable without the next.
- Agent-friendly composition: a builder that is a thin, inspectable view over plain
  config, so both humans and agents can append, override, and surgically edit it.
- Works for admin surfaces first, but is a general app surface, not admin-only.

## Non-goals (v1)

- Runtime schema discovery in the browser (`tools/list` inference). Deferred; may be
  added later as a fallback transport/manifest source.
- TanStack DB / offline sync. Query cache covers v1 needs.
- A copy-in CLI (`ui add …`, shadcn-style codegen). Source exports make files copyable
  manually; a CLI can layer on later.
- A second server framework, a standalone auth system, or bypassing adapter security
  defaults (Origin checks, header denial, credential redaction).

## Constraints

- MCP Apps are single self-contained HTML resources (`ui://…`) loaded by a host in an
  iframe and driven over the `@modelcontextprotocol/ext-apps` bridge. No server-side
  session, history routing, or multi-file assets can be assumed in that mode.
- The browser cannot import server code. Schemas live in the server registry, so the
  UI needs a manifest produced server-side (see below).
- shadcn/ui components are source, not an npm runtime dependency. The shipping model
  must preserve copy/override ergonomics (see "Shipping model").
- Core adapter packages (`src/registry.ts`, `src/schema/*`, `src/extensions/apps/*`)
  stay protocol-focused; UI-specific concerns live in the new package. One small core
  addition is expected: route operation metadata (method/path/param placement) is not
  currently carried on tool definitions, and the REST transport needs it. Prefer an
  additive exported helper/field over changing existing definition shapes.
- Bun is the build/test toolchain; Tailwind v4 + `bun-plugin-tailwind` pattern from
  `examples/apps-react` is the baseline for HTML builds.

## Approaches considered and decided

### Composition layer — Hybrid builder over config (C)

- A. Pure fluent builder: discoverable, but customization becomes method-soup and
  mid-chain edits are fragile for agents.
- B. Pure declarative config + React tree: clean and tree-shakeable, but a god-object
  and less obvious DX.
- **C. Chosen: builder calls accumulate into plain config.** `mcpApp({...})` returns a
  builder whose `.theme()`, `.entity()`, `.route()`, `.widget()` methods only append
  to an inspectable config object. The same config exports as `createMcpApp({...})`
  for data-first users. Server registration and client mounting both read the config;
  no imperative side effects mid-chain. Every builder must stay config-shaped.
- No global mutable theme singleton (`AdapterUI.setTheme`). Theme is scoped per app,
  with an optional package-level default underneath. Global state breaks two apps on
  one server, iframe+standalone simultaneously, and test isolation.
- Naming: MCP "resource" means the `ui://` HTML artifact. Entity definitions are
  `.entity()` / `crud()`, never `.resource()`.

### Schema source — Server-generated manifest (A)

- **A. Chosen: inference runs on the server.** At resource-read time the server
  derives an entity manifest from the live registry (`getMcpRegistry`: normalized
  input/output JSON Schemas, annotations, titles/descriptions) plus route operations,
  and the app receives the manifest for that session/request. Always truthful to the
  serving instance, supports per-user permissioning and server variants, no runtime
  discovery. Build coupling (HTML build + server) is accepted.
- B. Browser-side `tools/list` discovery: rejected for v1 (host bridge variance,
  first-paint cost, separate standalone path).
- Implication: the served HTML is a shell; the manifest (and chosen surface/view for
  shared bundles) is injected or delivered at serve time by the resource handler.
  Host caching of `ui://` resources per URI is a known risk to call out in docs.

### Inferred + declared entities

Both modes ship; declared merges over inferred by entity key and always wins.

- **Inferred (conservative)**: route resource segment + method/path shape
  (`GET/POST /users`, `GET/PUT/DELETE /users/:id`) is primary for route-backed
  tools; shared name prefix (`users.list/get/create/update/delete`) is fallback.
  Mutations are inferred only on unambiguous groups — ambiguity yields a read-only
  entity plus an inspect warning until a declaration enables writes. Nested routes
  are not grouped in v1. Derive columns/detail fields from output schema;
  form fields from create/update input schemas (`required`, `enum`→select,
  `format`→input type, boolean→switch, arrays→list inputs, nested objects→groups).
  Detect list pagination shapes (bare array, `{items}`, `{<collection>}`, page/total,
  cursor/nextCursor) and preserve them opaquely for the data layer.
- **Declared**: explicit tool names, id/collection keys, field widgets, relations,
  transport overrides. A fully declared entity needs no matching route (works with
  explicit `.mcpTool()`s). Unmentioned fields still get inferred.
- **Relations**: only high-confidence — `<entity>_id`/`<entity>Id` matching another
  entity's id field, `$ref` in schema, or an explicit declaration. Anything shakier
  renders as a plain field; never guess a fetch.
- **View support**: per-entity allowlist (`views: { list, detail, create, update,
  delete }`, create/update/delete accepting `'page' | 'dialog' | 'sheet' | false`)
  intersected with inferred/declared tools and authorization. `delete: false` removes
  the action even if a delete tool exists. Read-only entities stay read-only; no
  delete affordance without an inferred/declared delete method.
- **Degradation**: unknown shapes fall back to JSON detail views plus manifest
  warnings (surfaced in dev/inspect output), never a broken app.

### Route construction defaults

App-level routing defaults — `basePath`, per-view path templates
(`list ''`, `detail '/:id'`, `create '/new'`, `edit '/:id/edit'`) — overridable per
entity. Mode adapts to target: memory/hash routing inside the host iframe, real
paths standalone. Internal routing may be implemented with TanStack Router, but the
public contract is this config, not router instances.

### Authorization — server existence, client per-record (C)

```ts
can: ({ entity, action, scopes, user, record }) => boolean
// action: 'list' | 'get' | 'create' | 'update' | 'delete' | 'view:<custom>'
```

- **Server** runs `can` when generating the manifest for the session/request (auth
  context from the adapter's auth extension/invocation context) and strips entities
  and actions the user cannot see. The app never learns they exist.
- **Client** runs the same callback with host/session scopes plus the row `record`
  for record-level gating ("edit only your own rows").
- UI gating is cosmetic. Tools/routes enforce authorization server-side; a tampered
  client gets tool errors, surfaced through normal error states. This boundary must
  be documented wherever `can` is taught.

### Customization — A (slots) built on B (registry)

- **B. Component registry (the engine)**: named replaceable parts — shell/sidebar,
  data table, field widgets, form layout, detail sections, dialogs, empty/loading/
  error states — overridable per-app, per-entity, or per-field.
- **A. Theme + slots (the lazy layer)**: token theming and header/sidebar/footer/
  page-action slots are simply the registry's defaults with zero overrides. Shipping
  A first-class is a stated requirement; it is not a separate implementation.
- **Escape hatch**: any generated view can be replaced whole by a custom React
  component receiving the entity definition plus query/client/navigation props.
- Guardrail: the registry surface must not grow into a second framework; a part
  becomes public API only when it is a real override point.

### Runtime transports — both MCP-over-HTTP and direct REST (C)

One client interface (`call(tool, args)`, host context, `sendMessage`,
model-context publishing, link opening), three adapters, components unaware of which
is active:

- `bridge`: ext-apps `callServerTool` inside a host iframe (primary).
- `http`: JSON-RPC fetch to the same `/mcp` endpoint — standalone mode as another MCP
  client, reusing MCP auth/Origin safeguards and the manifest. Browser auth (cookie
  session issued by the app's own Elysia auth, or bearer) is documented, not invented.
- `rest`: direct calls to original routes using manifest-carried operation metadata
  (method/path/param placement). Per-app default transport, per-entity/method
  override (`transport: 'mcp' | 'rest'`).
- Shipping both adapters in v1 is accepted cost; the interface is the contract, so
  the test matrix is per-adapter against shared component tests.

### Widgets

```ts
.widget('orders.track', OrderCard, { /* views/sizes */ })
```

- Narrow context: tool `structuredContent` as data, `call()` restricted to
  app-visible tools, host context (theme, locale, display mode), and agent-loop
  verbs: `sendMessage`, `publishModelContext`, link opening. Host-driven updates
  arrive when the tool re-runs.
- Same component renders standalone as a card/route section — no shell, no router.
- **Bundle grouping (C)**: `bundle: 'per-surface' | 'shared'`, default
  `'per-surface'` — one self-contained HTML per widget/app entry (host-native by URI,
  CSP scoped per surface, inline widgets don't download the shell). `'shared'` is one
  bundle with the surface id injected at serve time. Both build paths are supported;
  per-surface is the tested default.

### Shipping model — source exports (A)

- A. **Chosen**: `packages/ui` publishes plain TSX source plus a CSS entry via
  subpath exports (`/`, `/crud`, `/shell`, `/widgets`, `/build`, `/server`,
  `/theme.css`, …), peer-depending on React 19, TanStack packages, and the core
  adapter. Consumer bundlers (Bun/Vite) transpile it, as in ContextRx's
  `packages/mcp-apps`. Registry overrides work, and copy-eject of a single component
  file into the consumer repo is a supported pattern.
- B. Compiled dist only: rejected — kills copy-eject readability.
- C. Copy-in CLI: deferred (see Non-goals).
- Requirement: generated `.d.ts` emitted alongside source so strict TS consumers
  typecheck without `allowImportingTsExtensions` tricks. React/TanStack are peers,
  not bundled deps, except where single-file HTML builds inline them anyway.

## Architecture

```
packages/ui/
  package.json            # @mwillbanks/elysia-mcp-adapter-ui, ESM, source exports
  src/
    index.ts              # mcpApp builder, createMcpApp, mount, standalone helpers
    config.ts             # plain config types the builder accumulates into
    theme/                # tokens → Tailwind v4 @theme + shadcn CSS vars
    shell/                # app shell, sidebar, menus, layout (registry defaults)
    components/ui/        # vendored shadcn-style primitives (source)
    crud/                 # entity views: table, detail, forms, delete, states
    widgets/              # widget runtime/context, OrderCard-grade examples
    runtime/              # client interface + bridge/http/rest adapters
    data/                 # TanStack Query/Table/Form wrappers over the client
    manifest/             # manifest types shared server↔client (no React here)
    server/               # registerMcpApp(elysia, def), manifest generation,
                          # resource/tool registration, standalone serving
    build/                # Bun.build helpers: per-surface/shared single-HTML
  examples/ or examples/ui-*   # runnable proof apps (workspace examples pattern)
```

Key flows:

1. Developer writes a `mcp-ui.tsx` (or similar) definition with the builder.
2. `buildMcpApp(def)` (Bun) emits one HTML per surface (default) or a shared bundle.
3. `registerMcpApp(app, def)` on the server: registers `ui://` resources (HTML +
   injected/per-session manifest), the auto-created app opener tool, app-visible
   follow-up tools where declared, and standalone routes if enabled. App scope is
   mandatory-inclusion: only declared entities and `.include(...)` pattern matches
   (minus `.exclude(...)`) enter the manifest — no registry-wide leakage between
   apps sharing a server. Manifest generation calls `getMcpRegistry` and the
   core route-metadata helper, runs inference, merges declared config, applies the
   server-side `can`, and emits warnings for low-confidence inference.
4. Client boots: bridge/http/rest adapter → manifest → shell/entities/widgets →
   TanStack Query drives all tool/route calls; mutations invalidate entity keys;
   validation errors map to form fields by path.

TanStack usage (wrappers hide raw calls; consumers use our hooks first):

- Query: list/detail queries, infinite queries for cursor lists, mutation
  invalidation. Server-side table state (page/cursor/filter/sort) when the list
  contract exposes those args (declared mapping otherwise); client-side over the
  fetched page as fallback.
- Table: column defs inferred from output schema, overridable per entity/field.
- Form: TanStack Form, validators derived from JSON Schema, server issues → fields.
- Pacer: debounced search/filter inputs. Hotkeys: app shell only (⌘K nav/search),
  never widgets.
- Devtools: opt-in, standalone/dev builds only (iframe bundle size).
- DB: deferred (see Non-goals).

Theming: shadcn CSS variables generated from per-app theme tokens; host light/dark
from host context overrides in iframe mode; styles scoped under the app root
attribute so standalone embedding doesn't leak globals. Fonts must respect widget
CSP (no external font loads by default).

Security posture inherits core defaults: no model-controlled headers/cookies, no
credential values in the manifest, `can` is visibility only, destructive actions
require a delete method + view enabled + `can`, and standalone serving relies on the
host app's own auth/Origin configuration for `/mcp` or REST routes.

## DX/onboarding

- Minimal example target: define entity (zero-config inferred), build, register,
  open in host — working admin CRUD.
- `examples/ui-*` following the existing workspace-example pattern (build/typecheck/
  smoke gates), plus website docs pages and a CHANGELOG `[Unreleased]` entry per repo
  release rules.
- An Intent skill for the UI package (mirroring `skills/elysia-mcp-adapter`) teaching
  agents the builder, registry, and `can` boundary.
- Manifest inspect output (dev helper) listing inferred entities, confidence
  warnings, and stripped-by-`can` hides — the main debugging surface for inference.

## Release

- New workspace package `packages/ui` with its own `package.json`; core remains
  independently versioned. Release Please config gains a `packages/ui` entry
  (separate changelog/version) — or linked versioning if maintainers prefer; decision
  recorded in the implementation plan, defaulting to independent.
- UI package peer-depends on `@mwillbanks/elysia-mcp-adapter` (current major range)
  and Elysia indirectly through it.

## Validation strategy

- Existing repo gates run against the new package where applicable: `lint`
  (fmt check), `typecheck`, `bun test`, `fallow`, `build`, packed-consumer check.
- Package tests: inference unit tests over fixture registries (grouping, fields,
  pagination shapes, relations confidence, degradation), manifest merge/`can`
  tests, adapter contract tests (bridge/http/rest share the client interface),
  component tests for generated CRUD flows with a fake client.
- Example apps built and smoked like `examples/apps-react` (single-HTML verifier)
  for both bundle modes and standalone mode.

## Phasing (for the plan to refine)

1. Core: route-metadata exposure for REST adapter + manifest source types.
2. Package skeleton: builder/config, theme, shell, source-export build with `.d.ts`.
3. Server: manifest generation (inference + declared merge + server `can`),
   resource/tool registration, build helpers (per-surface, then shared).
4. Runtime: bridge/http/rest adapters, Query/Table/Form wrappers, generated CRUD.
5. Registry customization (slots → parts → whole-view escape), widgets.
6. Standalone serving, examples, docs, skill, release wiring.

## Builder-check resolutions (author's calls, pending review)

Settled during the builder check; correct these at approval if any is wrong:

- **Manifest channel**: injected into the HTML shell at `resources/read` (placeholder
  replaced per session/request). No extra fetch endpoint, so no `connectDomains`
  requirement in bridge mode and auth context is available at read time. Cache risk
  documented under Risks.
- **Definition/build/serve lifecycle**: one definition module is imported by both the
  server entry and the build script (component refs are inert until rendered; the
  server reads only config). `buildMcpApp(def)` is an explicit user-run build step
  (mirroring `examples/apps-react/build.ts`); `registerMcpApp` loads HTML from the
  build output path/loader at startup, configurable.
- **Server `can` context**: receives the adapter authorization context when the auth
  extension is enabled (`principal.subject/claims/scopes`, no synthetic `user`), or
  a user-supplied resolver (`registerMcpApp(..., { resolvePrincipal })`) in
  standalone mode. Server-side `can` may be async; client-side remains synchronous
  boolean. Tool-level `authorization.requiredScopes` still enforced by the
  dispatcher regardless; `can` is an additional intersected visibility filter. With
  no auth context at all, default is allow (visibility is cosmetic; tools enforce),
  documented with a deny-by-default recommendation when auth is configured.
- **Core route metadata**: additive exported helper based on the existing route
  inspector (`listRouteOperations`), exposing per-slot params/query/body schemas keyed
  by final post-rename tool name, rather than changing `McpToolDefinition` shapes.
  Methods with no route counterpart (explicit `.mcpTool()`s, override-schema routes
  without operation mapping) are marked MCP-transport-only in the manifest with an
  inspect warning.
- **Payload extraction (canonical, all transports)**: prefer `structuredContent`;
  else parse first text content as JSON; else raw REST body. Then entity extraction
  by declared/inferred collection/record key, bare array, or bare object. Output
  schema mismatch degrades to a warning + JSON fallback view, not a hard failure.

Decided by owner (builder-check questions 1 and 7):

- **Opener + app scoping (C, mandatory inclusion)**: `registerMcpApp` auto-creates
  the app opener tool (`<app>.open`, model+app visibility) bound to the app
  resource. No inferred entity/tool is included in an app by default — the builder
  must declare entities or `.include(...)` patterns (`include('*')` is allowed,
  then `.exclude(...)` removes items). Declared entities are included by virtue of
  being declared for that app. This prevents cross-app bleed on a shared server and
  is the security-sound default. Widgets get no auto-opener; they attach to a
  user-declared tool.
- **Inference conservatism (A)**: route shape wins over tool-name prefix for
  route-backed tools; name prefix is fallback. Mutation views (create/update/delete)
  are inferred only on unambiguous groups; ambiguity degrades the entity to
  read-only plus an inspect warning, and a declared override is required to enable
  writes. Nested routes are not grouped in v1. Declared shapes are the intended
  remedy — inference proposes, declarations dispose.

## Left to the builder

- Exact shadcn component inventory to vendor in v1 (data-table-relevant set first).
- Pinned TanStack package versions and React peer range verification.
- Final manifest JSON field names and warning/inspect output format.
- Precise error-issue → form-field mapping for nested paths.
- Release Please independent vs linked versioning (default: independent).

## Risks

- Hosts caching `ui://` resources aggressively can stale the per-session manifest;
  mitigate via docs and cache-header guidance on resource reads where hosts honor it.
- Inference confidence on irregular list/update shapes; mitigated by declared
  overrides and degradation-to-JSON rather than failure.
- Dual standalone transports double the adapter test matrix; accepted, bounded by
  the shared client interface.
- Bundle size in shared mode pulls the whole app into inline widgets; per-surface
  default mitigates.
