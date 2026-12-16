import { describe, expect, it } from 'bun:test'
import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import { inferEntities } from '../src/manifest/index.js'

const invoke = async () => ({ content: [] })

function tool(name: string, over: Partial<McpToolDefinition> = {}): McpToolDefinition {
  return {
    source: 'explicit',
    name,
    inputSchema: { type: 'object', properties: {} },
    invoke,
    ...over
  } as McpToolDefinition
}

function meta(
  toolName: string,
  method: string,
  path: string,
  over: Partial<McpRouteMetadata> = {}
) {
  return [toolName, { toolName, method, path, ...over }] as const
}

const objectSchema = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {})
})

function canonical() {
  const out = objectSchema(
    {
      id: { type: 'string' },
      name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      role: { type: 'string', enum: ['admin', 'member'] },
      active: { type: 'boolean' },
      organization_id: { type: 'string' }
    },
    ['id', 'name']
  )
  const body = objectSchema(
    {
      name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      role: { type: 'string', enum: ['admin', 'member'] },
      active: { type: 'boolean' }
    },
    ['name', 'role']
  )
  const tools = [
    tool('users.list', {
      source: 'route',
      outputSchema: { type: 'object', properties: { users: { type: 'array', items: out } } }
    }),
    tool('users.create', { source: 'route', inputSchema: body, outputSchema: out }),
    tool('users.get', { source: 'route', outputSchema: out }),
    tool('users.update', { source: 'route', inputSchema: body, outputSchema: out }),
    tool('users.delete', { source: 'route', outputSchema: out }),
    tool('organizations.list', {
      source: 'explicit',
      outputSchema: { type: 'array', items: objectSchema({ id: { type: 'string' } }) }
    })
  ]
  const routeMeta = new Map([
    meta('users.list', 'GET', '/users'),
    meta('users.create', 'POST', '/users', { bodySchema: body }),
    meta('users.get', 'GET', '/users/:id', { responseSchema: out }),
    meta('users.update', 'PUT', '/users/:id', { bodySchema: body, responseSchema: out }),
    meta('users.delete', 'DELETE', '/users/:id')
  ])
  return { tools, routeMeta }
}

describe('inferEntities', () => {
  it('(a) canonical REST set infers one entity with all verbs and mapped fields', () => {
    const { tools, routeMeta } = canonical()
    const { entities, warnings } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')

    expect(users?.tools).toEqual({
      list: 'users.list',
      create: 'users.create',
      get: 'users.get',
      update: 'users.update',
      delete: 'users.delete'
    })
    expect(users?.routeOps.create).toMatchObject({ method: 'POST', path: '/users' })
    expect(users?.idField).toBe('id')
    expect(users?.collectionKey).toBe('users')
    expect(users?.title).toBe('Users')
    expect(warnings.filter((w) => w.entity === 'users')).toEqual([])

    const byName = Object.fromEntries(users!.fields.map((f) => [f.name, f]))
    expect(byName.name).toMatchObject({ type: 'string', required: true })
    expect(byName.email).toMatchObject({ format: 'email', widget: 'email' })
    expect(byName.role).toMatchObject({
      enum: ['admin', 'member'],
      widget: 'select',
      required: true
    })
    expect(byName.active).toMatchObject({ type: 'boolean', widget: 'switch' })
    // required comes from the create body (forms), not only the output schema
    expect(byName.email?.required).toBe(false)

    expect(users!.relations).toContainEqual(
      expect.objectContaining({
        field: 'organization_id',
        entity: 'organizations',
        source: 'field'
      })
    )
    expect(users!.views).toMatchObject({ list: true, detail: true, create: 'page', update: 'page' })
  })

  it('(b) name-only partial set keeps list+create, update/delete absent with warnings', () => {
    const tools = [tool('orders.list'), tool('orders.create')]
    const { entities, warnings } = inferEntities(tools, new Map())

    expect(entities).toHaveLength(1)
    expect(entities[0]?.tools).toEqual({ list: 'orders.list', create: 'orders.create' })
    expect(entities[0]?.views.update).toBe(false)
    expect(entities[0]?.views.delete).toBe(false)
    const codes = warnings.filter((w) => w.entity === 'orders').map((w) => w.message)
    expect(codes.some((m) => m.includes('update'))).toBe(true)
    expect(codes.some((m) => m.includes('delete'))).toBe(true)
  })

  it('(c) route shape wins over a conflicting tool name', () => {
    const tools = [
      tool('orders.create', { source: 'route' }),
      tool('things.list', { source: 'route' })
    ]
    const routeMeta = new Map([
      meta('orders.create', 'POST', '/users'),
      meta('things.list', 'GET', '/users')
    ])
    const { entities } = inferEntities(tools, routeMeta)

    expect(entities.map((e) => e.key)).toEqual(['users'])
    expect(entities[0]?.tools).toEqual({ create: 'orders.create', list: 'things.list' })
  })

  it('(d) nested routes are never grouped', () => {
    const tools = [tool('posts.list', { source: 'route' })]
    const routeMeta = new Map([meta('posts.list', 'GET', '/users/:id/posts')])
    const { entities, warnings } = inferEntities(tools, routeMeta)

    expect(entities).toEqual([])
    expect(warnings).toEqual([
      expect.objectContaining({ code: 'ungrouped-route', tool: 'posts.list' })
    ])
  })

  it('(e) prefixed routes (/api/users, /api/users/:id) infer the trailing-segment entity', () => {
    const out = objectSchema({ id: { type: 'string' }, name: { type: 'string' } }, ['id'])
    const tools = [
      tool('apiUsers.list', { source: 'route', outputSchema: out }),
      tool('apiUsers.get', { source: 'route', outputSchema: out }),
      tool('apiUsers.create', { source: 'route', outputSchema: out }),
      tool('apiUsers.update', { source: 'route', outputSchema: out }),
      tool('apiUsers.delete', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('apiUsers.list', 'GET', '/api/users'),
      meta('apiUsers.get', 'GET', '/api/users/:id'),
      meta('apiUsers.create', 'POST', '/api/users'),
      meta('apiUsers.update', 'PUT', '/api/users/:id'),
      meta('apiUsers.delete', 'DELETE', '/api/users/:id')
    ])
    const { entities, warnings } = inferEntities(tools, routeMeta)

    expect(entities.map((e) => e.key)).toEqual(['users'])
    expect(entities[0]?.tools).toEqual({
      list: 'apiUsers.list',
      get: 'apiUsers.get',
      create: 'apiUsers.create',
      update: 'apiUsers.update',
      delete: 'apiUsers.delete'
    })
    expect(warnings).toEqual([])
    // Nested under a prefix still does not group.
    const nested = inferEntities(
      [tool('posts.list', { source: 'route' })],
      new Map([meta('posts.list', 'GET', '/api/users/:id/posts')])
    )
    expect(nested.entities).toEqual([])
  })

  it('(f) allOf-layered body schemas contribute required fields from every layer', () => {
    const out = objectSchema({ id: { type: 'string' }, name: { type: 'string' } }, ['id'])
    const layeredBody = {
      allOf: [
        {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name']
        },
        {
          type: 'object',
          properties: { tenantId: { type: 'string' } },
          required: ['tenantId']
        }
      ]
    }
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.create', { source: 'route', inputSchema: layeredBody, outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.create', 'POST', '/users', { bodySchema: layeredBody })
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users).toBeTruthy()
    expect(users.fields.find((f) => f.name === 'name')?.required).toBe(true)
    expect(users.fields.find((f) => f.name === 'tenantId')).toBeTruthy()
    expect(users.fields.find((f) => f.name === 'tenantId')?.required).toBe(true)
  })

  it('(g) get output with an array field is the bare record, not a collection unwrap', () => {
    const item = objectSchema(
      {
        id: { type: 'string' },
        name: { type: 'string' },
        roles: { type: 'array', items: { type: 'string' } }
      },
      ['id']
    )
    const tools = [
      tool('users.list', {
        source: 'route',
        outputSchema: { type: 'object', properties: { users: { type: 'array', items: item } } }
      }),
      tool('users.get', { source: 'route', outputSchema: item })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.collectionKey).toBe('users')
    expect(users.fields.map((f) => f.name)).toContain('roles')
    expect(users.fields.map((f) => f.name)).toContain('name')
  })

  it('(h) field type/enum/format are read through allOf layers', () => {
    const out = objectSchema({
      id: { type: 'string' },
      score: { allOf: [{ type: 'integer' }] },
      contact: { allOf: [{ type: 'object' }, { type: 'string', format: 'email' }] },
      state: { allOf: [{ enum: ['open', 'closed'] }] }
    })
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'score')?.type).toBe('integer')
    expect(users.fields.find((f) => f.name === 'contact')?.format).toBe('email')
    expect(users.fields.find((f) => f.name === 'state')?.enum).toEqual(['open', 'closed'])
  })

  it('(i) anyOf/oneOf unions: nullable scalars keep type/format, literal unions become enums', () => {
    const out = objectSchema({
      id: { type: 'string' },
      age: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
      contact: { anyOf: [{ type: 'string', format: 'email' }, { type: 'null' }] },
      status: { anyOf: [{ const: 'open' }, { const: 'closed' }] }
    })
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'age')?.type).toBe('integer')
    expect(users.fields.find((f) => f.name === 'contact')?.format).toBe('email')
    const status = users.fields.find((f) => f.name === 'status')!
    expect(status.enum).toEqual(['open', 'closed'])
    expect(status.widget).toBe('select')
    expect(status.type).toBe('string')
  })

  it('(j) nullable-object outputs/bodies still infer fields + required', () => {
    const obj = objectSchema({ id: { type: 'string' }, name: { type: 'string' } }, ['id', 'name'])
    const nullableObj = { anyOf: [obj, { type: 'null' }] }
    const tools = [
      tool('users.list', { source: 'route', outputSchema: nullableObj }),
      tool('users.get', { source: 'route', outputSchema: nullableObj }),
      tool('users.create', { source: 'route', inputSchema: nullableObj, outputSchema: obj })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id'),
      meta('users.create', 'POST', '/users', { bodySchema: nullableObj })
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.map((f) => f.name)).toContain('name')
    expect(users.fields.find((f) => f.name === 'name')?.required).toBe(true)
  })

  it('(k) oneOf required keys intersect across variants (not union)', () => {
    const out = objectSchema({ id: { type: 'string' } }, ['id'])
    const body = {
      oneOf: [
        {
          type: 'object',
          properties: { a: { type: 'string' }, b: { type: 'string' } },
          required: ['a', 'b']
        },
        {
          type: 'object',
          properties: { a: { type: 'string' }, c: { type: 'string' } },
          required: ['a', 'c']
        }
      ]
    }
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.create', { source: 'route', inputSchema: body, outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.create', 'POST', '/users', { bodySchema: body })
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'a')?.required).toBe(true)
    expect(users.fields.find((f) => f.name === 'b')?.required).toBe(false)
    expect(users.fields.find((f) => f.name === 'c')?.required).toBe(false)
  })

  it('(l) union nested inside an allOf layer contributes properties + required', () => {
    const out = objectSchema({ id: { type: 'string' } }, ['id'])
    const body = {
      allOf: [
        {
          anyOf: [
            {
              type: 'object',
              properties: { q: { type: 'string' } },
              required: ['q']
            },
            { type: 'null' }
          ]
        }
      ]
    }
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.create', { source: 'route', inputSchema: body, outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.create', 'POST', '/users', { bodySchema: body })
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    const q = users.fields.find((f) => f.name === 'q')
    expect(q).toBeTruthy()
    expect(q?.required).toBe(true)
  })

  it('(m) union branch properties fill missing keys, first branch wins conflicts', () => {
    const out = {
      anyOf: [
        { type: 'object', properties: { a: { type: 'string' } } },
        { type: 'object', properties: { a: { type: 'number' }, b: { type: 'boolean' } } }
      ]
    }
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'a')?.type).toBe('string')
    expect(users.fields.find((f) => f.name === 'b')?.type).toBe('boolean')
  })

  it('(n) get envelope {item}/{record} unwraps to the record fields', () => {
    const record = objectSchema({ id: { type: 'string' }, name: { type: 'string' } }, ['id'])
    const tools = [
      tool('users.list', { source: 'route', outputSchema: record }),
      tool('users.get', {
        source: 'route',
        outputSchema: { type: 'object', properties: { item: record } }
      })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.map((f) => f.name)).toContain('name')
    expect(users.fields.map((f) => f.name)).not.toContain('item')
  })

  it('(o) enum values collect across union branches', () => {
    const out = objectSchema({
      id: { type: 'string' },
      state: { anyOf: [{ enum: ['a', 'b'] }, { enum: ['c'] }, { const: 'd' }] }
    })
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'state')?.enum).toEqual(['a', 'b', 'c', 'd'])
  })

  it('(p) get envelope with sibling meta still unwraps item/record', () => {
    const record = objectSchema({ id: { type: 'string' }, name: { type: 'string' } }, ['id'])
    const tools = [
      tool('users.list', {
        source: 'route',
        outputSchema: { type: 'object', properties: { users: { type: 'array', items: record } } }
      }),
      tool('users.get', {
        source: 'route',
        outputSchema: {
          type: 'object',
          properties: { item: record, meta: { type: 'object' } }
        }
      })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.collectionKey).toBe('users')
    expect(users.fields.map((f) => f.name)).toContain('name')
    expect(users.fields.map((f) => f.name)).not.toContain('item')
  })

  it('(q) mixed unions are not exhaustive enums; allOf intersections narrow', () => {
    const out = objectSchema({
      id: { type: 'string' },
      mixed: { anyOf: [{ enum: ['a', 'b'] }, { type: 'integer' }] },
      narrowed: { allOf: [{ enum: ['a', 'b'] }, { const: 'a' }] }
    })
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'mixed')?.enum).toBeUndefined()
    expect(users.fields.find((f) => f.name === 'mixed')?.type).toBe('integer')
    expect(users.fields.find((f) => f.name === 'mixed')?.widget).toBeUndefined()
    expect(users.fields.find((f) => f.name === 'narrowed')?.enum).toEqual(['a'])
  })

  it('(r) sibling closed enum is filtered by a non-exhaustive union; const-null branches are null branches', () => {
    const out = objectSchema({
      id: { type: 'string' },
      state: {
        enum: ['a', 'b', 'c'],
        anyOf: [{ enum: ['a', 'b'] }, { type: 'integer' }]
      },
      profile: {
        anyOf: [
          { const: null },
          {
            type: 'object',
            properties: { nickname: { type: 'string' } },
            required: ['nickname']
          }
        ]
      }
    })
    const body = {
      anyOf: [
        { const: null },
        {
          type: 'object',
          properties: { nickname: { type: 'string' } },
          required: ['nickname']
        }
      ]
    }
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out }),
      tool('users.create', { source: 'route', inputSchema: body, outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id'),
      meta('users.create', 'POST', '/users', { bodySchema: body })
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'state')?.enum).toEqual(['a', 'b'])
    expect(users.fields.find((f) => f.name === 'nickname')?.required).toBe(true)
  })

  it('(s) own type filters enum values; contradictory const+union yields no enum', () => {
    const out = objectSchema({
      id: { type: 'string' },
      state: { type: 'string', enum: ['a', 'b'] },
      contra: { const: 'x', anyOf: [{ type: 'integer' }] },
      narrowed: {
        enum: ['a', 'b', 'c'],
        anyOf: [{ allOf: [{ enum: ['a'] }] }, { type: 'integer' }]
      },
      onlyNull: { enum: ['a', null as never], anyOf: [{ const: null }] }
    })
    const body = objectSchema({
      state: { type: 'integer' }
    })
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out }),
      tool('users.create', { source: 'route', inputSchema: body, outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id'),
      meta('users.create', 'POST', '/users', { bodySchema: body })
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    // Output enum [a,b] merged under form type integer: no valid select options.
    const state = users.fields.find((f) => f.name === 'state')!
    expect(state.type).toBe('integer')
    expect(state.enum).toBeUndefined()
    expect(state.widget).not.toBe('select')
    // Contradictory const+union: no enum resurrection via literal fallback.
    const contra = users.fields.find((f) => f.name === 'contra')!
    expect(contra.enum).toBeUndefined()
    expect(contra.widget).not.toBe('select')
    // Nested allOf branch narrows the sibling enum.
    expect(users.fields.find((f) => f.name === 'narrowed')?.enum).toEqual(['a'])
    // All-null union: only null survives.
    expect(users.fields.find((f) => f.name === 'onlyNull')?.enum).toEqual([null])
  })

  it('(t) nullable-union enums keep null among values', () => {
    const out = objectSchema({
      id: { type: 'string' },
      a: { enum: ['x', null], anyOf: [{ type: 'string' }, { type: 'null' }] },
      b: { anyOf: [{ const: 'y' }, { const: null }] }
    })
    const tools = [
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.get', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('users.list', 'GET', '/users'),
      meta('users.get', 'GET', '/users/:id')
    ])
    const { entities } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')!
    expect(users.fields.find((f) => f.name === 'a')?.enum).toEqual(['x', null])
    expect(users.fields.find((f) => f.name === 'b')?.enum).toEqual(['y', null])
  })

  it('Review Focus #2: duplicate verb candidates drop the verb read-only, never guess writes', () => {
    const out = objectSchema({ id: { type: 'string' } })
    const tools = [
      tool('a.create', { source: 'route' }),
      tool('b.create', { source: 'route' }),
      tool('users.list', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('a.create', 'POST', '/users'),
      meta('b.create', 'POST', '/users'),
      meta('users.list', 'GET', '/users')
    ])
    const { entities, warnings } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')

    expect(users?.tools.create).toBeUndefined()
    expect(users?.views.create).toBe(false)
    expect(warnings.some((w) => w.code === 'ambiguous-verb' && w.entity === 'users')).toBe(true)
  })

  it('Review Focus #2: conflicting item param names withhold ALL mutations (R7)', () => {
    const tools = [
      tool('users.get', { source: 'route' }),
      tool('users.create', { source: 'route' }),
      tool('users.update', { source: 'route' }),
      tool('users.delete', { source: 'route' })
    ]
    const routeMeta = new Map([
      meta('users.get', 'GET', '/users/:id'),
      meta('users.create', 'POST', '/users'),
      meta('users.update', 'PUT', '/users/:userId'),
      meta('users.delete', 'DELETE', '/users/:userId')
    ])
    const { entities, warnings } = inferEntities(tools, routeMeta)
    const users = entities[0]

    expect(users?.tools.get).toBe('users.get')
    expect(users?.tools.create).toBeUndefined()
    expect(users?.tools.update).toBeUndefined()
    expect(users?.tools.delete).toBeUndefined()
    expect(users?.views.create).toBe(false)
    expect(users?.views.update).toBe(false)
    expect(users?.views.delete).toBe(false)
    expect(warnings.some((w) => w.code === 'ambiguous-id')).toBe(true)
  })

  it('R7: duplicate create withholds an otherwise unambiguous update too', () => {
    const out = objectSchema({ id: { type: 'string' } })
    const tools = [
      tool('a.create', { source: 'route' }),
      tool('b.create', { source: 'route' }),
      tool('users.list', { source: 'route', outputSchema: out }),
      tool('users.update', { source: 'route', outputSchema: out })
    ]
    const routeMeta = new Map([
      meta('a.create', 'POST', '/users'),
      meta('b.create', 'POST', '/users'),
      meta('users.list', 'GET', '/users'),
      meta('users.update', 'PUT', '/users/:id')
    ])
    const { entities, warnings } = inferEntities(tools, routeMeta)
    const users = entities.find((e) => e.key === 'users')

    expect(users?.tools.list).toBe('users.list')
    expect(users?.tools.create).toBeUndefined()
    expect(users?.tools.update).toBeUndefined()
    expect(users?.views.create).toBe(false)
    expect(users?.views.update).toBe(false)
    expect(warnings.some((w) => w.code === 'ambiguous-verb' && w.entity === 'users')).toBe(true)
  })

  it('GET-only entity: form fields/required never harvested from GET inputs', () => {
    const out = objectSchema({ id: { type: 'string' }, name: { type: 'string' } }, ['id', 'name'])
    const getInput = objectSchema({ verbose: { type: 'boolean' } }, ['verbose'])
    const tools = [
      tool('users.list', {
        source: 'explicit',
        inputSchema: getInput,
        outputSchema: { type: 'array', items: out }
      }),
      tool('users.get', { source: 'explicit', inputSchema: getInput, outputSchema: out })
    ]
    const { entities } = inferEntities(tools, new Map())
    const users = entities.find((e) => e.key === 'users')

    expect(users?.fields.map((f) => f.name)).toEqual(['id', 'name'])
    expect(users?.fields.find((f) => f.name === 'id')?.required).toBe(true)
    expect(users?.fields.find((f) => f.name === 'name')?.required).toBe(true)
    expect(users?.fields.some((f) => f.readOnly)).toBe(false)
  })

  it('relations come from $ref only when the target entity exists', () => {
    const out = objectSchema({
      id: { type: 'string' },
      manager: { $ref: '#/$defs/User' },
      ghost: { $ref: '#/$defs/Ghost' }
    })
    const tools = [
      tool('users.get', { source: 'route', outputSchema: out }),
      tool('users.list', { source: 'explicit' })
    ]
    const routeMeta = new Map([meta('users.get', 'GET', '/users/:id')])
    const { entities } = inferEntities(tools, routeMeta)

    expect(entities[0]?.relations).toEqual([
      expect.objectContaining({ field: 'manager', entity: 'users', source: 'ref' })
    ])
  })
})
