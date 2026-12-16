# UI widget example

A widget-only `mcpApp`: no entities, no shell. `def.tsx` binds one widget
surface (`orders.track`) to the `orders.track` tool; the component
(`order-card.tsx`) renders from `useWidget()` data and imports a local
helper, so `build.ts` uses the primary `defModule` path.

```bash
bun run build   # -> dist/mcp-ui/{index,orders.track}.html
bun run smoke   # typecheck + build + server tests
```
