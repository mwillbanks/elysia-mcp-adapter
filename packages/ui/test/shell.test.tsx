import './setup-dom.js'
import { afterEach, describe, expect, it } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { McpAppConfig } from '../src/config.js'
import type { ManifestEntity, McpUiManifest } from '../src/manifest/types.js'
import type { McpUiClient } from '../src/runtime/client.js'
import { AppShell, navEntities } from '../src/shell/index.js'
import type { CrudNavigateAction } from '../src/crud/registry-parts.js'

const entity = (key: string, over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key,
    title: key[0]!.toUpperCase() + key.slice(1),
    idField: 'id',
    tools: { list: `${key}.list`, get: `${key}.get`, create: `${key}.create` },
    routeOps: {},
    transports: {},
    relations: [],
    views: { list: true, detail: true, create: false, update: false, delete: false },
    fields: [
      { name: 'id', type: 'string', label: 'Id', required: false, readOnly: true },
      { name: 'name', type: 'string', label: 'Name', required: true }
    ],
    ...over
  }) as ManifestEntity

const manifest = (entities: ManifestEntity[]): McpUiManifest => ({
  version: 1,
  app: { name: 'admin', title: 'Admin' },
  entities,
  warnings: []
})

const config = (over: Partial<McpAppConfig> = {}): McpAppConfig =>
  ({
    name: 'admin',
    entities: [],
    routes: [],
    widgets: [],
    include: [],
    exclude: [],
    ...over
  }) as McpAppConfig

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
    r.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        {node}
      </QueryClientProvider>
    )
  })
}

async function flush(times = 15) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
  }
}

const client: McpUiClient = {
  mode: 'bridge',
  host: {},
  call: async () => null,
  callEntity: async (e, verb) =>
    verb === 'list' ? { items: [{ id: '1', name: `${e.title} row` }] } : { id: '1', name: 'row' }
}

describe('navEntities', () => {
  it('requires list or detail view (documented rule)', () => {
    const listed = entity('listed')
    const detailOnly = entity('detailonly', {
      views: { list: false, detail: true, create: false, update: false, delete: false }
    })
    const neither = entity('neither', {
      views: { list: false, detail: false, create: false, update: false, delete: false }
    })
    expect(navEntities([listed, detailOnly, neither]).map((e) => e.key)).toEqual([
      'listed',
      'detailonly'
    ])
  })
})

describe('AppShell', () => {
  it('nav lists only manifest entities plus config custom routes', async () => {
    const Custom = () => <p>custom-page</p>
    render(
      <AppShell
        manifest={manifest([entity('users'), entity('teams')])}
        config={config({ routes: [{ path: '/settings', component: Custom }] })}
        client={client}
      />
    )
    await flush()
    expect(document.body.textContent).toContain('Users')
    expect(document.body.textContent).toContain('Teams')
    expect(document.querySelector('a[href="/settings"]')).toBeTruthy()
    // default view is first entity list
    expect(document.body.textContent).toContain('Users row')
  })

  it('respects views:{delete:false} — no delete affordance downstream', async () => {
    render(<AppShell manifest={manifest([entity('users')])} config={config()} client={client} />)
    await flush()
    expect(document.body.textContent).toContain('Users row')
    const buttons = [...document.querySelectorAll('button')].map((b) => b.textContent?.trim())
    expect(buttons).not.toContain('Delete')
  })

  it('whole-view escape: custom entity list component receives {entity, client, navigate}', async () => {
    let seen: { entityKey?: string; hasClient?: boolean; hasNavigate?: boolean } = {}
    const CustomList = (props: {
      entity: ManifestEntity
      client?: McpUiClient
      navigate?: (a: CrudNavigateAction) => void
    }) => {
      seen = {
        entityKey: props.entity.key,
        hasClient: Boolean(props.client),
        hasNavigate: typeof props.navigate === 'function'
      }
      return <p>custom-list-view</p>
    }
    render(
      <AppShell
        manifest={manifest([entity('users')])}
        config={config()}
        client={client}
        registry={{ entities: { users: { views: { list: CustomList } } } }}
      />
    )
    await flush()
    expect(document.body.textContent).toContain('custom-list-view')
    expect(seen).toEqual({ entityKey: 'users', hasClient: true, hasNavigate: true })
  })

  it('custom config route renders its component at its path', async () => {
    const Custom = () => <p>settings-page</p>
    render(
      <AppShell
        manifest={manifest([entity('users')])}
        config={config({ routes: [{ path: '/settings', component: Custom }] })}
        client={client}
        initialPath="/settings"
      />
    )
    await flush()
    expect(document.body.textContent).toContain('settings-page')
  })

  it('header/sidebarFooter/pageActions slots render in shell locations', async () => {
    render(
      <AppShell
        manifest={manifest([entity('users')])}
        config={config()}
        client={client}
        registry={{
          slots: {
            header: () => <span>slot-header</span>,
            sidebarFooter: () => <span>slot-footer</span>,
            pageActions: () => <span>slot-actions</span>
          }
        }}
      />
    )
    await flush()
    const text = document.body.textContent ?? ''
    expect(text).toContain('slot-header')
    expect(text).toContain('slot-footer')
    expect(text).toContain('slot-actions')
  })
})
