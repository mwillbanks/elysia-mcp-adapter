import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useState,
  type ReactNode
} from 'react'
import type { ExtractedList, ManifestEntity, Verb } from '../manifest/types.js'
import type { McpUiClient } from '../runtime/client.js'
import { advanceListArgs, fetchAllRows, initialListArgs, listSupport } from '../args.js'
import { stableStringify } from '../shared.js'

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

export { stableStringify } from '../shared.js'

/** Debounce a rapidly changing value (~250ms): search/filter inputs cost one call per pause, not per keystroke. */
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    if (debounced === value) return
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, debounced, delay])
  return debounced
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
export function useMcpAllRows(
  entity: ManifestEntity,
  options?: { enabled?: boolean; baseArgs?: Record<string, unknown> }
) {
  const client = useMcpUiClient()
  return useQuery({
    queryKey: mcpQueryKey(entity, 'list:all', options?.baseArgs),
    enabled: options?.enabled,
    queryFn: () => fetchAllRows(client, entity, 25, options?.baseArgs ?? {})
  })
}

const INFINITE_PAGE_SIZE = 20

/**
 * Paginated list following the declared contract via the shared args
 * primitives (args.ts): cursor chain when a cursor arg is declared
 * (falling back to `cursor` when none is declared, the historical
 * behavior), else offset/page increments.
 */
export function useMcpInfinite(entity: ManifestEntity, args?: Record<string, unknown>) {
  const client = useMcpUiClient()
  const support = listSupport(entity)
  const cursorArg = support.cursorArg ?? (!support.pageArg ? 'cursor' : undefined)
  return useInfiniteQuery({
    queryKey: mcpQueryKey(entity, 'list', args),
    initialPageParam: {
      ...(args ?? {}),
      ...initialListArgs(entity, INFINITE_PAGE_SIZE)
    } as unknown,
    queryFn: ({ pageParam }) =>
      client.callEntity(
        entity,
        'list',
        pageParam as Record<string, unknown>
      ) as Promise<ExtractedList>,
    getNextPageParam: (lastPage, allPages, lastPageParam, allPageParams) => {
      const fetchedBefore = allPages.slice(0, -1).reduce((n, p) => n + (p.items?.length ?? 0), 0)
      // Verbatim repeated page (server ignoring page args): stop everywhere.
      const lastSignature = JSON.stringify(lastPage.items ?? [])
      if (allPages.slice(0, -1).some((page) => JSON.stringify(page.items ?? []) === lastSignature))
        return undefined
      const usedCursors = (key: string) =>
        allPageParams.map((p) => stableStringify((p as Record<string, unknown> | undefined)?.[key]))
      if (support.cursorArg) {
        // History-aware stop: a cycling cursor (A→B→A) never trips the
        // immediate-repeat check in advanceListArgs.
        if (
          lastPage.nextCursor != null &&
          usedCursors(support.cursorArg).includes(stableStringify(lastPage.nextCursor))
        )
          return undefined
        return advanceListArgs(
          entity,
          lastPageParam as Record<string, unknown>,
          lastPage,
          fetchedBefore,
          allPages[0]?.items.length
        )
      }
      if (cursorArg) {
        // Fallback 'cursor' name (undeclared contract): same history stop.
        return lastPage.nextCursor != null &&
          !usedCursors(cursorArg).includes(stableStringify(lastPage.nextCursor))
          ? { ...(lastPageParam as Record<string, unknown>), [cursorArg]: lastPage.nextCursor }
          : undefined
      }
      return advanceListArgs(
        entity,
        lastPageParam as Record<string, unknown>,
        lastPage,
        fetchedBefore,
        allPages[0]?.items.length
      )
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
