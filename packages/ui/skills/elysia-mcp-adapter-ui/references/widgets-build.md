# Widgets and builds

Widget components render inside `WidgetShell` (theme + host light/dark, no
shell/router) and read `useWidget()`: `data` (the bound tool's
`structuredContent`, updated by bridge `toolresult`), `call` (restricted
to app-visible tools plus the widget's own tool — forbidden calls reject
with `McpUiForbiddenToolError`; the server/host enforces the real
boundary), `sendMessage`, `publishModelContext`, `openLink`, and `host`.
`widgetForTool(manifest, tool)` resolves which widget a tool result opens.
The same component renders standalone as a card/section with an injected
client and `data`.

Builds (`@mwillbanks/elysia-mcp-adapter-ui/build`):

```ts
await buildMcpApp(def, {
  outdir: './dist/mcp-ui',
  defModule: fileURLToPath(new URL('./def.tsx', import.meta.url))
})
```

- **`defModule` is required whenever the config carries components or
  functions** (widgets, custom routes, component overrides, client `can`) —
  generated entries import components from your def module, so multi-file
  components keep their imports. Without it, `buildMcpApp` throws naming
  every offending path. A component-less config (pure generated CRUD) builds
  from the serialized config subset alone.
- Generated entries always import the package stylesheet
  (`theme.css`) so bundles render styled; delete that import line only
  from a hand-rolled entry when your host page owns all CSS.
- Default `per-surface` mode: one self-contained HTML per surface
  (`index.html` plus `<widget>.html`). `mode: 'shared'`: one HTML, surface
  id injected at read time. Bundle grouping is the global `mode` only.
- Feed outputs to `registerMcpApp(app, def, { html: { perSurface: { index, 'orders.track': html } } })`
  (filenames minus `.html` are the keys), or `html: string` / `{ shared }`.
  Add `standalone: { basePath: '/admin' }` to also serve the index surface
  over plain HTTP GETs with the per-request manifest injected.
