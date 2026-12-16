import {
  authorizationHeader,
  errorMessageFrom,
  makeClient,
  McpUiToolError,
  normalizeToolResult,
  parseJsonText,
  resolveFetchClient,
  type FetchClientOptions
} from './client.js'

export interface HttpClientOptions extends FetchClientOptions {
  /** JSON-RPC endpoint. Defaults to `/mcp`. */
  endpoint?: string
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * MCP-over-HTTP client: JSON-RPC 2.0 `tools/call` POSTs to the endpoint.
 * Auth is limited to an optional bearer token from `getToken()`; credentials
 * default to same-origin. No auth flows are invented here.
 */
export function createHttpClient(options: HttpClientOptions = {}) {
  const endpoint = options.endpoint ?? '/mcp'
  const { fetchFn, credentials, getToken, host } = resolveFetchClient(options)
  let nextId = 1

  const callTool = async (tool: string, args?: Record<string, unknown>): Promise<unknown> => {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(await authorizationHeader(getToken))
      },
      credentials,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: nextId++,
        method: 'tools/call',
        params: { name: tool, arguments: args ?? {} }
      })
    })
    const text = await res.text()
    const payload = parseJsonText(text)
    if (!res.ok) throw new McpUiToolError(errorMessageFrom(payload, text, res.status))
    if (isRecord(payload) && isRecord(payload.error)) {
      throw new McpUiToolError(errorMessageFrom(payload, text))
    }
    return isRecord(payload) ? payload.result : payload
  }

  return makeClient({
    mode: 'http',
    host,
    callTool,
    call: async (tool, args) => normalizeToolResult(await callTool(tool, args))
  })
}
