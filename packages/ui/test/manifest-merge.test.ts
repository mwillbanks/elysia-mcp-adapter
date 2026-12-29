import { describe, expect, it } from 'bun:test'
import type { McpRouteMetadata, McpToolDefinition } from '@mwillbanks/elysia-mcp-adapter'
import { createMcpApp, widget } from '../src/index.js'
import { buildManifest } from '../src/manifest/index.js'

const invoke = async () => ({ content: [] })

function tool(name: string, over: Partial<McpToolDefinition> = {}): McpToolDefinition {
  return {
    source: 'route',
    name,
    inputSchema: { type: 'object', properties: {} },
    invoke,
    ...over
  } as McpToolDefinition
}

function meta(toolName: string, method: string, path: string) {
  return [toolName, { toolName, method, path }] as const
}

function fixture() {
  const out = {
    type: 'object',
    properties: { id: { type: 'string' }, email: { type: 'string' }, name: { type: 'string' } },
    required: ['id']
  }
  const tools = [
    tool('users.list', { outputSchema: { type: 'array', items: out } }),
    tool('users.get', { outputSchema: out }),
    tool('users.create', { outputSchema: out }),
    tool('users.update', { outputSchema: out }),
    tool('users.delete', { outputSchema: out }),
    tool('custom.users', { source: 'explicit', outputSchema: out }),
    tool('secrets.list', { outputSchema: out }),
    tool('secrets.get', { outputSchema: out })
  ]
  const routeMeta = new Map<McpRouteMetadata['toolName'], McpRouteMetadata>([
    meta('users.list', 'GET', '/users'),
    meta('users.get', 'GET', '/users/:id'),
    meta('users.create', 'POST', '/users'),
    meta('users.update', 'PUT', '/users/:id'),
    meta('users.delete', 'DELETE', '/users/:id'),
    meta('secrets.list', 'GET', '/secrets'),
    meta('secrets.get', 'GET', '/secrets/:id')
  ])
  return { tools, routeMeta }
}

describe('buildManifest scoping', () => {
  it('(e) no include yields zero inferred entities', () => {
    const { tools, routeMeta } = fixture()
    const manifest = buildManifest({ config: createMcpApp({ name: 'admin' }), tools, routeMeta })

    expect(manifest.entities).toEqual([])
    expect(manifest).toMatchObject({ version: 1, app: { name: 'admin' } })
  })

  it("(e) include('*') + exclude('secrets.*') keeps users only", () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      title: 'Admin',
      include: ['*'],
      exclude: ['secrets.*']
    })
    const manifest = buildManifest({ config, tools, routeMeta })

    expect(manifest.entities.map((e) => e.key)).toEqual(['users'])
    expect(manifest.app).toEqual({ name: 'admin', title: 'Admin' })
  })

  it("prefix pattern 'users.*' matches by segment", () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({ name: 'admin', include: ['users.*'] })
    const manifest = buildManifest({ config, tools, routeMeta })

    expect(manifest.entities.map((e) => e.key)).toEqual(['users'])
  })
})

describe('buildManifest declared merge', () => {
  it('(f) declared entity is present without include and overrides tools/fields/idField', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      entities: [
        {
          key: 'users',
          title: 'People',
          idField: 'uuid',
          collectionKey: 'people',
          tools: { list: 'custom.users', exportCsv: 'custom.users' },
          fields: { email: { label: 'E-mail', widget: 'email' } },
          views: { delete: false },
          transport: { get: 'rest', exportCsv: 'mcp' }
        }
      ]
    })
    const manifest = buildManifest({ config, tools, routeMeta })
    const users = manifest.entities.find((e) => e.key === 'users')

    if (!users) throw new Error('Missing users entity')
    expect(users.title).toBe('People')
    expect(users.idField).toBe('uuid')
    expect(users.collectionKey).toBe('people')
    // declared tool wins for list; unmentioned verbs keep inferred
    expect(users.tools.list).toBe('custom.users')
    expect(users.tools.get).toBe('users.get')
    // custom tool keys are addressable in tools/transports
    expect(users.tools.exportCsv).toBe('custom.users')
    expect(users.transports.exportCsv).toBe('mcp')
    expect(users.transports.get).toBe('rest')
    // unmentioned verbs default to mcp; the overridden list tool is explicit-only
    expect(users.transports.list).toBe('mcp')
    // declared view false removes the action even though the delete tool exists
    expect(users.views.delete).toBe(false)
    expect(users.views.create).toBe('page')

    const email = users.fields.find((f) => f.name === 'email')
    expect(email).toMatchObject({ label: 'E-mail', widget: 'email' })
    // inferred name field untouched
    expect(users.fields.find((f) => f.name === 'name')).toMatchObject({ type: 'string' })
  })

  it('declared-only entity with explicit tools needs no route', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      entities: [{ key: 'reports', tools: { list: 'custom.users' }, transport: 'rest' }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })
    const reports = manifest.entities.find((e) => e.key === 'reports')

    expect(reports?.tools.list).toBe('custom.users')
    // rest requires route metadata; explicit tool falls back to mcp with a warning
    expect(reports?.transports.list).toBe('mcp')
    expect(manifest.warnings).toEqual([
      expect.objectContaining({ code: 'rest-unavailable', entity: 'reports' })
    ])
  })

  it('unknown declared tool names warn and are skipped', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      entities: [{ key: 'users', tools: { list: 'nope.list' } }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })
    const users = manifest.entities.find((e) => e.key === 'users')

    expect(users?.tools.list).toBeUndefined()
    // view∩tool invariant holds even with no declared views
    expect(users?.views.list).toBe(false)
    expect(manifest.warnings).toEqual([
      expect.objectContaining({ code: 'unknown-tool', entity: 'users' })
    ])
  })

  it('declared views true maps to default modes; string views key off the mapped tool', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          tools: { exportCsv: 'custom.users' },
          views: { create: true, update: true, delete: true, detail: true, exportCsv: 'dialog' }
        }
      ]
    })
    const manifest = buildManifest({ config, tools, routeMeta })
    const users = manifest.entities.find((e) => e.key === 'users')

    expect(users?.views.create).toBe('page')
    expect(users?.views.update).toBe('page')
    expect(users?.views.delete).toBe('dialog')
    expect(users?.views.detail).toBe(true)
    expect(users?.views.exportCsv).toBe('dialog')
  })

  it('declared + excluded entity stays excluded (inferred tools do not resurrect)', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['*'],
      exclude: ['secrets.*'],
      entities: [{ key: 'secrets' }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })

    expect(manifest.entities.map((e) => e.key)).toEqual(['users'])
  })

  it('excluded declared entity keeps only explicitly declared non-excluded tools', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['*'],
      exclude: ['secrets.*'],
      entities: [{ key: 'secrets', tools: { list: 'custom.users' } }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })
    const secrets = manifest.entities.find((e) => e.key === 'secrets')

    expect(secrets?.tools).toEqual({ list: 'custom.users' })
    expect(secrets?.tools.get).toBeUndefined()
  })

  it('entity-key exclude also wins over a declared entity (brooks R3)', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['*'],
      exclude: ['secrets'],
      entities: [{ key: 'secrets', tools: { list: 'custom.users' } }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })

    expect(manifest.entities.map((e) => e.key)).toEqual(['users'])
  })

  it('tool-pattern exclude wins over declared mapping in the inferred branch (round-29)', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['*'],
      exclude: ['secrets.get'],
      entities: [{ key: 'secrets', tools: { get: 'secrets.get' } }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })
    const secrets = manifest.entities.find((e) => e.key === 'secrets')
    expect(secrets?.tools.list).toBe('secrets.list')
    expect(secrets?.tools.get).toBeUndefined()
    expect(secrets?.routeOps?.get).toBeUndefined()
    expect(secrets?.views.detail).toBe(false)
  })

  it('all-tools-excluded declared entity leaves no ghost entity (round-29)', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      exclude: ['secrets.*'],
      entities: [{ key: 'secrets', tools: { list: 'secrets.list', get: 'secrets.get' } }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })

    expect(manifest.entities.map((e) => e.key)).toEqual(['users'])
  })

  it('declared remap to unknown tools does not resurrect the scoped inferred entity (round-30)', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [
        {
          key: 'users',
          tools: {
            list: 'users.nope',
            get: 'users.nope2',
            create: 'users.nope3',
            update: 'users.nope4',
            delete: 'users.nope5'
          }
        }
      ]
    })
    const manifest = buildManifest({ config, tools, routeMeta })

    expect(manifest.entities.map((e) => e.key)).toEqual([])
  })

  it('declared columns order leads the field list', () => {
    const { tools, routeMeta } = fixture()
    const config = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [{ key: 'users', columns: ['email'] }]
    })
    const manifest = buildManifest({ config, tools, routeMeta })

    expect(manifest.entities[0]?.fields[0]?.name).toBe('email')
  })

  it('manifest widgets carry only name + tool (no views/sizes/bundle passthrough)', () => {
    const { tools, routeMeta } = fixture()
    const Comp = () => null
    const config = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      widgets: [
        widget('orders.track', Comp, {
          tool: 'orders.track',
          // Runtime extras that must not leak into the manifest:
          ...({ views: ['inline'], sizes: ['sm'], bundle: 'shared' } as object)
        } as never)
      ]
    })
    const manifest = buildManifest({ config, tools, routeMeta })
    expect(manifest.widgets).toEqual([{ name: 'orders.track', tool: 'orders.track' }])
  })
})
