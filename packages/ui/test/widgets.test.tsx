import './setup-dom.js'
import { afterEach, describe, expect, it, spyOn } from 'bun:test'
import * as appHooks from '@modelcontextprotocol/ext-apps/react'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { McpAppConfig } from '../src/config.js'
import type { McpUiManifest } from '../src/manifest/types.js'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { entrySource } from '../src/build/index.js'
import { mountMcpUiSurface, readInjectedUi, type InjectedUi } from '../src/client-app.js'
import { createMcpApp, widget } from '../src/index.js'
import { FixtureWidget } from './fixtures/fixture-widget.js'
import { useBridgeClient, type BridgeToolResultParams } from '../src/runtime/bridge.js'
import {
  McpUiForbiddenToolError,
  type HostContext,
  type McpUiClient
} from '../src/runtime/client.js'
import {
  useWidget,
  WidgetShell,
  widgetForTool,
  type WidgetContextValue
} from '../src/widgets/index.js'

const manifest: McpUiManifest = {
  version: 1,
  app: { name: 'admin', title: 'Admin' },
  entities: [
    {
      key: 'users',
      title: 'Users',
      idField: 'id',
      tools: { list: 'users.list', get: 'users.get' },
      routeOps: {},
      transports: {},
      relations: [],
      views: { list: true, detail: true, create: false, update: false, delete: false },
      fields: [{ name: 'id', type: 'string', label: 'Id', required: false }]
    }
  ],
  warnings: [],
  widgets: [{ name: 'orders.track', tool: 'orders.track' }]
}

const config: McpAppConfig = {
  name: 'admin',
  theme: { primary: '#123456', dark: { primary: '#654321' } },
  entities: [],
  routes: [],
  widgets: [],
  include: [],
  exclude: []
}

let root: Root | undefined
afterEach(() => {
  if (root) act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})

function render(node: ReactNode) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  const r = root
  act(() => {
    r.render(node)
  })
}

it('renders the connected host context without replacing the bridge client', () => {
  const connection = spyOn(appHooks, 'useApp')
  let current: McpUiClient | undefined
  function HostTheme() {
    current = useBridgeClient()
    return <span>{current.host.theme ?? 'fallback'}</span>
  }
  try {
    connection.mockReturnValue({ app: null } as ReturnType<typeof appHooks.useApp>)
    render(<HostTheme />)
    expect(document.body.textContent).toBe('fallback')
    const initial = current
    connection.mockReturnValue({
      app: { getHostContext: () => ({ theme: 'dark' }) }
    } as unknown as ReturnType<typeof appHooks.useApp>)
    act(() => root?.render(<HostTheme />))
    expect(document.body.textContent).toBe('dark')
    expect(current).toBe(initial)
  } finally {
    connection.mockRestore()
  }
})

function fakeClient(host: HostContext = {}) {
  const calls: { tool: string; args?: Record<string, unknown> }[] = []
  const client: McpUiClient = {
    mode: 'bridge',
    host,
    call: async (tool, args) => {
      calls.push({ tool, args })
      return { ok: tool }
    },
    callEntity: async () => null
  }
  return { client, calls }
}

let captured: WidgetContextValue<any> | undefined
function Probe() {
  const widget = useWidget<{ orderId?: number }>()
  captured = widget
  return <p>order:{widget.data?.orderId ?? 'none'}</p>
}

describe('WidgetShell + useWidget', () => {
  it('delivers tool structuredContent as data', () => {
    const { client } = fakeClient()
    render(
      <WidgetShell client={client} manifest={manifest} data={{ orderId: 42 }}>
        <Probe />
      </WidgetShell>
    )
    expect(document.body.textContent).toContain('order:42')
    expect(captured?.data).toEqual({ orderId: 42 })
  })

  it('host tool re-run updates data via bridge toolresult', () => {
    const handlers: ((params: BridgeToolResultParams) => void)[] = []
    const app = {
      callServerTool: async () => null,
      addEventListener: (
        _type: 'toolresult',
        handler: (params: BridgeToolResultParams) => void
      ) => {
        handlers.push(handler)
      }
    }
    const { client } = fakeClient()
    render(
      <WidgetShell client={client} manifest={manifest} data={{ orderId: 1 }} app={app}>
        <Probe />
      </WidgetShell>
    )
    expect(document.body.textContent).toContain('order:1')
    act(() => {
      for (const h of handlers) h({ content: [], structuredContent: { orderId: 99 } })
    })
    expect(document.body.textContent).toContain('order:99')
    expect(captured?.data).toEqual({ orderId: 99 })
  })

  it('publishModelContext forwards payload to host (object passthrough, string wrapped)', async () => {
    const seen: unknown[] = []
    const { client } = fakeClient({
      publishModelContext: async (data) => {
        seen.push(data)
        return {}
      }
    })
    render(
      <WidgetShell client={client} manifest={manifest} data={{}}>
        <Probe />
      </WidgetShell>
    )
    await act(async () => {
      await captured!.publishModelContext({ structuredContent: { selected: 'o1' } })
      await captured!.publishModelContext('selected o2')
    })
    expect(seen).toEqual([
      { structuredContent: { selected: 'o1' } },
      { content: [{ type: 'text', text: 'selected o2' }] }
    ])
  })

  it('sendMessage wraps plain strings into user text content', async () => {
    const seen: unknown[] = []
    const { client } = fakeClient({
      sendMessage: async (message) => {
        seen.push(message)
        return {}
      }
    })
    render(
      <WidgetShell client={client} manifest={manifest} data={{}}>
        <Probe />
      </WidgetShell>
    )
    await act(async () => {
      await captured!.sendMessage('track my order')
    })
    expect(seen).toEqual([{ role: 'user', content: [{ type: 'text', text: 'track my order' }] }])
  })

  it('call allows app-visible tools and rejects non-manifest tools typed, without reaching client', async () => {
    const { client, calls } = fakeClient()
    render(
      <WidgetShell client={client} manifest={manifest} data={{}}>
        <Probe />
      </WidgetShell>
    )
    await act(async () => {
      await expect(captured!.call('users.list', {})).resolves.toEqual({ ok: 'users.list' })
    })
    expect(calls.map((c) => c.tool)).toEqual(['users.list'])

    let error: unknown
    await act(async () => {
      try {
        await captured!.call('secrets.modelOnly', {})
      } catch (e) {
        error = e
      }
    })
    expect(error).toBeInstanceOf(McpUiForbiddenToolError)
    expect((error as McpUiForbiddenToolError).code).toBe('tool-not-app-visible')
    expect(calls.map((c) => c.tool)).toEqual(['users.list'])
  })

  it('call wraps flat args into the envelope for route-backed envelope tools', async () => {
    const { client, calls } = fakeClient()
    const envManifest = {
      ...manifest,
      entities: [
        {
          ...manifest.entities[0]!,
          routeOps: {
            get: {
              toolName: 'users.get',
              method: 'GET',
              path: '/users/:id',
              inputMode: 'envelope',
              paramsSchema: { type: 'object', properties: { id: { type: 'string' } } }
            }
          }
        }
      ]
    } as typeof manifest
    render(
      <WidgetShell client={client} manifest={envManifest} data={{}}>
        <Probe />
      </WidgetShell>
    )
    await act(async () => {
      await captured!.call('users.get', { id: '1' })
    })
    expect(calls).toEqual([{ tool: 'users.get', args: { params: { id: '1' } } }])
  })

  it('standalone (no bridge/host): displays injected data, call routed through injected client', async () => {
    const { client, calls } = fakeClient({})
    render(
      <WidgetShell client={client} data={{ orderId: 7 }}>
        <Probe />
      </WidgetShell>
    )
    expect(document.body.textContent).toContain('order:7')
    await act(async () => {
      await expect(captured!.call('anything.standalone')).resolves.toEqual({
        ok: 'anything.standalone'
      })
    })
    expect(calls.map((c) => c.tool)).toEqual(['anything.standalone'])
    expect(captured!.host).toEqual({})
  })

  it('applies app theme + host dark with no shell/router chrome', () => {
    const { client } = fakeClient({ theme: 'dark' })
    render(
      <WidgetShell client={client} manifest={manifest} config={config} data={{ orderId: 3 }}>
        <Probe />
      </WidgetShell>
    )
    const themed = document.querySelector('[data-mcp-ui-theme="dark"]') as HTMLElement | null
    expect(themed).toBeTruthy()
    // Host dark selects the theme's dark layer over the light tokens.
    expect(themed?.style.getPropertyValue('--primary')).toBe('#654321')
    expect(themed?.style.getPropertyValue('--background')).toBe('#0a0a0a')
    expect(document.body.textContent).not.toContain('Admin')
    expect(document.querySelector('nav')).toBeNull()
  })

  it('a throwing widget shows the fallback and recovers on the next toolresult (round-31)', () => {
    const handlers: ((params: BridgeToolResultParams) => void)[] = []
    const app = {
      callServerTool: async () => null,
      addEventListener: (
        _type: 'toolresult',
        handler: (params: BridgeToolResultParams) => void
      ) => {
        handlers.push(handler)
      }
    }
    const Fragile = () => {
      const widget = useWidget<{ bad?: boolean; orderId?: number }>()
      if (widget.data?.bad) throw new Error('bad-result-shape')
      return <p>order:{widget.data?.orderId ?? 'none'}</p>
    }
    const { client } = fakeClient()
    render(
      <WidgetShell client={client} manifest={manifest} data={{ bad: true, orderId: 1 }} app={app}>
        <Fragile />
      </WidgetShell>
    )
    expect(document.body.textContent).toContain('bad-result-shape')
    act(() => {
      for (const h of handlers) h({ content: [], structuredContent: { bad: false, orderId: 99 } })
    })
    expect(document.body.textContent).toContain('order:99')
    expect(document.body.textContent).not.toContain('bad-result-shape')
  })

  it('useWidget outside a WidgetShell throws', () => {
    expect(() => render(<Probe />)).toThrow('useWidget must be used within <WidgetShell>')
  })
})

describe('mountMcpUiSurface (injected client, no bridge)', () => {
  function injectScripts(surface: string) {
    document.body.innerHTML =
      `<script type="application/json" data-mcp-ui-manifest>${JSON.stringify(manifest)}</script>` +
      `<script type="application/json" data-mcp-ui-surface>${JSON.stringify(surface)}</script>` +
      `<div id="root"></div>`
  }

  async function flushMount() {
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
      })
    }
  }

  it('widget surface renders through WidgetShell with useWidget data + call', async () => {
    injectScripts('orders.track')
    const { client, calls } = fakeClient()
    const injected: InjectedUi = readInjectedUi()
    expect(injected.surface).toBe('orders.track')
    expect(injected.manifest?.app.name).toBe('admin')
    mountMcpUiSurface({ client, component: Probe, data: { orderId: 5 } })
    await flushMount()
    expect(document.body.textContent).toContain('order:5')
    await act(async () => {
      await captured!.call('orders.track')
    })
    expect(calls.map((c) => c.tool)).toEqual(['orders.track'])
  })

  it('top-level mount without a client uses the standalone HTTP client (live regression)', async () => {
    injectScripts('index')
    const calls: { url: string; body: string }[] = []
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body ?? '') })
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            content: [{ type: 'text', text: '{}' }],
            structuredContent: { items: [{ id: '1' }], total: 1 }
          }
        }),
        { headers: { 'content-type': 'application/json' } }
      )
    }) as typeof fetch
    try {
      mountMcpUiSurface({})
      await flushMount()
      expect(document.body.textContent).not.toContain('MCP host app is not connected')
      expect(calls.some((c) => c.url === '/mcp' && c.body.includes('users.list'))).toBe(true)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('app surface without manifest scripts renders the dev placeholder', async () => {
    document.body.innerHTML = '<div id="root"></div>'
    const { client } = fakeClient()
    mountMcpUiSurface({ client, surface: 'index' })
    await flushMount()
    expect(document.querySelector('[data-mcp-ui-shell="index"]')?.textContent).toContain('MCP UI')
  })
})

describe('built entry end-to-end (generated entrySource executed)', () => {
  it('defModule index entry: def config reaches AppShell (theme + route nav)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcp-ui-entry-test-'))
    const entryPath = join(dir, 'entry.tsx')
    await writeFile(
      entryPath,
      entrySource('index', createMcpApp({ name: 'admin' }), {
        defModule: fileURLToPath(new URL('./fixtures/build-def.tsx', import.meta.url))
      })
    )
    document.body.innerHTML =
      `<script type="application/json" data-mcp-ui-manifest>${JSON.stringify(manifest)}</script>` +
      `<script type="application/json" data-mcp-ui-surface>"index"</script>` +
      `<div id="root"></div>`
    try {
      await import(entryPath)
      for (let i = 0; i < 15; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 5))
        })
      }
      const themed = document.querySelector('[data-mcp-ui-theme]') as HTMLElement | null
      expect(themed).toBeTruthy()
      expect(themed?.style.getPropertyValue('--primary')).toBe('#123456')
      expect(document.querySelector('a[href="/settings"]')).toBeTruthy()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('widgetForTool', () => {
  it('resolves manifest widget entry by its tool', () => {
    expect(widgetForTool(manifest, 'orders.track')).toEqual({
      name: 'orders.track',
      tool: 'orders.track'
    })
    expect(widgetForTool(manifest, 'users.list')).toBeUndefined()
    expect(widgetForTool({ ...manifest, widgets: undefined }, 'orders.track')).toBeUndefined()
  })
})
