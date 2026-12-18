import './setup-dom.js'
import { afterEach, describe, expect, it } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ManifestEntity } from '../src/manifest/index.js'
import type { McpUiClient } from '../src/runtime/client.js'
import { McpUiConnectionError } from '../src/runtime/client.js'
import { createBridgeClient } from '../src/runtime/bridge.js'
import {
  McpUiProvider,
  mcpQueryKey,
  useMcpInfinite,
  useMcpMutation,
  useMcpQuery
} from '../src/data/hooks.js'

const rows = [
  { id: '1', name: 'Ada' },
  { id: '2', name: 'Bo' }
]

const entity = (over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key: 'users',
    title: 'Users',
    idField: 'id',
    collectionKey: 'users',
    tools: { list: 'users.list', get: 'users.get', create: 'users.create' },
    routeOps: {},
    fields: [],
    relations: [],
    views: { list: true, detail: true, create: 'page', update: false, delete: false },
    transports: {},
    ...over
  }) as ManifestEntity

const fakeClient = (callEntity: McpUiClient['callEntity']): McpUiClient => ({
  mode: 'bridge',
  host: {},
  call: async () => null,
  callEntity
})

let root: Root | undefined
afterEach(() => {
  if (root) act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})

function render(
  Probe: React.ComponentType,
  client: McpUiClient,
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  const r = root
  act(() => {
    r.render(
      <QueryClientProvider client={qc}>
        <McpUiProvider client={client}>
          <Probe />
        </McpUiProvider>
      </QueryClientProvider>
    )
  })
  return { qc }
}

async function flush(times = 15) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

describe('useMcpQuery', () => {
  it('fetches through the client and keys queries by [entity, verb, stable args hash]', async () => {
    const calls: unknown[] = []
    const client = fakeClient(async (_e, verb, args) => {
      calls.push([verb, args])
      return { items: rows, nextCursor: 'cur_1' }
    })
    const users = entity()
    let result!: ReturnType<typeof useMcpQuery>
    function Probe() {
      result = useMcpQuery(users, 'list', { b: 2, a: 1 })
      return null
    }
    const { qc } = render(Probe, client)
    await flush()
    expect(result.data).toEqual({ items: rows, nextCursor: 'cur_1' })
    expect(calls).toEqual([['list', { b: 2, a: 1 }]])
    const expectedKey = mcpQueryKey(entity(), 'list', { a: 1, b: 2 })
    expect(expectedKey[0]).toBe('users')
    expect(expectedKey[1]).toBe('list')
    expect(qc.getQueryCache().find({ queryKey: expectedKey })).toBeDefined()
    // Arg key order must not change the hash.
    expect(mcpQueryKey(entity(), 'list', { b: 2, a: 1 })).toEqual(expectedKey)
  })

  it('surfaces a bridge-not-connected error as the query error', async () => {
    const client = createBridgeClient(null)
    const users = entity()
    let result!: ReturnType<typeof useMcpQuery>
    function Probe() {
      result = useMcpQuery(users, 'list')
      return null
    }
    render(Probe, client)
    await flush()
    expect(result.error).toBeInstanceOf(McpUiConnectionError)
    expect(result.data).toBeUndefined()
  })
})

describe('useMcpInfinite cursor arg name', () => {
  it('sends the declared cursor arg name (nextCursor), not hardcoded cursor', async () => {
    const seen: unknown[] = []
    const client = fakeClient(async (_e, _verb, args) => {
      seen.push(args)
      const a = args as { nextCursor?: unknown } | undefined
      return a?.nextCursor === undefined
        ? { items: rows.slice(0, 1), nextCursor: 'cur_2' }
        : { items: rows.slice(1) }
    })
    const users = entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { nextCursor: { type: 'string' } } }
        }
      }
    } as never)
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush()
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(seen.map((a) => (a as { nextCursor?: unknown })?.nextCursor)).toEqual([
      undefined,
      'cur_2'
    ])
    expect(seen.some((a) => a && typeof a === 'object' && 'cursor' in a)).toBe(false)
  })
})

describe('useMcpInfinite offset/page contracts (round-8)', () => {
  it('pages an offset contract until a short page / total exhausted', async () => {
    const all = Array.from({ length: 45 }, (_, i) => ({ id: String(i + 1) }))
    const client = fakeClient(async (_e, _verb, args) => {
      const a = (args ?? {}) as { offset?: number; limit?: number }
      const off = a.offset ?? 0
      const lim = a.limit ?? 20
      return { items: all.slice(off, off + lim), total: all.length }
    })
    const users = entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { offset: { type: 'number' }, limit: { type: 'number' } }
          }
        }
      }
    } as never)
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush()
    expect(result.data?.pages).toHaveLength(1)
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(result.data?.pages).toHaveLength(2)
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(result.data?.pages).toHaveLength(3)
    expect(result.hasNextPage).toBe(false)
    const fetched = result.data!.pages.flatMap((p) => (p as { items: unknown[] }).items)
    expect(fetched.length).toBe(45)
  })

  it('pages a page-arg contract while pages are full', async () => {
    const client = fakeClient(async (_e, _verb, args) => {
      const a = (args ?? {}) as { page?: number; limit?: number }
      const page = a.page ?? 1
      const lim = a.limit ?? 20
      const all = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1) }))
      return { items: all.slice((page - 1) * lim, page * lim) }
    })
    const users = entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { page: { type: 'number' }, limit: { type: 'number' } }
          }
        }
      }
    } as never)
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe2() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe2, client)
    await flush()
    expect(result.data?.pages).toHaveLength(1)
    expect(result.hasNextPage).toBe(true)
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(result.data?.pages).toHaveLength(2)
    expect(result.hasNextPage).toBe(false)
  })
})

describe('useMcpInfinite repeated cursor (round-13)', () => {
  it('stops when the server repeats the same cursor instead of appending duplicates forever', async () => {
    const client = fakeClient(async (_e, _verb, _args) => ({
      items: [{ id: '1' }],
      nextCursor: 'c2'
    }))
    const users = entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      }
    } as never)
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush()
    expect(result.hasNextPage).toBe(true)
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(result.hasNextPage).toBe(false)
  })
})

describe('useMcpInfinite alternating cursor (round-14)', () => {
  it('stops when the next cursor was already used (A→B→A cycle)', async () => {
    const client = fakeClient(async (_e, _verb, args) => {
      const cursor = (args as { cursor?: unknown } | undefined)?.cursor
      return {
        items: [{ id: String(cursor ?? 'start') }],
        nextCursor: cursor === 'A' ? 'B' : 'A'
      }
    })
    const users = entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      }
    } as never)
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush(40)
    expect(result.data?.pages).toHaveLength(1)
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(result.data?.pages).toHaveLength(3)
    expect(result.hasNextPage).toBe(false)
  })
})

describe('useMcpInfinite repeated page (round-16)', () => {
  it('stops when a page-mode server repeats the previous page verbatim', async () => {
    const client = fakeClient(async () => ({ items: [{ id: '1' }, { id: '2' }] }))
    const users = entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { page: { type: 'number' }, limit: { type: 'number' } }
          }
        }
      }
    } as never)
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush(40)
    expect(result.data?.pages).toHaveLength(1)
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(result.data?.pages).toHaveLength(2)
    expect(result.hasNextPage).toBe(false)
  })
})

describe('useMcpInfinite object cursor cycle (round-18)', () => {
  it('stops when an object cursor repeats by value, not reference', async () => {
    const client = fakeClient(async (_e, _verb, args) => {
      const a = args as { cursor?: { after: number } } | undefined
      const after = a?.cursor?.after
      return {
        items: [{ id: String(after ?? 'start') }],
        nextCursor: { after: after === 1 ? 2 : 1 }
      }
    })
    const users = entity()
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush(40)
    expect(result.data?.pages).toHaveLength(1)
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(result.data?.pages).toHaveLength(3)
    expect(result.hasNextPage).toBe(false)
  })
})

describe('useMcpInfinite limit-only contract (round-27)', () => {
  it('does not offer a next page (escalation prefixes would duplicate rows when appended)', async () => {
    const client = fakeClient(async (_e, _verb, args) => {
      const lim =
        typeof (args as { limit?: unknown })?.limit === 'number'
          ? (args as { limit: number }).limit
          : 20
      return { items: Array.from({ length: lim }, (_, i) => ({ id: String(i + 1) })), total: 100 }
    })
    const users = entity({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { limit: { type: 'number' } } }
        }
      }
    } as never)
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush(40)
    expect(result.data?.pages).toHaveLength(1)
    expect(result.hasNextPage).toBe(false)
  })
})

describe('useMcpInfinite', () => {
  it('pages using the extracted nextCursor', async () => {
    const seenCursors: unknown[] = []
    const client = fakeClient(async (_e, _verb, args) => {
      const cursor = (args as { cursor?: unknown } | undefined)?.cursor
      seenCursors.push(cursor)
      return cursor === undefined
        ? { items: rows.slice(0, 1), nextCursor: 'cur_2' }
        : { items: rows.slice(1) }
    })
    const users = entity()
    let result!: ReturnType<typeof useMcpInfinite>
    function Probe() {
      result = useMcpInfinite(users)
      return null
    }
    render(Probe, client)
    await flush()
    expect(result.data?.pages).toEqual([{ items: rows.slice(0, 1), nextCursor: 'cur_2' }])
    expect(result.hasNextPage).toBe(true)

    await act(async () => {
      await result.fetchNextPage()
    })
    await flush()
    expect(seenCursors).toEqual([undefined, 'cur_2'])
    expect(result.data?.pages).toEqual([
      { items: rows.slice(0, 1), nextCursor: 'cur_2' },
      { items: rows.slice(1) }
    ])
    expect(result.hasNextPage).toBe(false)
  })
})

describe('useMcpMutation', () => {
  it('invalidates the entity list and detail queries on success', async () => {
    const client = fakeClient(async (_e, verb) =>
      verb === 'create' ? { id: '3', name: 'Cy' } : { items: rows }
    )
    const users = entity()
    let result!: ReturnType<typeof useMcpMutation>
    function Probe() {
      result = useMcpMutation(users, 'create')
      return null
    }
    const { qc } = render(Probe, client)
    const listKey = mcpQueryKey(entity(), 'list', {})
    const detailKey = mcpQueryKey(entity(), 'get', { id: '1' })
    const otherKey = mcpQueryKey(entity({ key: 'posts' }), 'list', {})
    qc.setQueryData(listKey, { items: rows })
    qc.setQueryData(detailKey, rows[0])
    qc.setQueryData(otherKey, { items: [] })

    await act(async () => {
      await result.mutateAsync({ name: 'Cy' })
    })
    await flush()
    expect(qc.getQueryState(listKey)?.isInvalidated).toBe(true)
    expect(qc.getQueryState(detailKey)?.isInvalidated).toBe(true)
    expect(qc.getQueryState(otherKey)?.isInvalidated).toBe(false)
  })
})
