# Transports

One `McpUiClient` interface (`call(tool, args)`, host context) with three
adapters; the manifest picks per entity/verb via `transports`, using the
app-level `transport` default, a per-entity declared override, or the
standalone default — declared always wins.

- **Bridge** (`createBridgeClient` / `useBridgeClient`): inside a host
  iframe, calls go through the MCP Apps bridge; `toolresult` notifications
  update widget data. This is the default for iframe surfaces.
- **HTTP MCP** (`createHttpClient`): JSON-RPC over fetch to the same `/mcp`
  endpoint — the standalone app as another MCP client.
- **REST** (`createRestClient`): calls the entity's route ops directly
  over HTTP (method/path from route metadata), placed schema-driven from
  params/body schemas.

`createStandaloneClient` / `resolveStandaloneTransport` pick the
standalone path. Data hooks (`useMcpQuery`, `useMcpInfinite`,
`useMcpMutation`, `useMcpUiClient`, `mcpQueryKey`,
`invalidateEntityQueries`) sit on TanStack Query above whichever client
the surface mounted with; list/record payloads are extracted by the shared
`extractList`/`extractRecord` rules, so all transports present the same
shape to views.

Auth boundary: standalone auth is the host app's own Elysia
auth configuration. This package invents none. One core setting matters:
browsers always send `Origin` on POST and the adapter rejects unlisted
origins, so a browser standalone app needs its own origin in the core
plugin's `transport.allowedOrigins` or `/mcp` calls fail with
`Forbidden origin`. Mount detection: generated entries mount the bridge
client when framed (host iframe) and the standalone HTTP/REST client at
top level (`window.parent === window`), so the same bundle serves both.
