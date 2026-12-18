# The `can` boundary

`can` is **visibility only**, on both sides:

- Server `can` (declared per entity) runs while the manifest is generated
  and strips tools, route ops, transports, and views the principal cannot
  see. It never unregisters anything: a tool hidden by `can` still exists,
  and core authorization (`requiredScopes`, guards, hooks) still decides
  whether a call succeeds. Never rely on `can` to protect a mutation.
- Client `can` additionally receives the `record` for per-row gating, plus
  `scopes`/`user` from the mount-supplied host context when provided
  (`mountMcpUiSurface({ host: { scopes, user } })`, or the standalone
  client's host). With no host session info at all, client `can` defers to
  the server manifest (allow) instead of re-denying with empty scopes —
  the server already applied the same callback with the real principal.
  Client `can` must be synchronous; a Promise return denies.

```ts
crud('orders', {
  can: ({ action, scopes }) => action !== 'delete' || scopes.includes('orders:delete')
})
```

Principal resolution for the server manifest, in order:

1. Auth-extension principal from the MCP invocation context.
2. `resolvePrincipal(request)` passed to `registerMcpApp` (standalone
   serving uses the plain HTTP request here).
3. No principal anywhere → allow-all visibility (`can` is not consulted).

So in standalone mode the host app owns auth: resolve the principal from
its own session/headers in `resolvePrincipal`, and keep real enforcement
on the tools/routes. `inspectMcpUiManifest(app, def, principal)` shows
exactly what `can` stripped (`stripped` entries) for a given principal.
