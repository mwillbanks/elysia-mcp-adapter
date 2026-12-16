# UI admin example

One `mcpApp` definition (`def.tsx`) driving three surfaces: the iframe MCP
App (`admin.open`), the standalone app at `/admin`, and the `orders.track`
widget.

- `users` is inferred-only; `.include('users.*')` is what scopes it into the
  app — inference never ships an entity unscoped.
- `orders` is declared with a field override (`total` → “Order total”) and a
  server-side `can` that hides `delete` without the `orders:delete` scope.
- The widget component (`order-card.tsx`) imports a helper (`money.ts`), so
  the build uses the primary `defModule` path in `build.ts`.

```bash
bun run build   # buildMcpApp -> dist/mcp-ui/{index,orders.track}.html
bun run smoke   # typecheck + build + server tests (opener call, manifest, CRUD list, standalone)
bun run server.ts  # http://localhost:3000/admin , MCP at /mcp
```
