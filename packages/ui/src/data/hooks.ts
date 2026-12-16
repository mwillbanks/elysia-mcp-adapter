import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import type { ExtractedList, ManifestEntity, Verb } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import { fetchAllRows, listSupport } from './table.js'

const ClientContext = createContext<McpUiClient | null>(null)

export function McpUiProvider({ client, children }: { client: McpUiClient; children: ReactNode }) {
  return createElement(ClientContext.Provider, { value: client }, children)
}

export function useMcpUiClient(): McpUiClient {
  const client = useContext(ClientContext)
  if (!client) throw new Error('useMcpUiClient must be used within <McpUiProvider>')
  return client
}

/** Optional variant for views that also accept a `client` prop (prop wins). */
export function useOptionalMcpUiClient(): McpUiClient | null {
  return useContext(ClientContext)
}

/** Deterministic stringify with recursively sorted object keys (stable query-key hash). */
export function stableStringify(value: unknown): string {
  if (value === undefined) return ''
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? ''
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
}

/** Stable query key: `[entity.key, verb, stable-args-hash]`. */
export function mcpQueryKey(
  entity: Pick<ManifestEntity, 'key'>,
  verb: Verb | (string & {}),
  args?: Record<string, unknown>
): readonly [string, string, string] {
  return [entity.key, verb, stableStringify(args ?? {})]
}

/** Invalidate every query belonging to an entity (list, detail, infinite pages). */
export async function invalidateEntityQueries(
  queryClient: QueryClient,
  entityKey: string
): Promise<void> {
  await queryClient.invalidateQueries({
    predicate: (query) => query.queryKey[0] === entityKey
  })
}

export function useMcpQuery(
  entity: ManifestEntity,
  verb: Verb | (string & {}),
  args?: Record<string, unknown>,
  options?: { enabled?: boolean }
): UseQueryResult<unknown> {
  const client = useMcpUiClient()
  return useQuery({
    queryKey: mcpQueryKey(entity, verb, args),
    enabled: options?.enabled,
    queryFn: () => client.callEntity(entity, verb, args)
  })
}

/** Every row of an entity's list, paging through the declared contract (relation selects/labels). */
export function useMcpAllRows(entity: ManifestEntity, options?: { enabled?: boolean }) {
  const client = useMcpUiClient()
  return useQuery({
    queryKey: mcpQueryKey(entity, 'list:all'),
    enabled: options?.enabled,
    queryFn: () => fetchAllRows(client, entity)
  })
}

const INFINITE_PAGE_SIZE = 20

/**
 * Paginated list following the declared contract: cursor chain when a cursor
 * arg is declared (falling back to `cursor` when none is declared, the
 * historical behavior), `offset` increments, or `page`/`pageIndex`
 * increments while pages stay full. Page/offset modes send the declared
 * page-size arg at INFINITE_PAGE_SIZE.
 */
export function useMcpInfinite(entity: ManifestEntity, args?: Record<string, unknown>) {
  const client = useMcpUiClient()
  const support = listSupport(entity)
  const cursorArg = support.cursorArg ?? (!support.pageArg ? 'cursor' : undefined)
  return useInfiniteQuery({
    queryKey: mcpQueryKey(entity, 'list', args),
    initialPageParam: undefined as unknown,
    queryFn: ({ pageParam }) => {
      const pageArgs: Record<string, unknown> = { ...(args ?? {}) }
      if (cursorArg) {
        if (pageParam !== undefined) pageArgs[cursorArg] = pageParam
      } else if (support.pageArg === 'offset') {
        pageArgs.offset = (pageParam as number | undefined) ?? 0
        if (support.pageSizeArg) pageArgs[support.pageSizeArg] = INFINITE_PAGE_SIZE
      } else if (support.pageArg) {
        pageArgs[support.pageArg] = (pageParam as number | undefined) ?? 1
        if (support.pageSizeArg) pageArgs[support.pageSizeArg] = INFINITE_PAGE_SIZE
      }
      return client.callEntity(entity, 'list', pageArgs) as Promise<ExtractedList>
    },
    getNextPageParam: (lastPage, allPages) => {
      if (cursorArg) return lastPage.nextCursor
      const fetched = allPages.reduce((n, p) => n + (p.items?.length ?? 0), 0)
      const hasMore =
        lastPage.total !== undefined
          ? fetched < lastPage.total
          : (lastPage.items?.length ?? 0) >= INFINITE_PAGE_SIZE
      if (!hasMore) return undefined
      return support.pageArg === 'offset' ? fetched : allPages.length + 1
    }
  })
}

/** Mutation for an entity verb; on success invalidates the entity's list+detail queries. */
export function useMcpMutation(
  entity: ManifestEntity,
  verb: Verb | (string & {})
): UseMutationResult<unknown, Error, Record<string, unknown> | undefined> {
  const client = useMcpUiClient()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args?: Record<string, unknown>) => client.callEntity(entity, verb, args),
    onSuccess: () => invalidateEntityQueries(queryClient, entity.key)
  })
}
