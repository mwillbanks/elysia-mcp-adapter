import { describe, expect, it } from 'bun:test'
import { Elysia, t } from 'elysia'
import {
  getMcpRegistry,
  getMcpRouteMetadata,
  mcp,
  objectSchemaProperties,
  schemaRequiredKeys
} from '../src/index.js'

const server = { name: 'test', version: '1.0.0' } as const

function fixture() {
  return new Elysia()
    .use(mcp({ server, onNameCollision: 'suffix', transport: { validateOrigin: false } }))
    .get('/users/:id', ({ params }) => ({ id: params.id }), {
      params: t.Object({ id: t.String() }),
      query: t.Object({ verbose: t.Optional(t.Boolean()) }),
      response: t.Object({ id: t.String() }),
      detail: { operationId: 'users.get' }
    })
    .post('/users', ({ body }) => ({ name: body.name }), {
      body: t.Object({ name: t.String() }),
      detail: { operationId: 'users.create' }
    })
    .get('/search', () => ({ results: [] }), {
      query: t.Object({ q: t.String() }),
      mcp: {
        inputSchema: {
          type: 'object',
          properties: { custom: { type: 'string' } },
          additionalProperties: false
        }
      }
    })
    .get('/dup-a', () => ({ which: 'a' }), { detail: { operationId: 'dup' } })
    .post('/dup-b', () => ({ which: 'b' }), { detail: { operationId: 'dup' } })
    .mcpTool('explicit-only', () => 'explicit')
}

describe('getMcpRouteMetadata inputMode', () => {
  it('reports envelope by default, flatten for inputSchema overrides and flatten-mode plugins', () => {
    const app = new Elysia()
      .use(mcp({ server, transport: { validateOrigin: false } }))
      .get('/things/:id', ({ params }) => ({ id: params.id }), {
        params: t.Object({ id: t.String() }),
        detail: { operationId: 'things.get' }
      })
      .get('/custom', () => ({}), {
        detail: { operationId: 'custom.thing' },
        mcp: {
          inputSchema: {
            type: 'object',
            properties: { custom: { type: 'string' } },
            additionalProperties: false
          }
        }
      })
    const meta = getMcpRouteMetadata(app)
    expect(meta.get('things.get')?.inputMode).toBe('envelope')
    expect(meta.get('custom.thing')?.inputMode).toBe('flatten')

    // Boolean schema `true` is not a usable override: invocation normalizes
    // it away, so metadata must agree (envelope), not report flatten.
    const boolOverride = new Elysia()
      .use(mcp({ server, transport: { validateOrigin: false } }))
      .get('/bool/:id', ({ params }) => ({ id: params.id }), {
        params: t.Object({ id: t.String() }),
        detail: { operationId: 'bool.thing' },
        mcp: { inputSchema: true as never }
      })
    expect(getMcpRouteMetadata(boolOverride).get('bool.thing')?.inputMode).toBe('envelope')

    const flat = new Elysia()
      .use(mcp({ server, inputMode: 'flatten', transport: { validateOrigin: false } }))
      .get('/things/:id', ({ params }) => ({ id: params.id }), {
        params: t.Object({ id: t.String() }),
        detail: { operationId: 'things.get' }
      })
    expect(getMcpRouteMetadata(flat).get('things.get')?.inputMode).toBe('flatten')
  })
})

describe('schema introspection exports', () => {
  it('merges properties and required keys across allOf layers', () => {
    const schema = {
      allOf: [
        { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
        { type: 'object', properties: { tenantId: { type: 'string' } }, required: ['tenantId'] }
      ]
    }
    expect(Object.keys(objectSchemaProperties(schema)).sort()).toEqual(['name', 'tenantId'])
    expect(schemaRequiredKeys(schema).sort()).toEqual(['name', 'tenantId'])
  })
})

describe('getMcpRouteMetadata', () => {
  it('keys route metadata by final tool name with per-slot schemas', () => {
    const app = fixture()
    const metadata = getMcpRouteMetadata(app)

    expect([...metadata.keys()].sort()).toEqual([
      'dup',
      'dup_2',
      'get.search',
      'users.create',
      'users.get'
    ])
    expect(metadata.has('explicit-only')).toBe(false)

    const getUser = metadata.get('users.get')
    expect(getUser).toMatchObject({ toolName: 'users.get', method: 'GET', path: '/users/:id' })
    expect(getUser?.paramsSchema).toEqual(
      expect.objectContaining({
        type: 'object',
        properties: expect.objectContaining({ id: { type: 'string' } })
      })
    )
    expect(getUser?.querySchema).toEqual(
      expect.objectContaining({
        type: 'object',
        properties: expect.objectContaining({ verbose: { type: 'boolean' } })
      })
    )
    expect(getUser?.bodySchema).toBeUndefined()
    expect(getUser?.responseSchema).toEqual(
      expect.objectContaining({
        type: 'object',
        properties: expect.objectContaining({ id: { type: 'string' } })
      })
    )

    const createUser = metadata.get('users.create')
    expect(createUser).toMatchObject({
      toolName: 'users.create',
      method: 'POST',
      path: '/users'
    })
    expect(createUser?.bodySchema).toEqual(
      expect.objectContaining({
        type: 'object',
        properties: expect.objectContaining({ name: { type: 'string' } })
      })
    )
    expect(createUser?.paramsSchema).toBeUndefined()
    expect(createUser?.querySchema).toBeUndefined()
    expect(createUser?.responseSchema).toBeUndefined()
  })

  it('reports route-hook slots for a route with an mcp inputSchema override', () => {
    const app = fixture()
    const metadata = getMcpRouteMetadata(app)

    // The override shapes the MCP tool input, not the REST slots.
    expect(getMcpRegistry(app).tools.get('get.search')?.inputSchema).toEqual(
      expect.objectContaining({ properties: { custom: { type: 'string' } } })
    )

    const search = metadata.get('get.search')
    expect(search).toMatchObject({ toolName: 'get.search', method: 'GET', path: '/search' })
    expect(search?.querySchema).toEqual(
      expect.objectContaining({
        type: 'object',
        properties: expect.objectContaining({ q: { type: 'string' } })
      })
    )
    expect(search?.paramsSchema).toBeUndefined()
    expect(search?.bodySchema).toBeUndefined()
    expect(search?.responseSchema).toBeUndefined()
  })

  it('keys colliding routes under their suffixed final names', () => {
    const app = fixture()
    const metadata = getMcpRouteMetadata(app)
    const registry = getMcpRegistry(app)

    expect(metadata.get('dup')).toMatchObject({
      toolName: 'dup',
      method: 'GET',
      path: '/dup-a'
    })
    expect(metadata.get('dup_2')).toMatchObject({
      toolName: 'dup_2',
      method: 'POST',
      path: '/dup-b'
    })
    expect(registry.tools.get('dup')?.source).toBe('route')
    expect(registry.tools.get('dup_2')?.source).toBe('route')
    expect(registry.tools.get('explicit-only')?.source).toBe('explicit')
  })

  it('joins by operation reference despite explicit, filtered, and hidden routes ahead of tools', () => {
    const app = new Elysia()
      .use(mcp({ server, transport: { validateOrigin: false } }))
      .mcpTool('first', () => 'explicit')
      .get('/hidden', () => ({ ok: true }), { mcp: false, detail: { operationId: 'hidden' } })
      .get('/also-hidden', () => ({ ok: true }), {
        detail: { operationId: 'also-hidden', hide: true }
      })
      .get('/kept', () => ({ ok: true }), { detail: { operationId: 'kept' } })
      .post('/kept-2', () => ({ ok: true }), { detail: { operationId: 'kept-2' } })

    const metadata = getMcpRouteMetadata(app)
    const registry = getMcpRegistry(app)

    expect([...metadata.keys()].sort()).toEqual(['kept', 'kept-2'])
    expect(metadata.get('kept')).toMatchObject({ toolName: 'kept', method: 'GET', path: '/kept' })
    expect(metadata.get('kept-2')).toMatchObject({
      toolName: 'kept-2',
      method: 'POST',
      path: '/kept-2'
    })
    expect(registry.tools.get('kept')?.route).toMatchObject({ method: 'GET', path: '/kept' })
    expect(registry.tools.get('kept-2')?.route).toMatchObject({ method: 'POST', path: '/kept-2' })
    expect(registry.tools.get('first')?.route).toBeUndefined()
  })
})
