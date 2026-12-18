import { mcp } from '@mwillbanks/elysia-mcp-adapter'
import { registerMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/server'
import { Elysia, t } from 'elysia'
import def from './def.js'

const indexHtml = await Bun.file(new URL('./dist/mcp-ui/index.html', import.meta.url)).text()
const widgetHtml = await Bun.file(
  new URL('./dist/mcp-ui/orders.track.html', import.meta.url)
).text()
const metricsHtml = await Bun.file(
  new URL('./dist/mcp-ui/admin.metrics.html', import.meta.url)
).text()

const userSchema = t.Object({ id: t.String(), email: t.String(), name: t.String() })
const orderSchema = t.Object({
  id: t.String(),
  status: t.String(),
  total: t.Number(),
  userId: t.String(),
  items: t.Array(t.Object({ id: t.String(), label: t.String() })),
  config: t.String(),
  notes: t.String()
})

let users = [
  { id: '1', email: 'ada@example.dev', name: 'Ada' },
  { id: '2', email: 'grace@example.dev', name: 'Grace' }
]
let orders = [
  {
    id: '9',
    status: 'pending',
    total: 42.5,
    userId: '1',
    items: [
      { id: 'i1', label: 'Widget' },
      { id: 'i2', label: 'Docs' }
    ],
    config: 'export const fee = 42.5\n',
    notes: '# Pending\nShips tomorrow.\n'
  },
  {
    id: '10',
    status: 'shipped',
    total: 7,
    userId: '2',
    items: [{ id: 'i3', label: 'Cable' }],
    config: 'export const fee = 7\n',
    notes: '# Shipped\nDelivered.\n'
  }
]

export const app = new Elysia()
  .use(mcp({ extensions: { apps: {} }, transport: { allowedOrigins: ['http://localhost:3000'] } }))
  // Inferred-only entity: these route-backed tools are picked up by manifest
  // inference once def.tsx includes `users.*`.
  .get('/users', () => users, {
    response: t.Array(userSchema),
    mcp: { name: 'users.list' }
  })
  .get('/users/:id', ({ params }) => users.find((u) => u.id === params.id) ?? null, {
    params: t.Object({ id: t.String() }),
    response: t.Optional(userSchema),
    mcp: { name: 'users.get' }
  })
  .post('/users', ({ body }) => ((users = [...users, body]), body), {
    body: userSchema,
    response: userSchema,
    mcp: { name: 'users.create' }
  })
  .put(
    '/users/:id',
    ({ params, body }) => {
      users = users.map((u) => (u.id === params.id ? { ...body, id: params.id } : u))
      return users.find((u) => u.id === params.id)
    },
    {
      params: t.Object({ id: t.String() }),
      body: userSchema,
      response: t.Optional(userSchema),
      mcp: { name: 'users.update' }
    }
  )
  .delete(
    '/users/:id',
    ({ params }) => {
      const removed = users.find((u) => u.id === params.id) ?? null
      users = users.filter((u) => u.id !== params.id)
      return removed
    },
    {
      params: t.Object({ id: t.String() }),
      response: t.Optional(userSchema),
      mcp: { name: 'users.delete' }
    }
  )
  // Declared entity (def.tsx): field overrides + server `can` layer on top of
  // the same inferred routes.
  .get('/orders', () => orders, {
    response: t.Array(orderSchema),
    mcp: { name: 'orders.list' }
  })
  .get('/orders/:id', ({ params }) => orders.find((o) => o.id === params.id) ?? null, {
    params: t.Object({ id: t.String() }),
    response: t.Optional(orderSchema),
    mcp: { name: 'orders.get' }
  })
  .post('/orders', ({ body }) => ((orders = [...orders, body]), body), {
    body: orderSchema,
    response: orderSchema,
    mcp: { name: 'orders.create' }
  })
  .put(
    '/orders/:id',
    ({ params, body }) => {
      orders = orders.map((o) => (o.id === params.id ? { ...body, id: params.id } : o))
      return orders.find((o) => o.id === params.id)
    },
    {
      params: t.Object({ id: t.String() }),
      body: orderSchema,
      response: t.Optional(orderSchema),
      mcp: { name: 'orders.update' }
    }
  )
  .delete(
    '/orders/:id',
    ({ params }) => {
      const removed = orders.find((o) => o.id === params.id) ?? null
      orders = orders.filter((o) => o.id !== params.id)
      return removed
    },
    {
      params: t.Object({ id: t.String() }),
      response: t.Optional(orderSchema),
      mcp: { name: 'orders.delete' }
    }
  )
  // Tool feeding the orders.track widget surface.
  .mcpTool(
    'orders.track',
    ({ id }: { id: string }) => {
      const order = orders.find((o) => o.id === id)
      return {
        content: [
          {
            type: 'text' as const,
            text: order ? `Order ${order.id}: ${order.status}` : 'Order not found'
          }
        ],
        structuredContent: order ?? {}
      }
    },
    {
      description: 'Track an order',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false
      },
      app: { resourceUri: 'ui://admin/orders.track.html', visibility: ['model', 'app'] }
    }
  )
  .mcpTool(
    'orders.metrics',
    () => {
      const byStatus = new Map<string, { status: string; count: number; total: number }>()
      for (const order of orders) {
        const row = byStatus.get(order.status) ?? { status: order.status, count: 0, total: 0 }
        row.count += 1
        row.total += order.total
        byStatus.set(order.status, row)
      }
      return {
        content: [{ type: 'text' as const, text: 'Order metrics by status' }],
        structuredContent: { byStatus: [...byStatus.values()] }
      }
    },
    {
      description: 'Order counts and totals by status',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      app: { resourceUri: 'ui://admin/admin.metrics.html', visibility: ['model', 'app'] }
    }
  )

registerMcpApp(app, def, {
  html: {
    perSurface: {
      index: indexHtml,
      'orders.track': widgetHtml,
      'admin.metrics': metricsHtml
    }
  },
  // Demo principal: comma-separated scopes in `x-demo-scopes`. Real apps
  // resolve the principal from their own auth (see resolvePrincipal docs).
  resolvePrincipal: (request) => ({
    scopes: (request.headers.get('x-demo-scopes') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }),
  standalone: { basePath: '/admin' }
})

if (import.meta.main) app.listen(3000)
