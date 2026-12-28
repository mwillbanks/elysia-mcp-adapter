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
  reference: t.String(),
  status: t.String(),
  total: t.Number(),
  userId: t.String(),
  placedAt: t.String(),
  city: t.String(),
  address: t.String(),
  items: t.Array(
    t.Object({
      sku: t.String(),
      product: t.String(),
      qty: t.Number(),
      price: t.Number()
    })
  ),
  config: t.String(),
  notes: t.String()
})

const userNames = [
  'Ada',
  'Grace',
  'Lin',
  'Ken',
  'Nia',
  'Omar',
  'Priya',
  'Quinn',
  'Rosa',
  'Sam',
  'Tara',
  'Uma'
]
let users = userNames.map((name, index) => ({
  id: String(index + 1),
  email: `${name.toLowerCase()}@example.dev`,
  name
}))

const statuses = ['pending', 'shipped', 'cancelled'] as const
const catalog = [
  { sku: 'PST-001', product: 'Midnight Poster', price: 24 },
  { sku: 'PST-014', product: 'Harbor Print', price: 18.5 },
  { sku: 'PST-022', product: 'Northline Map', price: 32 },
  { sku: 'FRM-003', product: 'Oak Frame', price: 16 }
]
const cities = ['Portland', 'Austin', 'Chicago', 'Denver', 'Seattle', 'Boston']

function lineItems(seed: number) {
  const count = 1 + (seed % 3)
  return Array.from({ length: count }, (_, index) => {
    const product = catalog[(seed + index) % catalog.length]!
    const qty = 1 + ((seed + index) % 2)
    return {
      sku: product.sku,
      product: product.product,
      qty,
      price: product.price
    }
  })
}

function shippingConfig(seed: number) {
  return JSON.stringify(
    {
      carrier: seed % 2 === 0 ? 'UPS' : 'USPS',
      service: seed % 3 === 0 ? 'Ground' : 'Priority',
      signature: seed % 4 === 0
    },
    null,
    2
  )
}

let orders = Array.from({ length: 24 }, (_, index) => {
  const items =
    index === 0
      ? [
          { sku: 'PST-001', product: 'Midnight Poster', qty: 1, price: 24 },
          { sku: 'PST-014', product: 'Harbor Print', qty: 1, price: 18.5 }
        ]
      : lineItems(index)
  const total = Math.round(items.reduce((sum, item) => sum + item.qty * item.price, 0) * 100) / 100
  const status: string = index === 0 ? 'pending' : statuses[index % statuses.length]!
  const name = userNames[index % userNames.length]!
  return {
    id: index === 0 ? '9' : String(10 + index - 1),
    reference: `ORD-${String(1000 + index)}`,
    status,
    total,
    userId: String((index % userNames.length) + 1),
    placedAt: new Date(Date.UTC(2026, 11, 18 - (index % 20), 15, index % 60)).toISOString(),
    city: cities[index % cities.length]!,
    address: `${100 + index} Market Street, ${cities[index % cities.length]}`,
    items,
    config: shippingConfig(index),
    notes: `Leave with the front desk if ${name} is out.\n\n**Status:** ${status}.`
  }
})

const pageQuery = {
  page: t.Optional(t.Numeric()),
  pageSize: t.Optional(t.Numeric()),
  search: t.Optional(t.String()),
  sort: t.Optional(t.String())
}

function pageRows<T extends Record<string, unknown>>(
  rows: T[],
  query: { page?: number; pageSize?: number; search?: string; sort?: string; status?: string },
  searchFields: (keyof T)[]
) {
  const term = (query.search ?? '').toLowerCase()
  let filtered = term
    ? rows.filter((row) =>
        searchFields.some((field) =>
          String(row[field] ?? '')
            .toLowerCase()
            .includes(term)
        )
      )
    : [...rows]
  if (query.status) filtered = filtered.filter((row) => String(row.status) === query.status)
  if (query.sort) {
    const desc = query.sort.startsWith('-')
    const key = desc ? query.sort.slice(1) : query.sort
    filtered.sort((a, b) =>
      String(a[key] ?? '').localeCompare(String(b[key] ?? ''), undefined, { numeric: true })
    )
    if (desc) filtered.reverse()
  }
  const pageSize = Number(query.pageSize) > 0 ? Number(query.pageSize) : 10
  const page = Number(query.page) > 0 ? Number(query.page) : 1
  const start = (page - 1) * pageSize
  return { items: filtered.slice(start, start + pageSize), page, total: filtered.length }
}

export const app = new Elysia()
  .use(mcp({ extensions: { apps: {} }, transport: { allowedOrigins: ['http://localhost:3000'] } }))
  // Inferred-only entity: these route-backed tools are picked up by manifest
  // inference once def.tsx includes `users.*`.
  .get('/users', ({ query }) => pageRows(users, query, ['name', 'email']), {
    query: t.Object(pageQuery),
    response: t.Object({
      items: t.Array(userSchema),
      page: t.Number(),
      total: t.Number()
    }),
    mcp: { name: 'users.list' }
  })
  .get('/users/:id', ({ params }) => users.find((u) => u.id === params.id) ?? null, {
    params: t.Object({ id: t.String() }),
    response: t.Nullable(userSchema),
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
      return users.find((u) => u.id === params.id) ?? null
    },
    {
      params: t.Object({ id: t.String() }),
      body: userSchema,
      response: t.Nullable(userSchema),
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
      response: t.Nullable(userSchema),
      mcp: { name: 'users.delete' }
    }
  )
  // Declared entity (def.tsx): field overrides + server `can` layer on top of
  // the same inferred routes.
  .get(
    '/orders',
    ({ query }) => pageRows(orders, query, ['reference', 'status', 'city', 'notes']),
    {
      query: t.Object({ ...pageQuery, status: t.Optional(t.String()) }),
      response: t.Object({
        items: t.Array(orderSchema),
        page: t.Number(),
        total: t.Number()
      }),
      mcp: { name: 'orders.list' }
    }
  )
  .get('/orders/:id', ({ params }) => orders.find((o) => o.id === params.id) ?? null, {
    params: t.Object({ id: t.String() }),
    response: t.Nullable(orderSchema),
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
      return orders.find((o) => o.id === params.id) ?? null
    },
    {
      params: t.Object({ id: t.String() }),
      body: orderSchema,
      response: t.Nullable(orderSchema),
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
      response: t.Nullable(orderSchema),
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
  // Missing header is the live demo principal (delete works in the browser).
  // An explicit header, including an empty one, is the scope list.
  resolvePrincipal: (request) => {
    const raw = request.headers.get('x-demo-scopes')
    if (raw === null) return { scopes: ['orders:delete'] }
    return {
      scopes: raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
  },
  standalone: { basePath: '/admin' }
})

if (import.meta.main) app.listen(3000)
