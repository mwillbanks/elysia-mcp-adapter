import { describe, expect, it } from 'bun:test'
import type { ManifestEntity } from '../src/manifest/index.js'
import { normalizeToolResult } from '../src/runtime/client.js'
import { McpUiConnectionError, McpUiToolError, McpUiTransportError } from '../src/runtime/client.js'
import { createBridgeClient } from '../src/runtime/bridge.js'
import { createHttpClient } from '../src/runtime/http.js'
import { createRestClient } from '../src/runtime/rest.js'

const rows = [
  { id: '1', name: 'Ada' },
  { id: '2', name: 'Bo' }
]
const payload = { users: rows, nextCursor: 'cur_123' }
const expected = { items: rows, nextCursor: 'cur_123' }

const entity = (over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key: 'users',
    title: 'Users',
    idField: 'id',
    collectionKey: 'users',
    tools: { list: 'users.list', get: 'users.get', create: 'users.create' },
    routeOps: {
      list: {
        toolName: 'users.list',
        method: 'GET',
        path: '/users',
        querySchema: { type: 'object', properties: { limit: { type: 'integer' } } }
      },
      get: {
        toolName: 'users.get',
        method: 'GET',
        path: '/users/:id',
        paramsSchema: { type: 'object', properties: { id: { type: 'string' } } },
        querySchema: { type: 'object', properties: { expand: { type: 'string' } } }
      },
      create: {
        toolName: 'users.create',
        method: 'POST',
        path: '/users',
        bodySchema: { type: 'object', properties: { name: { type: 'string' } } }
      }
    },
    fields: [],
    relations: [],
    views: { list: true, detail: true, create: 'page', update: false, delete: false },
    transports: { list: 'mcp', get: 'mcp', create: 'mcp' },
    ...over
  }) as ManifestEntity

const jsonResponse = (body: unknown, init: { ok?: boolean; status?: number } = {}) => ({
  ok: init.ok ?? true,
  status: init.status ?? 200,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
})

describe('envelope mode wrapping (round-2)', () => {
  const envelopeEntity = () =>
    entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          inputMode: 'envelope',
          querySchema: { type: 'object', properties: { limit: { type: 'integer' } } }
        },
        get: {
          toolName: 'users.get',
          method: 'GET',
          path: '/users/:id',
          inputMode: 'envelope',
          paramsSchema: { type: 'object', properties: { id: { type: 'string' } } },
          querySchema: { type: 'object', properties: { expand: { type: 'string' } } }
        },
        create: {
          toolName: 'users.create',
          method: 'POST',
          path: '/users',
          inputMode: 'envelope',
          bodySchema: { type: 'object', properties: { name: { type: 'string' } } }
        }
      }
    })

  it('wraps flat args into params/query/body slots by schema', async () => {
    const seen: unknown[] = []
    const client = createBridgeClient({
      callServerTool: async (params) => {
        seen.push(params)
        return { structuredContent: payload }
      }
    })
    const e = envelopeEntity()
    await client.callEntity(e, 'get', { id: '1', expand: 'team' })
    await client.callEntity(e, 'list', { limit: 2 })
    await client.callEntity(e, 'create', { name: 'Ada' })
    expect(seen).toEqual([
      { name: 'users.get', arguments: { params: { id: '1' }, query: { expand: 'team' } } },
      { name: 'users.list', arguments: { query: { limit: 2 } } },
      { name: 'users.create', arguments: { body: { name: 'Ada' } } }
    ])
  })

  it('explicit/flatten routes stay flat', async () => {
    const seen: unknown[] = []
    const client = createBridgeClient({
      callServerTool: async (params) => {
        seen.push(params)
        return { structuredContent: payload }
      }
    })
    await client.callEntity(entity(), 'get', { id: '1' })
    expect(seen).toEqual([{ name: 'users.get', arguments: { id: '1' } }])
  })
})

describe('allOf-layered slot schemas (round-4)', () => {
  it('envelope wrapping merges properties across allOf layers', async () => {
    const seen: unknown[] = []
    const client = createBridgeClient({
      callServerTool: async (params) => {
        seen.push(params)
        return { structuredContent: payload }
      }
    })
    const e = entity({
      routeOps: {
        create: {
          toolName: 'users.create',
          method: 'POST',
          path: '/users',
          inputMode: 'envelope',
          bodySchema: {
            allOf: [
              { type: 'object', properties: { name: { type: 'string' } } },
              { type: 'object', properties: { age: { type: 'integer' } } }
            ]
          }
        }
      }
    })
    await client.callEntity(e, 'create', { name: 'Ada', age: 36 })
    expect(seen).toEqual([{ name: 'users.create', arguments: { body: { name: 'Ada', age: 36 } } }])
  })

  it('REST places a dual-declared key in query, matching MCP precedence', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = []
    const client = createRestClient({
      baseUrl: 'https://api.example.com/',
      fetch: (async (u: unknown, i: RequestInit) => {
        calls.push({
          url: String(u),
          method: i.method ?? 'GET',
          body: i.body ? JSON.parse(String(i.body)) : undefined
        })
        return jsonResponse({ id: '1' })
      }) as unknown as typeof fetch
    })
    const e = entity({
      transports: { create: 'rest' },
      routeOps: {
        create: {
          toolName: 'users.create',
          method: 'POST',
          path: '/users',
          querySchema: { type: 'object', properties: { name: { type: 'string' } } },
          bodySchema: { type: 'object', properties: { name: { type: 'string' } } }
        }
      }
    })
    await client.callEntity(e, 'create', { name: 'Ada' })
    expect(calls[0]?.url).toBe('https://api.example.com/users?name=Ada')
    expect(calls[0]?.body).toBeUndefined()
  })
})

describe('REST object query values (round-11)', () => {
  it('rejects object query values typed instead of sending "[object Object]"', async () => {
    const client = createRestClient({
      baseUrl: 'https://api.example.com/',
      fetch: (async () => jsonResponse({ users: [] })) as unknown as typeof fetch
    })
    const e = entity({
      transports: { list: 'rest' },
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { where: { type: 'object' } } }
        }
      }
    })
    await expect(client.callEntity(e, 'list', { where: { a: 1 } })).rejects.toThrow(
      McpUiTransportError
    )
  })
})

describe('REST null/empty path params (round-17)', () => {
  it('rejects typed instead of requesting /users/null', async () => {
    const client = createRestClient({
      baseUrl: 'https://api.example.com/',
      fetch: (async () => jsonResponse({ id: '1' })) as unknown as typeof fetch
    })
    const restEntity = entity({ transports: { get: 'rest' } })
    await expect(client.callEntity(restEntity, 'get', { id: null as never })).rejects.toThrow(
      /missing path param "id"/i
    )
    await expect(client.callEntity(restEntity, 'get', { id: '' })).rejects.toThrow(
      /missing path param "id"/i
    )
    await expect(client.callEntity(restEntity, 'get', { id: [] as never })).rejects.toThrow(
      /missing path param "id"/i
    )
    await expect(client.callEntity(restEntity, 'get', { id: {} as never })).rejects.toThrow(
      /missing path param "id"/i
    )
  })
})

describe('normalizeToolResult', () => {
  it('prefers structuredContent over text content', () => {
    expect(
      normalizeToolResult({
        structuredContent: payload,
        content: [{ type: 'text', text: '{"users":[]}' }]
      })
    ).toEqual(payload)
  })

  it('parses text content as JSON when possible, else returns raw text', () => {
    expect(
      normalizeToolResult({ content: [{ type: 'text', text: JSON.stringify(rows) }] })
    ).toEqual(rows)
    expect(normalizeToolResult({ content: [{ type: 'text', text: 'plain' }] })).toEqual('plain')
  })

  it('passes raw payloads (REST bodies) through untouched', () => {
    expect(normalizeToolResult(payload)).toEqual(payload)
    expect(normalizeToolResult(rows)).toEqual(rows)
  })

  it('throws McpUiToolError carrying the server message on isError', () => {
    expect(() =>
      normalizeToolResult({ isError: true, content: [{ type: 'text', text: 'users exploded' }] })
    ).toThrow(McpUiToolError)
    expect(() =>
      normalizeToolResult({ isError: true, content: [{ type: 'text', text: 'users exploded' }] })
    ).toThrow('users exploded')
  })
})

describe('cross-transport identical extraction (Review Focus #1)', () => {
  it('bridge structuredContent -> identical list result', async () => {
    let seen: unknown
    const client = createBridgeClient({
      callServerTool: async (params) => {
        seen = params
        return { structuredContent: payload }
      },
      getHostContext: () => ({ theme: 'dark', locale: 'en-US', displayMode: 'fullscreen' })
    })
    expect(client.mode).toBe('bridge')
    expect(client.host.theme).toBe('dark')
    expect(await client.callEntity(entity(), 'list', { limit: 2 })).toEqual(expected)
    expect(seen).toEqual({ name: 'users.list', arguments: { limit: 2 } })
  })

  it('bridge text-only result -> identical list result', async () => {
    const client = createBridgeClient({
      callServerTool: async () => ({ content: [{ type: 'text', text: JSON.stringify(payload) }] })
    })
    expect(await client.callEntity(entity(), 'list')).toEqual(expected)
  })

  it('MCP HTTP tools/call result -> identical list result', async () => {
    const client = createHttpClient({
      fetch: (async () =>
        jsonResponse({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: JSON.stringify(payload) }] }
        })) as unknown as typeof fetch
    })
    expect(client.mode).toBe('http')
    expect(await client.callEntity(entity(), 'list')).toEqual(expected)
  })

  it('REST raw body -> identical list result', async () => {
    const client = createRestClient({
      fetch: (async () => jsonResponse(payload)) as unknown as typeof fetch
    })
    expect(client.mode).toBe('rest')
    const restEntity = entity({ transports: { list: 'rest', get: 'rest', create: 'rest' } })
    expect(await client.callEntity(restEntity, 'list')).toEqual(expected)
  })

  it('get verb extracts the record identically across transports', async () => {
    const record = rows[0]
    const bridge = createBridgeClient({
      callServerTool: async () => ({ structuredContent: { item: record } })
    })
    const http = createHttpClient({
      fetch: (async () =>
        jsonResponse({
          jsonrpc: '2.0',
          id: 1,
          result: { structuredContent: { item: record } }
        })) as unknown as typeof fetch
    })
    const rest = createRestClient({
      fetch: (async () => jsonResponse(record)) as unknown as typeof fetch
    })
    const restEntity = entity({ transports: { get: 'rest' } })
    const args = { id: '1' }
    expect(await bridge.callEntity(entity(), 'get', args)).toEqual(record)
    expect(await http.callEntity(entity(), 'get', args)).toEqual(record)
    expect(await rest.callEntity(restEntity, 'get', args)).toEqual(record)
  })
})

describe('HTTP adapter', () => {
  it('sends a JSON-RPC tools/call envelope with bearer token and same-origin credentials', async () => {
    let url: unknown
    let init: RequestInit | undefined
    const client = createHttpClient({
      endpoint: '/api/mcp',
      credentials: 'same-origin',
      getToken: () => 'secret-token',
      fetch: (async (u: unknown, i: RequestInit) => {
        url = u
        init = i
        return jsonResponse({ jsonrpc: '2.0', id: 1, result: { structuredContent: payload } })
      }) as unknown as typeof fetch
    })
    await client.call('users.list', { limit: 5 })
    expect(url).toBe('/api/mcp')
    expect(init?.credentials).toBe('same-origin')
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer secret-token')
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    expect(body.jsonrpc).toBe('2.0')
    expect(body.method).toBe('tools/call')
    expect(body.params).toEqual({ name: 'users.list', arguments: { limit: 5 } })
  })

  it('rejects with the server message on a JSON-RPC error', async () => {
    const client = createHttpClient({
      fetch: (async () =>
        jsonResponse({
          jsonrpc: '2.0',
          id: 1,
          error: { code: -32602, message: 'unknown tool users.nope' }
        })) as unknown as typeof fetch
    })
    await expect(client.call('users.nope')).rejects.toThrow('unknown tool users.nope')
  })

  it('rejects isError tool results with the server message', async () => {
    const client = createHttpClient({
      fetch: (async () =>
        jsonResponse({
          jsonrpc: '2.0',
          id: 1,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'form invalid: name required' }]
          }
        })) as unknown as typeof fetch
    })
    await expect(client.call('users.create', { name: '' })).rejects.toThrow(
      'form invalid: name required'
    )
  })
})

describe('REST adapter placement', () => {
  it('places path params, query, and body from routeOps and omits undefined', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = []
    const fetchFn = (async (u: unknown, i: RequestInit) => {
      calls.push({
        url: String(u),
        method: i.method ?? 'GET',
        body: i.body ? JSON.parse(String(i.body)) : undefined
      })
      return jsonResponse({ id: '1' })
    }) as unknown as typeof fetch
    const client = createRestClient({ baseUrl: 'https://api.example.com/', fetch: fetchFn })
    const restEntity = entity({ transports: { get: 'rest', create: 'rest' } })

    await client.callEntity(restEntity, 'get', { id: '1', expand: 'posts', junk: undefined })
    expect(calls[0]).toEqual({
      url: 'https://api.example.com/users/1?expand=posts',
      method: 'GET',
      body: undefined
    })

    await client.callEntity(restEntity, 'create', { name: 'Ada', admin: undefined })
    expect(calls[1]).toEqual({
      url: 'https://api.example.com/users',
      method: 'POST',
      body: { name: 'Ada' }
    })
  })

  it('serializes array query values via URLSearchParams and skips undefined', async () => {
    let url = ''
    const client = createRestClient({
      fetch: (async (u: unknown) => {
        url = String(u)
        return jsonResponse({ users: [], nextCursor: undefined })
      }) as unknown as typeof fetch
    })
    const e = entity({
      transports: { list: 'rest' },
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { role: { type: 'array' }, q: { type: 'string' } }
          }
        }
      }
    })
    await client.callEntity(e, 'list', { role: ['a', 'b'], q: undefined })
    expect(url).toBe('/users?role=a&role=b')
  })

  it('rejects entities without routeOps with a typed error naming entity and verb', async () => {
    const client = createRestClient({
      fetch: (async () => jsonResponse({})) as unknown as typeof fetch
    })
    const explicit = entity({ transports: { list: 'rest' }, routeOps: {} })
    const err = await client.callEntity(explicit, 'list').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(McpUiTransportError)
    expect((err as McpUiTransportError).entity).toBe('users')
    expect((err as McpUiTransportError).verb).toBe('list')
    expect(String((err as Error).message)).toContain('users')
    expect(String((err as Error).message)).toContain('list')
  })

  it('rejects non-2xx responses with the server message', async () => {
    const client = createRestClient({
      fetch: (async () =>
        jsonResponse(
          { message: 'user not found' },
          { ok: false, status: 404 }
        )) as unknown as typeof fetch
    })
    await expect(
      client.callEntity(entity({ transports: { get: 'rest' } }), 'get', { id: '9' })
    ).rejects.toThrow('user not found')
  })

  it('sends a JSON body for DELETE args classified in bodySchema', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = []
    const client = createRestClient({
      fetch: (async (u: unknown, i: RequestInit) => {
        calls.push({
          url: String(u),
          method: i.method ?? 'GET',
          body: i.body ? JSON.parse(String(i.body)) : undefined
        })
        return jsonResponse({ ok: true })
      }) as unknown as typeof fetch
    })
    const e = entity({
      transports: { delete: 'rest' },
      tools: { delete: 'users.delete' },
      routeOps: {
        delete: {
          toolName: 'users.delete',
          method: 'DELETE',
          path: '/users/:id',
          paramsSchema: { type: 'object', properties: { id: { type: 'string' } } },
          bodySchema: { type: 'object', properties: { reason: { type: 'string' } } }
        }
      }
    })
    await client.callEntity(e, 'delete', { id: '1', reason: 'duplicate' })
    expect(calls[0]).toEqual({
      url: '/users/1',
      method: 'DELETE',
      body: { reason: 'duplicate' }
    })
  })

  it('rejects a POST arg absent from all defined slot schemas, naming entity/verb/key', async () => {
    const client = createRestClient({
      fetch: (async () => jsonResponse({})) as unknown as typeof fetch
    })
    const err = await client
      .callEntity(entity({ transports: { create: 'rest' } }), 'create', {
        name: 'Ada',
        q: 'search-ish'
      })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(McpUiTransportError)
    expect((err as McpUiTransportError).entity).toBe('users')
    expect((err as McpUiTransportError).verb).toBe('create')
    expect(String((err as Error).message)).toContain('"q"')
  })

  it('rejects a GET arg classified as body instead of dropping it', async () => {
    const client = createRestClient({
      fetch: (async () => jsonResponse({})) as unknown as typeof fetch
    })
    const e = entity({
      transports: { get: 'rest' },
      routeOps: {
        get: {
          toolName: 'users.get',
          method: 'GET',
          path: '/users/:id',
          paramsSchema: { type: 'object', properties: { id: { type: 'string' } } },
          bodySchema: { type: 'object', properties: { filter: { type: 'string' } } }
        }
      }
    })
    const err = await client
      .callEntity(e, 'get', { id: '1', filter: 'active' })
      .catch((e2: unknown) => e2)
    expect(err).toBeInstanceOf(McpUiTransportError)
    expect(String((err as Error).message)).toContain('"filter"')
  })

  it('fills path params by whole name (:id does not clobber :id2)', async () => {
    let url = ''
    const client = createRestClient({
      fetch: (async (u: unknown) => {
        url = String(u)
        return jsonResponse({ ok: true })
      }) as unknown as typeof fetch
    })
    const e = entity({
      transports: { get: 'rest' },
      routeOps: {
        get: {
          toolName: 'users.get',
          method: 'GET',
          path: '/users/:id/sub/:id2',
          paramsSchema: {
            type: 'object',
            properties: { id: { type: 'string' }, id2: { type: 'string' } }
          }
        }
      }
    })
    await client.callEntity(e, 'get', { id: '1', id2: '2' })
    expect(url).toBe('/users/1/sub/2')
  })

  it('documented fallback when no slot schemas are defined: GET args -> query, other methods -> body', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = []
    const client = createRestClient({
      fetch: (async (u: unknown, i: RequestInit) => {
        calls.push({
          url: String(u),
          method: i.method ?? 'GET',
          body: i.body ? JSON.parse(String(i.body)) : undefined
        })
        return jsonResponse({ users: [], ok: true })
      }) as unknown as typeof fetch
    })
    const e = entity({
      transports: { list: 'rest', create: 'rest' },
      routeOps: {
        list: { toolName: 'users.list', method: 'GET', path: '/users' },
        create: { toolName: 'users.create', method: 'POST', path: '/users' }
      }
    })
    await client.callEntity(e, 'list', { limit: 2 })
    expect(calls[0]).toEqual({ url: '/users?limit=2', method: 'GET', body: undefined })
    await client.callEntity(e, 'create', { name: 'Ada' })
    expect(calls[1]).toEqual({ url: '/users', method: 'POST', body: { name: 'Ada' } })
  })
})

describe('transport resolution', () => {
  it('resolves per-verb transport for custom tool keys from manifest.transports', async () => {
    const custom = entity({
      tools: { search: 'users.search' },
      transports: { search: 'rest' },
      routeOps: {
        search: {
          toolName: 'users.search',
          method: 'GET',
          path: '/users/search',
          querySchema: { type: 'object', properties: { q: { type: 'string' } } }
        }
      }
    }) as ManifestEntity
    let url = ''
    const rest = createRestClient({
      fetch: (async (u: unknown) => {
        url = String(u)
        return jsonResponse(payload)
      }) as unknown as typeof fetch
    })
    expect(await rest.callEntity(custom, 'search', { q: 'ada' })).toEqual(payload)
    expect(url).toBe('/users/search?q=ada')
  })

  it('rejects a rest-marked verb on an MCP client instead of silently calling the tool', async () => {
    const bridge = createBridgeClient({
      callServerTool: async () => ({ structuredContent: payload })
    })
    const err = await bridge
      .callEntity(entity({ transports: { list: 'rest' } }), 'list')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(McpUiTransportError)
  })

  it('rejects unknown runtime transport values with McpUiTransportError instead of falling through to MCP', async () => {
    const bridge = createBridgeClient({
      callServerTool: async () => ({ structuredContent: payload })
    })
    const err = await bridge
      .callEntity(entity({ transports: { list: ' carrier-pigeon ' as never } }), 'list')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(McpUiTransportError)
    expect(String((err as Error).message)).toContain('carrier-pigeon')
    expect((err as McpUiTransportError).entity).toBe('users')
    expect((err as McpUiTransportError).verb).toBe('list')
  })

  it('defaults to the client mode when the manifest marks no transport', async () => {
    const unmarked = entity({ transports: {} })
    const bridge = createBridgeClient({
      callServerTool: async () => ({ structuredContent: payload })
    })
    expect(await bridge.callEntity(unmarked, 'list')).toEqual(expected)

    const rest = createRestClient({
      fetch: (async () => jsonResponse(payload)) as unknown as typeof fetch
    })
    expect(await rest.callEntity(unmarked, 'list')).toEqual(expected)
  })
})

describe('bridge connection state', () => {
  it('throws a typed connection error when the app is not connected', async () => {
    const client = createBridgeClient(null)
    await expect(client.call('users.list')).rejects.toBeInstanceOf(McpUiConnectionError)
    await expect(client.callEntity(entity(), 'list')).rejects.toBeInstanceOf(McpUiConnectionError)
  })
})
