import './setup-dom.js'
import { afterEach, describe, expect, it } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { McpAppConfig } from '../src/config.js'
import type { ManifestEntity, McpUiManifest } from '../src/manifest/types.js'
import type { McpUiClient } from '../src/runtime/client.js'
import { AppShell, navEntities } from '../src/shell/index.js'
import { matchEntityRoute, pathForView, resolveEntityRoutes } from '../src/routing.js'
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

describe('matchEntityRoute static-over-param', () => {
  it('/users/new matches create, not detail with id="new"', () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: 'page', update: false, delete: false }
    })
    const resolved = resolveEntityRoutes(config(), e, { mode: 'bridge' })
    expect(matchEntityRoute(resolved, '/users/new')).toEqual({ view: 'create' })
    expect(matchEntityRoute(resolved, '/users/7')).toEqual({ view: 'detail', id: '7' })
  })
})

describe('matchEntityRoute normalization (round-7)', () => {
  it('tolerates trailing slashes and decodes encoded ids', () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: 'page', update: false, delete: false }
    })
    const resolved = resolveEntityRoutes(config(), e, { mode: 'bridge' })
    expect(matchEntityRoute(resolved, '/users/new/')).toEqual({ view: 'create' })
    expect(matchEntityRoute(resolved, '/users/a%20b')).toEqual({ view: 'detail', id: 'a b' })
  })
})

describe('standalone landing base (round-11)', () => {
  it('landing at the exact base path keeps the base on nav pushState', async () => {
    const pushed: string[] = []
    const original = window.history.pushState.bind(window.history)
    window.history.pushState = (_state: unknown, _title: string, url?: string | URL | null) => {
      if (url) pushed.push(String(url))
    }
    try {
      render(
        <AppShell
          manifest={manifest([entity('users')])}
          config={config()}
          client={{ ...client, mode: 'http' }}
          initialPath="/admin"
        />
      )
      await flush()
      const usersLink = [...document.querySelectorAll('a')].find(
        (a) => a.textContent?.trim() === 'Users'
      )!
      await act(async () => {
        usersLink.click()
      })
      await flush()
      expect(pushed).toContain('/admin/users')
    } finally {
      window.history.pushState = original
    }
  })
})

describe('AppShell entity switching (round-7)', () => {
  it('sidebar switch resets list state (page) for the new entity', async () => {
    const many = (key: string) =>
      Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1), name: `${key} row ${i + 1}` }))
    const pagingClient: McpUiClient = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (ent) => ({ items: many(ent.key) })
    }
    render(
      <AppShell
        manifest={manifest([entity('users'), entity('teams')])}
        config={config()}
        client={pagingClient}
      />
    )
    await flush()
    const next = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Next'
    )!
    await act(async () => {
      next.click()
    })
    await flush()
    expect(document.body.textContent).toContain('Page 2')
    const teamsLink = [...document.querySelectorAll('a')].find(
      (a) => a.textContent?.trim() === 'Teams'
    )!
    await act(async () => {
      teamsLink.click()
    })
    await flush()
    expect(document.body.textContent).toContain('Page 1')
    expect(document.body.textContent).not.toContain('Page 2')
  })
})

describe('custom route trailing slash (round-8)', () => {
  it('/settings/ renders the custom page', async () => {
    const Custom = () => <p>custom-page</p>
    render(
      <AppShell
        manifest={manifest([entity('users')])}
        config={config({ routes: [{ path: '/settings', component: Custom }] })}
        client={client}
        initialPath="/settings/"
      />
    )
    await flush()
    expect(document.body.textContent).toContain('custom-page')
  })
})

describe('edit alias gating (round-9)', () => {
  it('declared edit page does not resurrect routes when update is denied', () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: false, update: false, delete: false }
    })
    const resolved = resolveEntityRoutes(
      config({ entities: [{ key: 'users', views: { edit: 'page' } } as never] }),
      e,
      { mode: 'bridge' }
    )
    expect(resolved.routes.edit).toBeUndefined()
  })
})

describe('delete page navigation trap (round-9)', () => {
  it('sidebar navigation clears an open page-mode delete', async () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: false, update: 'page', delete: 'page' }
    })
    render(<AppShell manifest={manifest([e, entity('teams')])} config={config()} client={client} />)
    await flush()
    const del = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Delete'
    )!
    await act(async () => {
      del.click()
    })
    await flush()
    expect(document.body.textContent).toContain('Confirm delete')
    // Page-mode delete replaces the underlying view, not stacked beside it.
    expect(document.body.textContent).not.toContain('Users row')
    const usersLink = [...document.querySelectorAll('a')].find(
      (a) => a.textContent?.trim() === 'Users'
    )!
    await act(async () => {
      usersLink.click()
    })
    await flush()
    expect(document.body.textContent).not.toContain('Confirm delete')
    expect(document.body.textContent).toContain('Users row')
  })
})

describe('controlled-path delete target (round-10)', () => {
  it('external path change clears an open page-mode delete', async () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: false, update: 'page', delete: 'page' }
    })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const r = createRoot(el)
    root = r
    const view = (path: string) => (
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AppShell manifest={manifest([e])} config={config()} client={client} path={path} />
      </QueryClientProvider>
    )
    act(() => {
      r.render(view('/users/1'))
    })
    await flush()
    const del = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Delete'
    )!
    await act(async () => {
      del.click()
    })
    await flush()
    expect(document.body.textContent).toContain('Confirm delete')
    // Parent navigates externally (sidebar/back) while delete is open.
    act(() => {
      r.render(view('/users'))
    })
    await flush()
    expect(document.body.textContent).not.toContain('Confirm delete')
    expect(document.body.textContent).toContain('Users row')
  })
})

describe('pathForView param substitution (round-14)', () => {
  it('returns undefined instead of a literal template when id is omitted, and substitutes any param name', () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: 'page', update: false, delete: false }
    })
    const resolved = resolveEntityRoutes(config(), e, { mode: 'bridge' })
    expect(pathForView(resolved, 'detail')).toBeUndefined()
    expect(pathForView(resolved, 'detail', null)).toBeUndefined()
    expect(pathForView(resolved, 'detail', '')).toBeUndefined()
    expect(pathForView(resolved, 'detail', 0)).toBe('/users/0')
    expect(pathForView(resolved, 'detail', [])).toBeUndefined()
    expect(pathForView(resolved, 'detail', {})).toBeUndefined()
    expect(pathForView(resolved, 'detail', Number.NaN)).toBeUndefined()
    expect(pathForView(resolved, 'detail', '7')).toBe('/users/7')
    expect(pathForView(resolved, 'list')).toBe('/users')

    const custom = resolveEntityRoutes(
      config({
        entities: [{ key: 'users', routes: { detail: '/:recordId' } } as never]
      }),
      e,
      { mode: 'bridge' }
    )
    expect(pathForView(custom, 'detail', 'a b')).toBe('/users/a%20b')
  })
})

describe('pathForView/matchEntityRoute round-trip (round-15)', () => {
  it('custom :recordId template substitutes and matches back with the id', () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: 'page', update: false, delete: false }
    })
    const custom = resolveEntityRoutes(
      config({ entities: [{ key: 'users', routes: { detail: '/:recordId' } } as never] }),
      e,
      { mode: 'bridge' }
    )
    const path = pathForView(custom, 'detail', '7')
    expect(path).toBe('/users/7')
    expect(matchEntityRoute(custom, path!)).toEqual({ view: 'detail', id: '7' })
  })

  it('multi-param edit template with distinct param names yields no fabricated path', () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: 'page', update: 'page', delete: false }
    })
    const custom = resolveEntityRoutes(
      config({ entities: [{ key: 'users', routes: { edit: '/:tenant/:id/edit' } } as never] }),
      e,
      { mode: 'bridge' }
    )
    // One id value cannot honestly fill two distinct params: refuse to navigate.
    expect(pathForView(custom, 'edit', '7')).toBeUndefined()
    // Identical repeated tokens are the same param: substitution is honest.
    const repeated = resolveEntityRoutes(
      config({ entities: [{ key: 'users', routes: { edit: '/:id/:id/edit' } } as never] }),
      e,
      { mode: 'bridge' }
    )
    expect(pathForView(repeated, 'edit', '7')).toBe('/users/7/7/edit')
  })
})

describe('resolveConcretePath base normalization (round-17post)', () => {
  it('trailing-slash deep links keep a clean single-slash base', async () => {
    const { resolveConcretePath } = await import('../src/routing.js')
    const e = entity('users')
    const resolved = resolveEntityRoutes(config(), e, { mode: 'bridge' })
    const byKey = new Map([[e.key, resolved]])
    const r = resolveConcretePath(manifest([e]), [], byKey, '/admin/users/42/')
    expect(r.base).toBe('/admin')
    expect(r.path).toBe('/users/42')
    expect(r.match).toEqual({ view: 'detail', id: '42' })
    const landing = resolveConcretePath(manifest([e]), [], byKey, '/admin/')
    expect(landing.base).toBe('/admin')
    expect(landing.path).toBe('')
  })
})

describe('error boundary recovery (round-29)', () => {
  it('a throwing custom view shows ErrorState, then recovers when fixed at the same path', async () => {
    const Throwing = () => {
      throw new Error('boom-view')
    }
    const Fixed = () => <p>fixed-view</p>
    const el = document.createElement('div')
    document.body.appendChild(el)
    const r = createRoot(el)
    root = r
    const view = (List: ComponentType<any>) => (
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AppShell
          manifest={manifest([entity('users')])}
          config={config()}
          client={client}
          registry={{ views: { list: List as never } }}
        />
      </QueryClientProvider>
    )
    act(() => {
      r.render(view(Throwing))
    })
    await flush()
    expect(document.body.textContent).toContain('boom-view')
    act(() => {
      r.render(view(Fixed))
    })
    await flush()
    expect(document.body.textContent).toContain('fixed-view')
    expect(document.body.textContent).not.toContain('boom-view')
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

describe('fix round: edit deep-link, detail-only nav, theming, slot entity', () => {
  const trackingClient = (
    handler: (e: ManifestEntity, verb: string, args?: Record<string, unknown>) => unknown
  ) => {
    const calls: { key: string; verb: string; args?: Record<string, unknown> }[] = []
    const c: McpUiClient = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (e, verb, args) => {
        calls.push({
          key: e.key,
          verb: String(verb),
          args: args as Record<string, unknown> | undefined
        })
        return handler(e, String(verb), args as Record<string, unknown> | undefined)
      }
    }
    return { c, calls }
  }

  it('edit deep-link fetches record by id and prefills the update form', async () => {
    const usersE = entity('users', {
      views: { list: true, detail: true, create: false, update: 'page', delete: false }
    })
    const { c, calls } = trackingClient((_e, verb) =>
      verb === 'get' ? { id: '7', name: 'Fetched Seven' } : { items: [] }
    )
    render(
      <AppShell
        manifest={manifest([usersE])}
        config={config()}
        client={c}
        initialPath="/users/7/edit"
      />
    )
    await flush(25)
    expect(calls.some((x) => x.verb === 'get' && x.args?.id === '7')).toBe(true)
    const nameInput = document.querySelector('input#users-name') as HTMLInputElement | null
    expect(nameInput?.value).toBe('Fetched Seven')
  })

  it('edit deep-link fetch error shows error state and no editable form', async () => {
    const usersE = entity('users', {
      views: { list: true, detail: true, create: false, update: 'page', delete: false }
    })
    const { c } = trackingClient((_e, verb) => {
      if (verb === 'get') throw new Error('record exploded')
      return { items: [] }
    })
    render(
      <AppShell
        manifest={manifest([usersE])}
        config={config()}
        client={c}
        initialPath="/users/7/edit"
      />
    )
    await flush(25)
    expect(document.querySelector('form')).toBeNull()
    expect(document.body.textContent).toContain('record exploded')
  })

  it('edit deep-link get resolving null shows error state and no form (never blank update form)', async () => {
    const usersE = entity('users', {
      views: { list: true, detail: true, create: false, update: 'page', delete: false }
    })
    const { c } = trackingClient((_e, verb) => (verb === 'get' ? null : { items: [] }))
    render(
      <AppShell
        manifest={manifest([usersE])}
        config={config()}
        client={c}
        initialPath="/users/7/edit"
      />
    )
    await flush(25)
    expect(document.querySelector('form')).toBeNull()
    expect(document.querySelector('input#users-name')).toBeNull()
    expect(document.body.textContent).toContain('not found')
  })

  it('detail-only entity: no nav link, fallback is empty state (never phantom list)', async () => {
    const detailOnly = entity('detailonly', {
      views: { list: false, detail: true, create: false, update: false, delete: false }
    })
    const { c, calls } = trackingClient((_e, verb) =>
      verb === 'list' ? { items: [{ id: '1', name: 'phantom row' }] } : { id: '1' }
    )
    render(<AppShell manifest={manifest([detailOnly])} config={config()} client={c} />)
    await flush(25)
    expect(document.querySelector('a[href*="detailonly"]')).toBeNull()
    expect(document.body.textContent).not.toContain('phantom row')
    expect(calls.some((x) => x.verb === 'list')).toBe(false)
    expect(document.body.textContent).toContain('Select a Detailonly record')
  })

  it('AppShell applies config theme vars on the scoped root', async () => {
    render(
      <AppShell
        manifest={manifest([entity('users')])}
        config={config({ theme: { primary: '#123456' } })}
        client={client}
      />
    )
    await flush()
    const themed = document.querySelector('[data-mcp-ui-theme]') as HTMLElement | null
    expect(themed).toBeTruthy()
    expect(themed?.style.getPropertyValue('--primary')).toBe('#123456')
  })

  it('pageActions slot receives the current entity', async () => {
    let slotEntityKey: string | undefined
    const Probe = (props: { entity?: ManifestEntity }) => {
      slotEntityKey = props.entity?.key
      return <span>actions</span>
    }
    render(
      <AppShell
        manifest={manifest([entity('users')])}
        config={config()}
        client={client}
        registry={{ slots: { pageActions: Probe } }}
      />
    )
    await flush()
    expect(slotEntityKey).toBe('users')
  })

  it("views.delete:'page' renders the delete confirmation page, not the edit form", async () => {
    const e = entity('users', {
      views: { list: true, detail: true, create: false, update: 'page', delete: 'page' }
    })
    render(<AppShell manifest={manifest([e])} config={config()} client={client} />)
    await flush()
    const del = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Delete'
    )!
    expect(del).toBeTruthy()
    await act(async () => {
      del.click()
    })
    await flush()
    expect(document.body.textContent).toContain('Delete this users record?')
    expect(document.body.textContent).toContain('Confirm delete')
    expect(document.querySelector('form')).toBeNull()
  })

  it('standalone deep link with base prefix resolves to the entity route', async () => {
    render(
      <AppShell
        manifest={manifest([entity('users')])}
        config={config()}
        client={{ ...client, mode: 'http' }}
        initialPath="/admin/users/1"
      />
    )
    await flush()
    // Detail view for the deep-linked record, not the landing list.
    expect(document.body.textContent).not.toContain('Users row')
    expect(document.body.textContent).toContain('Name')
  })
})
