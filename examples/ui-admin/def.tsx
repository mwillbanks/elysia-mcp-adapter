import { crud, mcpApp } from '@mwillbanks/elysia-mcp-adapter-ui'
import { MetricsCard } from './metrics-card.js'
import { OrderCard } from './order-card.js'

/**
 * One definition drives the iframe MCP App, the standalone app at `/admin`,
 * and the `orders.track` widget surface.
 *
 * - `users` is zero-config: nothing is declared for it, so it comes purely
 *   from inference over the `users.*` tools — but inference alone never ships
 *   an entity. `.include('users.*')` is the mandatory scoping step.
 * - `orders` is declared: a field override (the `total` label) merges over
 *   the inferred fields, and server-side `can` hides `delete` from
 *   principals without the `orders:delete` scope (see server.ts
 *   `resolvePrincipal`). `can` is visibility only — the route/tool still
 *   enforces its own authorization.
 */
export default mcpApp({ name: 'admin', title: 'Admin' })
  .include('users.*')
  .entity(
    crud('orders', {
      tools: {
        list: 'orders.list',
        get: 'orders.get',
        create: 'orders.create',
        update: 'orders.update',
        delete: 'orders.delete'
      },
      fields: {
        total: { label: 'Order total' },
        status: {
          widget: 'select',
          options: [
            { value: 'pending', label: 'Pending' },
            { value: 'shipped', label: 'Shipped' }
          ]
        },
        config: { widget: 'code' },
        notes: { widget: 'markdown' }
      },
      relations: [{ field: 'userId', entity: 'users', targetField: 'id' }],
      table: { expandable: true },
      can: ({ action, scopes }) => action !== 'delete' || scopes.includes('orders:delete')
    })
  )
  .widget('orders.track', OrderCard, { tool: 'orders.track' })
  .widget('admin.metrics', MetricsCard, { tool: 'orders.metrics' })
  .build()
