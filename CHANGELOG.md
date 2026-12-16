# Changelog

Notable changes to the Elysia MCP Adapter are documented here. Each published version has [release notes](https://mwillbanks.github.io/elysia-mcp-adapter/docs/releases) with upgrade guidance where applicable.

## [Unreleased]

### Added

- Export `getMcpRouteMetadata(app)`, returning per-slot route schemas (`paramsSchema`, `querySchema`, `bodySchema`, `responseSchema`) keyed by final, post-collision MCP tool name for route-backed tools.
- Add workspace package `@mwillbanks/elysia-mcp-adapter-ui` skeleton: builder/config (`mcpApp`, `createMcpApp`, `crud`, `widget`), per-app theme tokens with Tailwind v4/shadcn CSS variables, and source-export subpaths (`.`, `./server`, `./build`, `./manifest`, `./styles.css`, `./crud`, `./widgets`) with generated `.d.ts` on `prepack`.
- Add UI manifest generation (`./manifest`): conservative entity inference from registry tools + route metadata, declared-over-inferred merge with mandatory include/exclude scoping, view intersection, per-tool transports, and canonical list/record payload extraction shared by all transports. Also export the `McpToolDefinition` type from the core package root.
- Add UI shell, theming, component registry, and routing defaults (`./shell`, `./registry`, `./routing`): `AppShell` sidebar nav over post-`can` manifest entities plus config custom routes, `RegistryProvider`/`useMcpUiRegistry` with app > entity > field overrides over defaults (including whole-view replacements receiving `{ entity, client, navigate }`), scoped `ThemedRoot` token CSS variables with host dark-mode selection, and `resolveEntityRoutes` implementing app `routing.basePath` + per-view templates with per-entity overrides (dialog/sheet views produce no route).
- Add single-HTML app/widget build helpers (`./build`): `buildMcpApp(def, { outdir, mode })` emits one self-contained HTML per surface by default (`index.html` plus `<widget>.html`, ready to pass as `registerMcpApp` per-surface HTML) or one shared HTML with `mode: 'shared'`, plus the shared manifest/surface placeholder constants. Component-bearing configs (widgets, custom routes, component overrides, client `can`) require the `defModule` option so generated entries import components from your def module — builds without it throw instead of embedding component source; component-less configs build from the serialized config subset alone.
- Add the widget runtime (`./widgets`): `WidgetShell` (app theme + host light/dark, no shell/router) and `useWidget()` narrow context (`data` from tool structuredContent, bridge tool-result updates, `call` restricted to app-visible tools with typed `McpUiForbiddenToolError` rejection, `sendMessage`/`publishModelContext` host forwarding with plain-string wrapping, `openLink`, `host`), plus `widgetForTool(manifest, tool)` resolution; the manifest now carries widget entries (name + tool), and the client mount renders app surfaces through `AppShell` and widget surfaces through `WidgetShell`.
- Add standalone serving (`registerMcpApp` `standalone` option): the app index HTML is also served over plain HTTP GETs at `basePath` (e.g. `/admin`, SPA fallback) with the per-request, post-`can` manifest injected, over MCP or REST transports. Standalone auth remains the host app's own Elysia configuration.
- Add runnable UI examples (`examples/ui-admin`, `examples/ui-widget`), an Intent skill (`@mwillbanks/elysia-mcp-adapter-ui#elysia-mcp-adapter-ui`, shipped from `packages/ui/skills/`), website docs for the UI package, and independent Release Please wiring for `packages/ui` (separate version/changelog, no version bump yet).

### Fixed

- UI: edit deep-links whose `get` resolves null now show an error state instead of a blank update form; declared entity `can` is evaluated client-side per record (sync only; `HostContext.scopes`/`user` supplied by the mount/standalone host); widget names colliding with the app surface (`index`/app name) now throw at build/register time instead of overwriting it, build titles are HTML-escaped, and unknown runtime transports reject with `McpUiTransportError`.
- UI (review fixes): array/object form fields are no longer editable text inputs (original values resubmit untouched on update instead of stringifying); `views.delete: 'page'` renders the delete confirmation page in the shell instead of navigating to edit; detail/edit/delete derive their id argument key from the route param (`/orders/:orderId` sends `{orderId}`); inference groups prefixed routes (`/api/users`) by trailing segment; relation selects/labels page through the full related list; standalone deep links resolve under their mount base with history push/pop sync; builder-shaped def modules (`mcpApp(...)` without `.build()`) build working widget surfaces; inert registry parts (`DataTable`/`FormLayout`/`DetailSection`/`Dialog`), the per-widget `bundle` option, unread widget `views`/`sizes`, and the always-empty build `warnings` result are removed; list search is debounced.

## [0.7.0] - 2026-11-30

### Elysia 2 and runtime compatibility

- Use the same adapter import and MCP API on Elysia 1.4 and Elysia 2 RC. This release qualifies Elysia `1.4.32` and `2.0.0-rc.6`. Route-backed tools still run through Elysia validation, hooks, and authorization.
- Upgrade to Node.js `22.18` or later if you run the adapter on Node. When moving to Elysia 2, use the matching companion plugins and route registration syntax. See the [Elysia 2 migration guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/getting-started/migration-elysia-2).

### Files, Events, and Server Cards

- Enable `extensions.files` to transfer files with modern MCP clients that declare the draft extension. Use `x-mcp-file` to mark tool arguments. Inline file bytes are disabled by default. Staged uploads require an application provider and shared continuation storage. The adapter validates and confirms staged files before it runs a tool or creates a task. Download metadata is available only to clients that declare download support. See the [Files guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/files).
- Events now defaults to the published Beta contract, with replay polling, event streams, and durable webhook subscriptions. Clients using the earlier accepted draft can select its retained revision. Review the [Events configuration](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/experimental/events/configuration) for mirrored headers and delivery requirements.
- Replace the draft Server Card `remotes[].extensions` map with `remotes[].extensionsInfo` and remove the retired draft revision selector. See the [Server Cards guide](https://mwillbanks.github.io/elysia-mcp-adapter/docs/extensions/server-card).

### MCP interoperability

- MCP `2026-07-28` remains the modern default. Classic `2025-11-25` negotiation remains available.
- The updated [client compatibility guidance](https://mwillbanks.github.io/elysia-mcp-adapter/docs/getting-started/limitations) covers partial Events delivery and the TypeScript SDK limitation on retrieving Tasks results. Check host support before enabling extension-dependent workflows.

[GitHub release](https://github.com/mwillbanks/elysia-mcp-adapter/releases/tag/elysia-mcp-adapter-v0.7.0) · [Compare with 0.6.1](https://github.com/mwillbanks/elysia-mcp-adapter/compare/elysia-mcp-adapter-v0.6.1...elysia-mcp-adapter-v0.7.0)

## [0.6.1] - 2026-11-12

### Fixed

- Restore initialization for classic MCP clients that omit the protocol version header on their first request. Clients can negotiate MCP `2025-11-25` through the classic initialization flow.
- Preserve modern version selection for clients that explicitly request the modern protocol. See the [classic transport fix](https://github.com/mwillbanks/elysia-mcp-adapter/pull/18).

[GitHub release](https://github.com/mwillbanks/elysia-mcp-adapter/releases/tag/elysia-mcp-adapter-v0.6.1) · [Compare with 0.6.0](https://github.com/mwillbanks/elysia-mcp-adapter/compare/elysia-mcp-adapter-v0.6.0...elysia-mcp-adapter-v0.6.1)

## [0.6.0] - 2026-11-05

### Client interaction and Tasks

- Handlers can send progress and request client input with typed helpers for elicitation, sampling, and roots. Subscription providers deliver resource and list changes. Durable Tasks can request input and resume work through a task provider.
- Tools and App launch tools can register companion prompts. These prompts guide the host through a normal tool call with the tool's existing authorization and validation. See the [messaging and companion prompts changes](https://github.com/mwillbanks/elysia-mcp-adapter/pull/12).

### Authorization and extension support

- Add opt-in structured authorization denials and DPoP-bound requests. Add request language preferences for supported protocol flows.
- Advance the Events and Interceptors draft contracts and add draft Server Card extension metadata. Report specification lifecycle notices, including retirement of superseded drafts.
- Ship the adapter's integration skill with the npm package and publish a specification inventory that documents supported revisions. See the [extension governance changes](https://github.com/mwillbanks/elysia-mcp-adapter/pull/14).

[GitHub release](https://github.com/mwillbanks/elysia-mcp-adapter/releases/tag/elysia-mcp-adapter-v0.6.0) · [Compare with 0.5.0](https://github.com/mwillbanks/elysia-mcp-adapter/compare/elysia-mcp-adapter-v0.5.0...elysia-mcp-adapter-v0.6.0)

## [0.5.0] - 2026-10-22

### Extension compatibility

- Align experimental Interceptors with the reviewed proposal. Check the selected client and server revision together before enabling the extension.
- Update experimental Events error codes and Skills metadata. Clients with custom handling for either extension should review the new wire contract when upgrading.
- Refresh the extension guides and runnable examples as part of a broader dependency and Bun tooling update. See the [extension reconciliation changes](https://github.com/mwillbanks/elysia-mcp-adapter/pull/9).

[GitHub release](https://github.com/mwillbanks/elysia-mcp-adapter/releases/tag/elysia-mcp-adapter-v0.5.0) · [Compare with 0.4.0](https://github.com/mwillbanks/elysia-mcp-adapter/compare/elysia-mcp-adapter-v0.4.0...elysia-mcp-adapter-v0.5.0)

## [0.4.0] - 2026-10-08

### Modern MCP

- Add typed input-required results and continuation flows. Add completion callbacks, pagination, configurable caching, subscriptions, progress, and cancellation for supported operations.
- Add Skills registration and providers with byte-level integrity checks and authorized resource access.

### Experimental extensions

- Add configured Server Cards, local Interceptor chains, ranked Server Variants, Action Metadata, and Trust Annotations.
- Add Events discovery, polling, event streams, and durable webhook subscriptions. The webhook implementation supports callback verification, signed delivery, replay limits, secret rotation, and recovery.
- Keep classic support available and execute route-backed tools through Elysia. See the [protocol and extension update](https://github.com/mwillbanks/elysia-mcp-adapter/pull/6).

[GitHub release](https://github.com/mwillbanks/elysia-mcp-adapter/releases/tag/elysia-mcp-adapter-v0.4.0) · [Compare with 0.3.0](https://github.com/mwillbanks/elysia-mcp-adapter/compare/elysia-mcp-adapter-v0.3.0...elysia-mcp-adapter-v0.4.0)

## [0.3.0] - 2026-07-31

### Extensions and examples

- Add opt-in MCP Apps, Tasks, and authorization support. Include runnable examples for host-facing UIs, background work, and OAuth integration.
- Align extension messages with their wire contracts and improve Task input handling. Make task transitions atomic in the example providers and improve SQLite subprocess behavior under concurrent access.

[GitHub release](https://github.com/mwillbanks/elysia-mcp-adapter/releases/tag/elysia-mcp-adapter-v0.3.0) · [Compare with 0.2.0](https://github.com/mwillbanks/elysia-mcp-adapter/compare/elysia-mcp-adapter-v0.2.0...elysia-mcp-adapter-v0.3.0)

## [0.2.0] - 2026-07-20

### Initial release

- Expose eligible Elysia routes as MCP tools and register standalone tools, resources, and prompts. Route-backed calls retain Elysia validation, hooks, and response mapping.
- Publish the adapter to npm as `@mwillbanks/elysia-mcp-adapter` with trusted publishing. Include setup documentation and tests for the core adapter.

[GitHub release](https://github.com/mwillbanks/elysia-mcp-adapter/releases/tag/elysia-mcp-adapter-v0.2.0)
