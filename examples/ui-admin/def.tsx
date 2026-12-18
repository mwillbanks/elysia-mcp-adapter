import { crud, mcpApp } from '@mwillbanks/elysia-mcp-adapter-ui'
import { MetricsCard } from './metrics-card.js'
import { MetricsPage } from './metrics-page.js'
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
  .entity(crud('users', { title: 'Customers', table: {}, fields: { id: { list: false } } }))
  .entity(
    crud('orders', {
      tools: {
        list: 'orders.list',
        get: 'orders.get',
        create: 'orders.create',
        update: 'orders.update',
        delete: 'orders.delete'
      },
      title: 'Orders',
      fields: {
        id: { list: false },
        reference: { label: 'Reference' },
        placedAt: { label: 'Placed' },
        userId: { label: 'Customer' },
        city: { label: 'City' },
        address: { label: 'Address', list: false },
        total: { label: 'Total' },
        status: {
          label: 'Status',
          widget: 'select',
          options: [
            { value: 'pending', label: 'Pending' },
            { value: 'shipped', label: 'Shipped' },
            { value: 'cancelled', label: 'Cancelled' }
          ]
        },
        config: { label: 'Shipping config', widget: 'code', list: false },
        notes: { label: 'Notes', widget: 'markdown', list: false },
        items: { list: false }
      },
      columns: ['reference', 'placedAt', 'userId', 'status', 'city', 'total'],
      relations: [{ field: 'userId', entity: 'users', targetField: 'id', labelField: 'name' }],
      views: { list: true, detail: 'page', create: 'page', update: 'page', delete: 'dialog' },
      table: {
        expandable: true,
        customActions: [{ id: 'track', label: 'Track', tool: 'orders.track' }]
      },
      can: ({ action, scopes }) => action !== 'delete' || scopes.includes('orders:delete')
    })
  )
  .widget('orders.track', OrderCard, { tool: 'orders.track' })
  .widget('admin.metrics', MetricsCard, { tool: 'orders.metrics' })
  .route('/dashboard', MetricsPage, 'Dashboard')
  .build()
