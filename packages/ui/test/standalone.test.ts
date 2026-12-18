import { describe, expect, it } from 'bun:test'
import { mcp } from '@mwillbanks/elysia-mcp-adapter'
import { Elysia, t } from 'elysia'
import { createMcpApp } from '../src/index.js'
import { resolveEntityRoutes } from '../src/routing.js'
import {
  MCP_UI_MANIFEST_PLACEHOLDER,
  MCP_UI_SURFACE_PLACEHOLDER,
  registerMcpApp
} from '../src/server/index.js'
import { createStandaloneClient } from '../src/standalone.js'
import type { ManifestEntity } from '../src/manifest/index.js'
import type { McpTransport } from '../src/config.js'

const userSchema = t.Object({ id: t.String(), email: t.String(), name: t.String() })
const orderSchema = t.Object({ id: t.String(), total: t.Number() })

function fixtureApp() {
  return new Elysia()
    .use(mcp({ extensions: { apps: {} } }))
    .get('/users', () => [{ id: '1', email: 'a@x.dev', name: 'A' }], {
      response: t.Array(userSchema),
      mcp: { name: 'users.list' }
    })
    .get('/users/:id', ({ params }) => ({ id: params.id, email: 'a@x.dev', name: 'A' }), {
      params: t.Object({ id: t.String() }),
      response: userSchema,
      mcp: { name: 'users.get' }
    })
    .delete('/users/:id', ({ params }) => ({ id: params.id, email: 'a@x.dev', name: 'A' }), {
      params: t.Object({ id: t.String() }),
      response: userSchema,
      mcp: { name: 'users.delete' }
    })
    .get('/orders', () => [{ id: '9', total: 3 }], {
      response: t.Array(orderSchema),
      mcp: { name: 'orders.list' }
    })
}

const shell = (marker: string) =>
  `<!doctype html><html><body>${marker}${MCP_UI_MANIFEST_PLACEHOLDER}${MCP_UI_SURFACE_PLACEHOLDER}</body></html>`

async function rpc(app: Elysia, method: string) {
  const response = await app.handle(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'ui-test', version: '1.0.0' },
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

describe('standalone serving', () => {
  it('GET basePath and deep links serve index HTML (text/html) with manifest scoped by include', async () => {
    const app = fixtureApp()
    registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), {
      html: shell('APP'),
      standalone: { basePath: '/admin' }
    })

    for (const path of ['/admin', '/admin/', '/admin/users', '/admin/users/1/edit']) {
      const res = await app.handle(new Request(`http://localhost${path}`))
      expect(res.status, path).toBe(200)
      expect(res.headers.get('content-type')).toContain('text/html')
      const html = await res.text()
      expect(html).toContain('APP')
      expect(html).not.toContain(MCP_UI_MANIFEST_PLACEHOLDER)
      const manifest = injectedManifest(html)
      expect(manifest.entities.map((e: any) => e.key)).toEqual(['users'])
      expect(html).not.toContain('"key":"orders"')
    }
  })

  it('resolver-provided principal drives server can stripping on plain HTTP', async () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          can: ({ action, scopes }) => !(action === 'delete' && !scopes.includes('users:delete'))
        }
      ]
    })
    registerMcpApp(app, def, {
      html: shell('APP'),
      resolvePrincipal: (req) => ({
        subject: 'u1',
        scopes: (req.headers.get('x-scopes') ?? '').split(',').filter(Boolean)
      }),
      standalone: { basePath: '/admin' }
    })

    const denied = await app.handle(
      new Request('http://localhost/admin/users', { headers: { 'x-scopes': '' } })
    )
    const deniedUsers = injectedManifest(await denied.text()).entities[0]
    expect(deniedUsers.tools.delete).toBeUndefined()
    expect(deniedUsers.views.delete).toBe(false)
    expect(deniedUsers.tools.list).toBe('users.list')

    const allowed = await app.handle(
      new Request('http://localhost/admin/users', {
        headers: { 'x-scopes': 'users:delete' }
      })
    )
    expect(injectedManifest(await allowed.text()).entities[0].tools.delete).toBe('users.delete')
  })

  it('standalone transport default lands in served manifest; per-entity declared transport wins', async () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*', 'orders.*'],
      entities: [{ key: 'users', transport: 'mcp' }]
    })
    registerMcpApp(app, def, {
      html: shell('APP'),
      standalone: { basePath: '/admin', transport: 'rest' }
    })
    // shared html also serves standalone via the index surface
    const res = await app.handle(new Request('http://localhost/admin'))
    const manifest = injectedManifest(await res.text())
    const users = manifest.entities.find((e: any) => e.key === 'users')
    const orders = manifest.entities.find((e: any) => e.key === 'orders')
    expect(users.transports.list).toBe('mcp')
    expect(orders.transports.list).toBe('rest')
  })

  it('standalone without the app/index surface (or bad basePath) throws a config error at registration', () => {
    const app = fixtureApp()
    expect(() =>
      registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), {
        html: { perSurface: { 'users.card': shell('WIDGET') } },
        standalone: { basePath: '/admin' }
      })
    ).toThrow(/standalone.*index|index.*standalone/i)

    const app2 = fixtureApp()
    expect(() =>
      registerMcpApp(app2, createMcpApp({ name: 'admin', include: ['users.*'] }), {
        html: shell('APP'),
        standalone: { basePath: 'admin' }
      })
    ).toThrow(/basePath/)
  })

  it('invalid standalone transport throws before any registration; corrected retry registers cleanly', async () => {
    const app = fixtureApp()
    const def = createMcpApp({ name: 'admin', include: ['users.*'] })
    expect(() =>
      registerMcpApp(app, def, {
        html: shell('APP'),
        standalone: { basePath: '/admin', transport: 'bogus' as never }
      })
    ).toThrow(/standalone\.transport/)

    const tools = await rpc(app, 'tools/list')
    expect(tools.result.tools.map((t: any) => t.name)).not.toContain('admin.open')
    const resources = await rpc(app, 'resources/list')
    expect(resources.result.resources.map((r: any) => r.uri)).not.toContain('ui://admin/index.html')

    const registered = registerMcpApp(app, def, {
      html: shell('APP'),
      standalone: { basePath: '/admin', transport: 'mcp' }
    })
    expect(registered.openerTool).toBe('admin.open')
    const tools2 = await rpc(app, 'tools/list')
    expect(tools2.result.tools.map((t: any) => t.name)).toContain('admin.open')
    const resources2 = await rpc(app, 'resources/list')
    expect(resources2.result.resources.map((r: any) => r.uri)).toContain('ui://admin/index.html')
    const res = await app.handle(new Request('http://localhost/admin/users'))
    expect(res.status).toBe(200)
    expect(injectedManifest(await res.text()).entities.map((e: any) => e.key)).toEqual(['users'])
  })

  it('missing index surface throws before any registration; corrected retry registers cleanly', async () => {
    const app = fixtureApp()
    const def = createMcpApp({ name: 'admin', include: ['users.*'] })
    expect(() =>
      registerMcpApp(app, def, {
        html: { perSurface: { 'users.card': shell('WIDGET') } },
        standalone: { basePath: '/admin' }
      })
    ).toThrow(/standalone.*index|index.*standalone/i)

    expect((await rpc(app, 'tools/list')).result.tools.map((t: any) => t.name)).not.toContain(
      'admin.open'
    )
    expect(
      (await rpc(app, 'resources/list')).result.resources.map((r: any) => r.uri)
    ).not.toContain('ui://admin/users.card.html')

    registerMcpApp(app, def, {
      html: { shared: shell('SHARED') },
      standalone: { basePath: '/admin' }
    })
    expect((await rpc(app, 'tools/list')).result.tools.map((t: any) => t.name)).toContain(
      'admin.open'
    )
    expect((await rpc(app, 'resources/list')).result.resources.map((r: any) => r.uri)).toContain(
      'ui://admin/index.html'
    )
    const res = await app.handle(new Request('http://localhost/admin/users'))
    expect(res.status).toBe(200)
  })

  it('shared html serves standalone from the index surface', async () => {
    const app = fixtureApp()
    registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), {
      html: { shared: shell('SHARED') },
      standalone: { basePath: '/admin' }
    })
    const res = await app.handle(new Request('http://localhost/admin/users/1'))
    const html = await res.text()
    expect(html).toContain('SHARED')
    expect(html).toContain('"index"')
  })
})

const entity = (over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key: 'users',
    title: 'Users',
    idField: 'id',
    collectionKey: 'users',
    tools: { list: 'users.list', get: 'users.get' },
    routeOps: {
      list: { toolName: 'users.list', method: 'GET', path: '/users' },
      get: {
        toolName: 'users.get',
        method: 'GET',
        path: '/users/:id',
        paramsSchema: { type: 'object', properties: { id: { type: 'string' } } }
      }
    },
    fields: [],
    relations: [],
    views: { list: true, detail: true, create: false, update: false, delete: false },
    transports: {},
    ...over
  }) as ManifestEntity

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

function capturingFetch(calls: { url: string; method: string }[]) {
  return (async (u: unknown, i: RequestInit) => {
    calls.push({ url: String(u), method: i.method ?? 'GET' })
    const url = String(u)
    if (url.startsWith('/mcp') || url.includes('/mcp')) {
      return jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        result: { structuredContent: { users: [{ id: '1', name: 'Ada' }] } }
      })
    }
    return jsonResponse({ users: [{ id: '1', name: 'Ada' }] })
  }) as unknown as typeof fetch
}

describe('standalone client boot', () => {
  it('default mcp transport sends entity calls to /mcp', async () => {
    const calls: { url: string; method: string }[] = []
    const client = createStandaloneClient({ fetch: capturingFetch(calls) })
    expect(client.mode).toBe('http')
    await client.callEntity(entity(), 'list')
    expect(calls[0]!.url).toBe('/mcp')
  })

  it("entity with transport:'rest' sends to the route path; per-entity mcp wins over a rest default", async () => {
    const calls: { url: string; method: string }[] = []
    const client = createStandaloneClient({
      fetch: capturingFetch(calls),
      transport: 'rest' as McpTransport
    })
    expect(client.mode).toBe('rest')

    await client.callEntity(entity({ transports: { list: 'rest' } }), 'list')
    expect(calls[0]).toEqual({ url: '/users', method: 'GET' })

    await client.callEntity(entity({ transports: { list: 'mcp' } }), 'list')
    expect(calls[1]!.url).toBe('/mcp')

    // No manifest transport at all -> standalone default (rest) applies.
    await client.callEntity(entity(), 'list')
    expect(calls[2]).toEqual({ url: '/users', method: 'GET' })
  })

  it('standalone client mode resolves path history routing', () => {
    const client = createStandaloneClient({ fetch: capturingFetch([]) })
    const resolved = resolveEntityRoutes(
      { entities: [], routing: undefined } as any,
      entity({
        views: { list: true, detail: 'page', create: false, update: false, delete: false }
      }),
      { mode: client.mode }
    )
    expect(resolved.history).toBe('path')
  })

  it('getToken pass-through reaches both adapters', async () => {
    const seen: { url: string; authorization: string | null }[] = []
    const fetchFn = (async (u: unknown, i: RequestInit) => {
      seen.push({
        url: String(u),
        authorization: (i.headers as Record<string, string>).authorization ?? null
      })
      return String(u) === '/mcp'
        ? jsonResponse({ jsonrpc: '2.0', id: 1, result: { structuredContent: { id: '1' } } })
        : jsonResponse({ users: [{ id: '1', name: 'Ada' }] })
    }) as unknown as typeof fetch
    const client = createStandaloneClient({ fetch: fetchFn, getToken: () => 'tok' })
    await client.callEntity(entity({ transports: { get: 'mcp' } }), 'get', { id: '1' })
    await client.callEntity(entity({ transports: { list: 'rest' } }), 'list')
    expect(seen).toEqual([
      { url: '/mcp', authorization: 'Bearer tok' },
      { url: '/users', authorization: 'Bearer tok' }
    ])
  })
})
