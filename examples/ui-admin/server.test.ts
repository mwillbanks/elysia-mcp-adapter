import { describe, expect, test } from 'bun:test'
import { app } from './server.js'

/** Same self-contained checks as scripts/verify-app-build.ts, per surface
 * (per-surface builds intentionally produce more than one HTML file). */
function assertSelfContained(html: string): void {
  expect(html.trimStart().toLowerCase().startsWith('<!doctype html')).toBe(true)
  const markupOnly = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, '')
  expect(/<(?:script|link|img|source)\b[^>]+(?:src|href)=["'](?!data:|#)/iu.test(markupOnly)).toBe(
    false
  )
  expect(/sourceMappingURL|vite\/client|@vite|\/Volumes\/|\/Users\//u.test(html)).toBe(false)
}

async function rpc(
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {}
) {
  const name =
    method === 'tools/call' ? params.name : method === 'resources/read' ? params.uri : null
  const response = await app.handle(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(typeof name === 'string' ? { 'mcp-name': name } : {}),
        ...headers
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'ui-admin-smoke', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {
              extensions: { 'io.modelcontextprotocol/ui': {} }
            }
          }
        }
      })
    })
  )
  return (await response.json()) as any
}

function injectedManifest(html: string) {
  const match = html.match(/data-mcp-ui-manifest[^>]*>([\s\S]*?)<\/script>/)
  expect(match).not.toBeNull()
  return JSON.parse(match![1]!) as any
}

describe('ui-admin example', () => {
  test('built surfaces are single self-contained HTML files via defModule', async () => {
    for (const name of ['index.html', 'orders.track.html', 'admin.metrics.html']) {
      const html = await Bun.file(new URL(`./dist/mcp-ui/${name}`, import.meta.url)).text()
      assertSelfContained(html)
      // Build placeholders are present on disk; registerMcpApp replaces them.
      expect(html).toContain('<!--mcp-ui-manifest-->')
      expect(html).toContain('<!--mcp-ui-surface-->')
    }
    const widgetHtml = await Bun.file(
      new URL('./dist/mcp-ui/orders.track.html', import.meta.url)
    ).text()
    // Proves the multi-file widget (order-card.tsx -> money.ts) bundled.
    expect(widgetHtml).toContain('order-tracking-card')
    const metricsHtml = await Bun.file(
      new URL('./dist/mcp-ui/admin.metrics.html', import.meta.url)
    ).text()
    // Proves the metrics widget (metrics-card.tsx -> TanStack Charts) bundled.
    expect(metricsHtml).toContain('metrics-card')
  })

  test('opener tool opens the app; inferred users + declared orders manifest', async () => {
    const tools = await rpc('tools/list')
    const opener = tools.result.tools.find((t: any) => t.name === 'admin.open')
    expect(opener._meta.ui).toMatchObject({ resourceUri: 'ui://admin/index.html' })

    const open = await rpc('tools/call', { name: 'admin.open', arguments: {} })
    expect(open.result.structuredContent).toEqual({})

    const read = await rpc('resources/read', { uri: 'ui://admin/index.html' })
    const html = read.result.contents[0].text as string
    expect(html).not.toContain('<!--mcp-ui-manifest-->')
    const manifest = injectedManifest(html)
    const byKey = Object.fromEntries(manifest.entities.map((e: any) => [e.key, e]))
    expect(Object.keys(byKey).sort()).toEqual(['orders', 'users'])
    // Zero-config inferred entity, scoped only by .include('users.*').
    expect(byKey.users.tools).toMatchObject({ list: 'users.list', get: 'users.get' })
    // Declared entity: field override landed on the inferred field.
    expect(byKey.orders.fields.find((f: any) => f.name === 'total').label).toBe('Total')
    expect(byKey.orders.widgets ?? manifest.widgets).toContainEqual(
      expect.objectContaining({ name: 'orders.track', tool: 'orders.track' })
    )
    expect(manifest.widgets ?? manifest.widgets).toContainEqual(
      expect.objectContaining({ name: 'admin.metrics', tool: 'orders.metrics' })
    )
  })

  test('orders list carries userId, items, config, and notes; manifest declares the relation and widgets', async () => {
    const list = await rpc('tools/call', { name: 'orders.list', arguments: {} })
    expect(list.result.structuredContent.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: '1',
          reference: 'ORD-1000',
          items: [
            { sku: 'PST-001', product: 'Midnight Poster', qty: 1, price: 24 },
            { sku: 'PST-014', product: 'Harbor Print', qty: 1, price: 18.5 }
          ],
          city: 'Portland'
        })
      ])
    )
    expect(list.result.structuredContent.total).toBeGreaterThan(10)
    const page2 = await rpc('tools/call', {
      name: 'orders.list',
      arguments: { query: { page: 2, pageSize: 10 } }
    })
    expect(page2.result.structuredContent.page).toBe(2)
    expect(page2.result.structuredContent.items).toHaveLength(10)

    const manifest = injectedManifest(
      (await rpc('resources/read', { uri: 'ui://admin/index.html' })).result.contents[0].text
    )
    const orders = manifest.entities.find((e: any) => e.key === 'orders')
    expect(orders.relations).toContainEqual(
      expect.objectContaining({ field: 'userId', entity: 'users', targetField: 'id' })
    )
    expect(orders.fields.find((f: any) => f.name === 'config')).toMatchObject({ widget: 'code' })
    expect(orders.fields.find((f: any) => f.name === 'notes')).toMatchObject({
      widget: 'markdown'
    })
    expect(orders.table).toMatchObject({ expandable: true })
  })

  test('orders.metrics groups orders by status into count and total', async () => {
    const tools = await rpc('tools/list')
    const metricsTool = tools.result.tools.find((t: any) => t.name === 'orders.metrics')
    expect(metricsTool._meta.ui).toMatchObject({ resourceUri: 'ui://admin/admin.metrics.html' })
    const metrics = await rpc('tools/call', { name: 'orders.metrics', arguments: {} })
    const byStatus = metrics.result.structuredContent.byStatus as {
      count: number
      total: number
    }[]
    expect(byStatus.reduce((sum, row) => sum + row.count, 0)).toBe(24)
  })

  test('server can hides orders.delete without the scope, shows it with', async () => {
    const denied = injectedManifest(
      (await rpc('resources/read', { uri: 'ui://admin/index.html' }, { 'x-demo-scopes': '' }))
        .result.contents[0].text
    )
    const orders = denied.entities.find((e: any) => e.key === 'orders')
    expect(orders.tools.delete).toBeUndefined()
    expect(orders.views.delete).toBe(false)
    expect(orders.tools.list).toBe('orders.list')

    const allowed = injectedManifest(
      (
        await rpc(
          'resources/read',
          { uri: 'ui://admin/index.html' },
          { 'x-demo-scopes': 'orders:delete' }
        )
      ).result.contents[0].text
    )
    expect(allowed.entities.find((e: any) => e.key === 'orders').tools.delete).toBe('orders.delete')
  })

  test('CRUD list call through the MCP endpoint (client path)', async () => {
    const list = await rpc('tools/call', { name: 'users.list', arguments: {} })
    expect(JSON.stringify(list.result)).toContain('ada@example.dev')
    const track = await rpc('tools/call', { name: 'orders.track', arguments: { id: '9' } })
    expect(track.result.structuredContent).toMatchObject({ id: '9', status: 'pending' })
  })

  test('standalone GET /admin serves index HTML with injected manifest', async () => {
    const response = await app.handle(new Request('http://localhost/admin'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    const html = await response.text()
    assertSelfContained(html)
    expect(html).not.toContain('<!--mcp-ui-manifest-->')
    expect(injectedManifest(html).entities.map((e: any) => e.key)).toContain('users')
    const nested = await app.handle(new Request('http://localhost/admin/users'))
    expect(nested.status).toBe(200)
  })
})
