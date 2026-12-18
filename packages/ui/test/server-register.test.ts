import { describe, expect, it } from 'bun:test'
import { MCP_APPS_RESOURCE_MIME_TYPE, getMcpRegistry, mcp } from '@mwillbanks/elysia-mcp-adapter'
import { Elysia, t } from 'elysia'
import { createMcpApp, mcpApp } from '../src/index.js'
import {
  MCP_UI_MANIFEST_PLACEHOLDER,
  MCP_UI_SURFACE_PLACEHOLDER,
  inspectMcpUiManifest,
  registerMcpApp
} from '../src/server/index.js'

const userSchema = t.Object({ id: t.String(), email: t.String(), name: t.String() })
const orderSchema = t.Object({ id: t.String(), total: t.Number() })

function fixtureApp(extra?: (app: Elysia) => Elysia, opts: { auth?: boolean } = {}) {
  let app = new Elysia()
    .use(
      mcp({
        extensions: {
          apps: {},
          ...(opts.auth
            ? {
                auth: {
                  resource: 'https://api.example.test/mcp',
                  authorizationServers: ['https://auth.example.test'],
                  verifyAccessToken: async (token: string) => ({
                    tokenType: 'access_token' as const,
                    subject: `subject-${token}`,
                    issuer: 'https://auth.example.test',
                    audience: 'https://api.example.test/mcp',
                    scopes: token === 'scoped-token' ? ['users:delete'] : [],
                    expiresAt: Math.floor(Date.now() / 1000) + 60
                  })
                }
              }
            : {})
        }
      })
    )
    .get('/users', () => [{ id: '1', email: 'a@x.dev', name: 'A' }], {
      response: t.Array(userSchema),
      mcp: { name: 'users.list' }
    })
    .get('/users/:id', ({ params }) => ({ id: params.id, email: 'a@x.dev', name: 'A' }), {
      params: t.Object({ id: t.String() }),
      response: userSchema,
      mcp: { name: 'users.get' }
    })
    .post('/users', ({ body }) => body, {
      body: userSchema,
      response: userSchema,
      mcp: { name: 'users.create' }
    })
    .put('/users/:id', ({ params, body }) => ({ ...body, id: params.id }), {
      params: t.Object({ id: t.String() }),
      body: userSchema,
      response: userSchema,
      mcp: { name: 'users.update' }
    })
    .delete('/users/:id', ({ params }) => ({ id: params.id, email: 'a@x.dev', name: 'A' }), {
      params: t.Object({ id: t.String() }),
      response: userSchema,
      mcp: {
        name: 'users.delete',
        authorization: { requiredScopes: ['users:delete'] }
      }
    })
    .get('/orders', () => [{ id: '9', total: 3 }], {
      response: t.Array(orderSchema),
      mcp: { name: 'orders.list' }
    })
    .get('/orders/:id', ({ params }) => ({ id: params.id, total: 3 }), {
      params: t.Object({ id: t.String() }),
      response: orderSchema,
      mcp: { name: 'orders.get' }
    })
  if (extra) app = extra(app)
  return app
}

async function rpc(
  app: Elysia,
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

const shell = (marker: string) =>
  `<!doctype html><html><body>${marker}${MCP_UI_MANIFEST_PLACEHOLDER}${MCP_UI_SURFACE_PLACEHOLDER}</body></html>`

describe('registerMcpApp', () => {
  it('registers opener tool with app meta + structuredContent and injects scoped manifest', async () => {
    const app = fixtureApp()
    const def = createMcpApp({ name: 'admin', include: ['users.*'] })
    const registered = registerMcpApp(app, def, { html: shell('APP') })

    expect(registered.openerTool).toBe('admin.open')
    expect(registered.resourceUris).toEqual(['ui://admin/index.html'])

    const tools = await rpc(app, 'tools/list')
    const opener = tools.result.tools.find((t: any) => t.name === 'admin.open')
    expect(opener).toBeDefined()
    expect(opener._meta.ui).toMatchObject({
      resourceUri: 'ui://admin/index.html',
      visibility: ['model', 'app']
    })

    const call = await rpc(app, 'tools/call', { name: 'admin.open', arguments: {} })
    expect(call.result.structuredContent).toEqual({})

    const resources = await rpc(app, 'resources/list')
    const listed = resources.result.resources.find((r: any) => r.uri === 'ui://admin/index.html')
    expect(listed).toMatchObject({ mimeType: MCP_UI_RESOURCE_MIME })
    expect(listed._meta.ui.csp).toMatchObject({ connectDomains: [], resourceDomains: [] })

    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const html = read.result.contents[0].text as string
    expect(read.result.contents[0].mimeType).toBe(MCP_UI_RESOURCE_MIME)
    expect(html).not.toContain(MCP_UI_MANIFEST_PLACEHOLDER)
    const manifest = injectedManifest(html)
    expect(manifest.app.name).toBe('admin')
    expect(manifest.entities.map((e: any) => e.key)).toEqual(['users'])
    expect(manifest.entities[0].tools.list).toBe('users.list')
    expect(html).not.toContain('"key":"orders"')
  })

  it('second app is isolated: orders-only manifest has no users (Review Focus #3)', async () => {
    const app = fixtureApp()
    registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), { html: shell('A') })
    registerMcpApp(app, createMcpApp({ name: 'orders', include: ['orders.*'] }), {
      html: shell('O')
    })

    const adminRead = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const ordersRead = await rpc(app, 'resources/read', { uri: 'ui://orders/index.html' })
    expect(
      injectedManifest(adminRead.result.contents[0].text).entities.map((e: any) => e.key)
    ).toEqual(['users'])
    expect(
      injectedManifest(ordersRead.result.contents[0].text).entities.map((e: any) => e.key)
    ).toEqual(['orders'])
  })

  it('server can strips delete for scope-less principal; requiredScopes tool stays registered (#4)', async () => {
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
      resolvePrincipal: () => ({ scopes: [] })
    })

    expect(getMcpRegistry(app as any).tools.has('users.delete')).toBe(true)

    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const manifest = injectedManifest(read.result.contents[0].text)
    const users = manifest.entities.find((e: any) => e.key === 'users')
    expect(users.tools.delete).toBeUndefined()
    expect(users.views.delete).toBe(false)
    expect(users.tools.list).toBe('users.list')

    const inspected = await inspectMcpUiManifest(app as any, def, { scopes: [] })
    expect(inspected.stripped).toEqual([
      expect.objectContaining({ entity: 'users', action: 'delete', tool: 'users.delete' })
    ])
    expect(
      inspected.manifest.entities.find((e: any) => e.key === 'users')?.tools.delete
    ).toBeUndefined()
    expect(inspected.warnings).toEqual(inspected.manifest.warnings)
  })

  it('throwing can denies that action instead of crashing the read; throwing resolver falls back to no principal', async () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          can: ({ action }) => {
            if (action === 'delete')
              throw new TypeError("Cannot read properties of undefined (reading 'tenantId')")
            return true
          }
        }
      ]
    })
    registerMcpApp(app, def, {
      html: shell('APP'),
      resolvePrincipal: () => ({ scopes: [] })
    })
    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    expect(read.error).toBeUndefined()
    const manifest = injectedManifest(read.result.contents[0].text)
    const users = manifest.entities.find((e: any) => e.key === 'users')
    expect(users.tools.delete).toBeUndefined()
    expect(users.views.delete).toBe(false)
    expect(users.tools.list).toBe('users.list')

    const inspected = await inspectMcpUiManifest(app as any, def, { scopes: [] })
    expect(inspected.stripped).toEqual(
      expect.arrayContaining([expect.objectContaining({ entity: 'users', action: 'delete' })])
    )

    // A throwing resolver degrades to no-principal (allow-all visibility)
    // instead of crashing the read either.
    const app2 = fixtureApp()
    registerMcpApp(app2, def, {
      html: shell('APP'),
      resolvePrincipal: () => {
        throw new Error('identity provider down')
      }
    })
    const read2 = await rpc(app2, 'resources/read', { uri: 'ui://admin/index.html' })
    expect(read2.error).toBeUndefined()
    const manifest2 = injectedManifest(read2.result.contents[0].text)
    expect(manifest2.entities.find((e: any) => e.key === 'users')?.tools.delete).toBe(
      'users.delete'
    )
  })

  it('server can stripping update also strips the edit alias view (round-11)', async () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          views: { edit: 'page' },
          can: ({ action }) => action !== 'update'
        }
      ]
    })
    registerMcpApp(app, def, {
      html: shell('APP'),
      resolvePrincipal: () => ({ scopes: [] })
    })
    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const manifest = injectedManifest(read.result.contents[0].text)
    const users = manifest.entities.find((e: any) => e.key === 'users')
    expect(users.views.update).toBe(false)
    expect(users.views.edit).toBe(false)
  })

  it('allowlist-style can keeps the edit alias when update is allowed (round-12)', async () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          views: { edit: 'page' },
          can: ({ action, scopes }) => scopes.includes(action)
        }
      ]
    })
    registerMcpApp(app, def, {
      html: shell('APP'),
      resolvePrincipal: () => ({ scopes: ['list', 'update'] })
    })
    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const manifest = injectedManifest(read.result.contents[0].text)
    const users = manifest.entities.find((e: any) => e.key === 'users')
    expect(users.views.update).toBe('page')
    expect(users.views.edit).toBe('page')
  })

  it('async can + resolvePrincipal works; no auth context at all is allow-all', async () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          can: async ({ action, scopes }) =>
            !(action === 'update' && scopes.includes('deny-update'))
        }
      ]
    })
    registerMcpApp(app, def, {
      html: shell('APP'),
      resolvePrincipal: async () => ({ subject: 'u1', scopes: ['deny-update'] })
    })
    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const users = injectedManifest(read.result.contents[0].text).entities[0]
    expect(users.tools.update).toBeUndefined()
    expect(users.views.update).toBe(false)
    expect(users.tools.delete).toBe('users.delete')

    // No principal anywhere: visibility is cosmetic, can is not consulted.
    const app2 = fixtureApp()
    const def2 = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [{ key: 'users', can: () => false }]
    })
    registerMcpApp(app2, def2, { html: shell('APP') })
    const read2 = await rpc(app2, 'resources/read', { uri: 'ui://admin/index.html' })
    const users2 = injectedManifest(read2.result.contents[0].text).entities[0]
    expect(users2.tools.delete).toBe('users.delete')
    expect(users2.views.delete).toBe('dialog')

    const inspected = await inspectMcpUiManifest(app2 as any, def2)
    expect(inspected.stripped).toEqual([])
    expect(inspected.manifest.entities[0]?.tools.delete).toBe('users.delete')
  })

  it('per-surface: opener flow + each surface gets its own html/manifest/surface injection (#5)', async () => {
    const app = fixtureApp()
    const def = mcpApp({ name: 'admin', include: ['users.*', 'orders.*'] }).build()
    const registered = registerMcpApp(app, def, {
      html: {
        perSurface: {
          index: shell('APP-SURFACE'),
          'orders.track': shell('WIDGET-SURFACE')
        }
      }
    })
    expect(registered.resourceUris).toEqual([
      'ui://admin/index.html',
      'ui://admin/orders.track.html'
    ])

    const call = await rpc(app, 'tools/call', { name: 'admin.open', arguments: {} })
    expect(call.result.structuredContent).toEqual({})
    const opener = (await rpc(app, 'tools/list')).result.tools.find(
      (t: any) => t.name === 'admin.open'
    )
    const read = await rpc(app, 'resources/read', { uri: opener._meta.ui.resourceUri })
    const appHtml = read.result.contents[0].text as string
    expect(appHtml).toContain('APP-SURFACE')
    expect(appHtml).toContain('"index"')
    expect(injectedManifest(appHtml).entities.map((e: any) => e.key)).toEqual(['users', 'orders'])

    const widgetRead = await rpc(app, 'resources/read', { uri: 'ui://admin/orders.track.html' })
    const widgetHtml = widgetRead.result.contents[0].text as string
    expect(widgetHtml).toContain('WIDGET-SURFACE')
    expect(widgetHtml).not.toContain('APP-SURFACE')
    expect(widgetHtml).toContain('orders.track')
    expect(injectedManifest(widgetHtml).entities.map((e: any) => e.key)).toEqual([
      'users',
      'orders'
    ])
  })

  it('shared mode injects surface id per resource URI from the same html', async () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      widgets: [{ name: 'orders.track', component: () => null }]
    })
    const registered = registerMcpApp(app, def, { html: { shared: shell('SHARED') } })
    expect(registered.resourceUris).toEqual([
      'ui://admin/index.html',
      'ui://admin/orders.track.html'
    ])
    const appRead = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const widgetRead = await rpc(app, 'resources/read', { uri: 'ui://admin/orders.track.html' })
    expect(appRead.result.contents[0].text).toContain('SHARED')
    expect(appRead.result.contents[0].text).toContain('"index"')
    expect(widgetRead.result.contents[0].text).toContain('SHARED')
    expect(widgetRead.result.contents[0].text).toContain('orders.track')
    expect(widgetRead.result.contents[0].text).not.toContain(MCP_UI_SURFACE_PLACEHOLDER)
  })

  it('pre-existing <app>.open tool is not overwritten (explicit .mcpTool is last-wins only when called)', async () => {
    const app = fixtureApp()
    ;(app as any).mcpTool('admin.open', () => ({
      content: [{ type: 'text', text: 'custom' }],
      structuredContent: { custom: true }
    }))
    const registered = registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), {
      html: shell('APP')
    })
    expect(registered.openerTool).toBe('admin.open')
    const call = await rpc(app, 'tools/call', { name: 'admin.open', arguments: {} })
    expect(call.result.structuredContent).toEqual({ custom: true })
    // Resource still registered alongside the user's own opener.
    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    expect(injectedManifest(read.result.contents[0].text).entities.map((e: any) => e.key)).toEqual([
      'users'
    ])
  })

  it('auth-extension principal takes precedence over resolvePrincipal at resources/read', async () => {
    const app = fixtureApp(undefined, { auth: true })
    let resolverCalls = 0
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          can: ({ action, scopes }) =>
            !(action === 'delete' && !scopes.includes('users:delete')) &&
            !(action === 'update' && !scopes.includes('from-resolver'))
        }
      ]
    })
    registerMcpApp(app, def, {
      html: shell('APP'),
      // Would allow both actions if consulted; must not be consulted.
      resolvePrincipal: () => {
        resolverCalls++
        return { subject: 'resolver-user', scopes: ['users:delete', 'from-resolver'] }
      }
    })

    // Scope-less auth principal: both gated actions stripped despite resolver.
    const denied = await rpc(
      app,
      'resources/read',
      { uri: 'ui://admin/index.html' },
      { authorization: 'Bearer plain-token' }
    )
    expect(denied.error).toBeUndefined()
    const deniedUsers = injectedManifest(denied.result.contents[0].text).entities[0]
    expect(deniedUsers.tools.delete).toBeUndefined()
    expect(deniedUsers.views.delete).toBe(false)
    expect(deniedUsers.tools.update).toBeUndefined()
    expect(deniedUsers.tools.list).toBe('users.list')
    expect(resolverCalls).toBe(0)

    // Auth principal with users:delete: delete visible again, update still
    // stripped (resolver's extra scope never applies).
    const allowed = await rpc(
      app,
      'resources/read',
      { uri: 'ui://admin/index.html' },
      { authorization: 'Bearer scoped-token' }
    )
    expect(allowed.error).toBeUndefined()
    const allowedUsers = injectedManifest(allowed.result.contents[0].text).entities[0]
    expect(allowedUsers.tools.delete).toBe('users.delete')
    expect(allowedUsers.tools.update).toBeUndefined()
    expect(resolverCalls).toBe(0)
  })

  it("manifest injection is literal-safe for $& / $' sequences in manifest text", async () => {
    const app = fixtureApp()
    const title = "Users $& $' $` end"
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [{ key: 'users', title }]
    })
    registerMcpApp(app, def, { html: shell('APP') })

    const read = await rpc(app, 'resources/read', { uri: 'ui://admin/index.html' })
    const html = read.result.contents[0].text as string
    expect(html).toContain('$&')
    const manifest = injectedManifest(html)
    expect(manifest.entities[0].title).toBe(title)
  })

  it('empty-string html throws (symmetric with empty-object)', () => {
    const app = fixtureApp()
    expect(() =>
      registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), { html: '' })
    ).toThrow(/non-empty html/)
    expect(() =>
      registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), {
        html: { perSurface: { index: '' } }
      })
    ).toThrow(/non-empty html/)
  })

  it('colliding surface URIs throw rather than silently deduping (widget "index"/app name)', () => {
    const app = fixtureApp()
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      widgets: [{ name: 'index', component: () => null }]
    })
    expect(() => registerMcpApp(app, def, { html: { shared: shell('S') } })).toThrow(/index/)
    const app2 = fixtureApp()
    expect(() =>
      registerMcpApp(app2, createMcpApp({ name: 'admin', include: ['users.*'] }), {
        html: { perSurface: { index: shell('A'), admin: shell('B') } }
      })
    ).toThrow(/admin|index/)
  })

  it('pre-existing opener/surface URI suppression warns via console.warn', () => {
    const app = fixtureApp()
    ;(app as any).mcpTool('admin.open', () => ({
      content: [{ type: 'text', text: 'custom' }],
      structuredContent: {}
    }))
    const original = console.warn
    const seen: string[] = []
    console.warn = (...args: unknown[]) => seen.push(args.map(String).join(' '))
    try {
      registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), {
        html: shell('APP')
      })
    } finally {
      console.warn = original
    }
    expect(seen.join('\n')).toContain('admin.open')
  })

  it('inspect() on the registration returns the unfiltered (allow-all) manifest', async () => {
    const app = fixtureApp()
    const registered = registerMcpApp(app, createMcpApp({ name: 'admin', include: ['users.*'] }), {
      html: shell('APP')
    })
    const manifest = await registered.inspect()
    expect(manifest.entities.map((e) => e.key)).toEqual(['users'])
  })
})

const MCP_UI_RESOURCE_MIME = MCP_APPS_RESOURCE_MIME_TYPE

describe('envelope-mode MCP transport against the real registry (round-2)', () => {
  it('HTTP client CRUD calls succeed on a default (envelope) server', async () => {
    const { getMcpRouteMetadata } = await import('@mwillbanks/elysia-mcp-adapter')
    const { buildManifest } = await import('../src/manifest/index.js')
    const { createHttpClient } = await import('../src/runtime/http.js')
    const app = fixtureApp()
    const config = createMcpApp({ name: 'admin', include: ['users.*'] })
    const manifest = buildManifest({
      config,
      tools: [...getMcpRegistry(app as never).tools.values()],
      routeMeta: getMcpRouteMetadata(app as never)
    })
    const users = manifest.entities.find((e) => e.key === 'users')!
    expect(users).toBeTruthy()

    const client = createHttpClient({
      fetch: (async (url: string, init?: RequestInit) => {
        const body = JSON.parse(init?.body as string)
        body.params._meta = {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'ui-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {}
        }
        return app.handle(
          new Request(`http://localhost${url}`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              ...(init?.headers as Record<string, string>),
              accept: 'application/json, text/event-stream',
              'mcp-protocol-version': '2026-07-28',
              'mcp-method': 'tools/call',
              'mcp-name': body.params.name
            },
            body: JSON.stringify(body)
          })
        )
      }) as unknown as typeof fetch
    })

    const got = (await client.callEntity(users, 'get', { id: '1' })) as { email: string }
    expect(got.email).toBe('a@x.dev')
    const created = (await client.callEntity(users, 'create', {
      id: '2',
      email: 'b@x.dev',
      name: 'B'
    })) as { name: string }
    expect(created.name).toBe('B')
  })
})
