import { describe, expect, test } from 'bun:test'
import { widgetForTool } from '@mwillbanks/elysia-mcp-adapter-ui/widgets'
import { app } from './server.js'

function assertSelfContained(html: string): void {
  expect(html.trimStart().toLowerCase().startsWith('<!doctype html')).toBe(true)
  const markupOnly = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, '')
  expect(/<(?:script|link|img|source)\b[^>]+(?:src|href)=["'](?!data:|#)/iu.test(markupOnly)).toBe(
    false
  )
  expect(/sourceMappingURL|vite\/client|@vite|\/Volumes\/|\/Users\//u.test(html)).toBe(false)
}

async function rpc(method: string, params: Record<string, unknown> = {}) {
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
        ...(typeof name === 'string' ? { 'mcp-name': name } : {})
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'ui-widget-smoke', version: '1.0.0' },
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

describe('ui-widget example', () => {
  test('widget surface builds single-file via defModule (multi-file imports intact)', async () => {
    const html = await Bun.file(new URL('./dist/mcp-ui/orders.track.html', import.meta.url)).text()
    assertSelfContained(html)
    expect(html).toContain('order-tracking-card')
  })

  test('orders.track tool result feeds the widget surface', async () => {
    const tools = await rpc('tools/list')
    expect(tools.result.tools.find((t: any) => t.name === 'orders.track')._meta.ui).toMatchObject({
      resourceUri: 'ui://tracker/orders.track.html'
    })

    const call = await rpc('tools/call', { name: 'orders.track', arguments: { id: '9' } })
    expect(call.result.structuredContent).toMatchObject({ id: '9', status: 'pending', total: 42.5 })

    const read = await rpc('resources/read', { uri: 'ui://tracker/orders.track.html' })
    const html = read.result.contents[0].text as string
    expect(html).not.toContain('<!--mcp-ui-manifest-->')
    const manifest = injectedManifest(html)
    expect(manifest.entities).toEqual([])
    expect(manifest.widgets).toContainEqual(
      expect.objectContaining({ name: 'orders.track', tool: 'orders.track' })
    )
    expect(widgetForTool(manifest, 'orders.track')?.name).toBe('orders.track')
  })
})
