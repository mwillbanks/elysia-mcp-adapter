import './setup-dom.js'
import { afterEach, describe, expect, it } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { McpAppConfig } from '../src/config.js'
import type { ManifestEntity } from '../src/manifest/types.js'
import { McpUiProvider } from '../src/data/hooks.js'
import { EntityEmpty, EntityFormView, EntityListView } from '../src/crud/index.js'
import {
  RegistryProvider,
  ThemedRoot,
  useMcpUiRegistry,
  type FieldWidgetProps
} from '../src/registry.js'
import { resolveEntityRoutes, resolveEntityViews } from '../src/routing.js'
import type { McpUiClient } from '../src/runtime/client.js'

const users = (over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key: 'users',
    title: 'Users',
    idField: 'id',
    tools: { list: 'users.list', get: 'users.get', create: 'users.create' },
    routeOps: {},
    transports: {},
    relations: [],
    views: { list: true, detail: true, create: 'page', update: false, delete: 'dialog' },
    fields: [
      { name: 'id', type: 'string', label: 'Id', required: false, readOnly: true },
      { name: 'name', type: 'string', label: 'Name', required: true },
      { name: 'email', type: 'string', label: 'Email', required: true, widget: 'email' }
    ],
    ...over
  }) as ManifestEntity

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

async function flush(times = 10) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
  }
}

const fakeClient = (host: McpUiClient['host'] = {}): McpUiClient => ({
  mode: 'bridge',
  host,
  call: async () => null,
  callEntity: async () => ({ items: [] })
})

describe('resolveEntityRoutes', () => {
  it('defaults: entity segment + per-view templates, path history standalone', () => {
    const r = resolveEntityRoutes(config(), users())
    expect(r.basePath).toBe('/users')
    expect(r.history).toBe('path')
    expect(r.routes.list?.path).toBe('/users')
    expect(r.routes.detail?.path).toBe('/users/:id')
    expect(r.routes.create?.path).toBe('/users/new')
    expect(r.routes.edit).toBeUndefined()
  })

  it('custom app basePath prefixes entity segment', () => {
    const r = resolveEntityRoutes(config({ routing: { basePath: '/admin' } }), users())
    expect(r.routes.list?.path).toBe('/admin/users')
    expect(r.routes.detail?.path).toBe('/admin/users/:id')
  })

  it('per-entity routes override app templates and base segment', () => {
    const entity = users({
      // declared routes live on the declared fragment
      ...({ routes: { basePath: '/people', detail: '/:slug' } } as object)
    } as Partial<ManifestEntity>)
    const cfg = config({
      routing: { basePath: '/admin', detail: '/:uuid' },
      entities: [{ key: 'users', routes: { basePath: '/people', detail: '/:slug' } }]
    })
    const r = resolveEntityRoutes(cfg, entity)
    expect(r.routes.list?.path).toBe('/admin/people')
    expect(r.routes.detail?.path).toBe('/admin/people/:slug')
  })

  it("create:'dialog' (and sheet) yield no create route; page yields one", () => {
    const dialog = resolveEntityRoutes(
      config(),
      users({ views: { list: true, detail: true, create: 'dialog', update: false, delete: false } })
    )
    expect(dialog.routes.create).toBeUndefined()
    const sheet = resolveEntityRoutes(
      config(),
      users({ views: { list: true, detail: true, create: 'sheet', update: false, delete: false } })
    )
    expect(sheet.routes.create).toBeUndefined()
  })

  it('bridge client mode selects memory history', () => {
    expect(resolveEntityRoutes(config(), users(), { mode: 'bridge' }).history).toBe('memory')
    expect(resolveEntityRoutes(config(), users(), { mode: 'http' }).history).toBe('path')
  })

  it('views resolve by intersecting declared allowlist with manifest views', () => {
    const entity = users()
    expect(resolveEntityViews(entity, { delete: false }).delete).toBe(false)
    // manifest false wins over declared true
    expect(resolveEntityViews(entity, { update: true }).update).toBe(false)
    expect(resolveEntityViews(entity, { create: 'dialog' }).create).toBe('dialog')
  })
})

describe('registry overrides', () => {
  it('app-level EmptyState override replaces default everywhere (incl. CRUD state)', async () => {
    const CustomEmpty = () => <p>app-empty-marker</p>
    function Probe() {
      const { registry } = useMcpUiRegistry()
      const Empty = registry.EmptyState
      return (
        <>
          <Empty />
          <EntityEmpty />
        </>
      )
    }
    render(
      <RegistryProvider registry={{ EmptyState: CustomEmpty }} client={fakeClient()}>
        <Probe />
      </RegistryProvider>
    )
    await flush()
    expect(document.body.textContent).toContain('app-empty-marker')
    expect(document.body.textContent).not.toContain('No records yet')
  })

  it('per-field override replaces one field widget only; per-kind app override applies to its kind', async () => {
    const CustomName = (_props: FieldWidgetProps) => (
      <input aria-label="custom-name-widget" placeholder="custom-name" />
    )
    const entity = users()
    render(
      <McpUiProvider client={fakeClient()}>
        <RegistryProvider
          registry={{ fields: { users: { name: CustomName } } }}
          manifest={{ version: 1, app: { name: 'admin' }, entities: [entity], warnings: [] }}
          client={fakeClient()}
        >
          <EntityFormView entity={entity} entities={[entity]} mode="create" />
        </RegistryProvider>
      </McpUiProvider>
    )
    await flush()
    expect(document.querySelector('[aria-label="custom-name-widget"]')).toBeTruthy()
    // email field keeps the default widget (no custom marker, default email input present)
    const email = document.querySelector('input[type="email"]')
    expect(email).toBeTruthy()
  })

  it('app level beats entity level per part (precedence app > entity); entity applies where app is silent', async () => {
    const AppEmpty = () => <p>app-level</p>
    const EntityEmptyCustom = () => <p>entity-level</p>
    function Probe() {
      const { forEntity } = useMcpUiRegistry()
      const UsersEmpty = forEntity(users()).EmptyState
      return <UsersEmpty />
    }
    render(
      <RegistryProvider
        registry={{
          EmptyState: AppEmpty,
          entities: { users: { EmptyState: EntityEmptyCustom } }
        }}
        client={fakeClient()}
      >
        <Probe />
      </RegistryProvider>
    )
    await flush()
    // app > entity precedence: app EmptyState wins for users too
    expect(document.body.textContent).toContain('app-level')
    expect(document.body.textContent).not.toContain('entity-level')
  })
})

describe('entity registry layers merge per-key (round-11)', () => {
  it('declared views.list survives alongside registry entities views.detail', async () => {
    const DeclaredList = () => <p>declared-list</p>
    const RegistryDetail = () => <p>registry-detail</p>
    function Probe() {
      const { forEntity } = useMcpUiRegistry()
      const resolved = forEntity(users())
      const List = resolved.views.list
      const Detail = resolved.views.detail
      return (
        <>
          <List entity={users()} />
          <Detail entity={users()} />
        </>
      )
    }
    render(
      <RegistryProvider
        config={
          {
            name: 'admin',
            entities: [{ key: 'users', components: { views: { list: DeclaredList } } }],
            routes: [],
            widgets: [],
            include: [],
            exclude: []
          } as never
        }
        registry={{ entities: { users: { views: { detail: RegistryDetail } } } }}
        client={fakeClient()}
      >
        <Probe />
      </RegistryProvider>
    )
    await flush()
    expect(document.body.textContent).toContain('declared-list')
    expect(document.body.textContent).toContain('registry-detail')
  })
})

describe('registry entities layers merge per-key (round-12)', () => {
  it('config entities views.list survives alongside registry-prop entities views.detail', async () => {
    const DeclaredList = () => <p>declared-list</p>
    const RegistryDetail = () => <p>registry-detail</p>
    function Probe() {
      const { forEntity } = useMcpUiRegistry()
      const resolved = forEntity(users())
      const List = resolved.views.list
      const Detail = resolved.views.detail
      return (
        <>
          <List entity={users()} />
          <Detail entity={users()} />
        </>
      )
    }
    render(
      <RegistryProvider
        config={
          {
            name: 'admin',
            entities: [{ key: 'users' }],
            routes: [],
            widgets: [],
            include: [],
            exclude: [],
            registry: { entities: { users: { views: { list: DeclaredList } } } }
          } as never
        }
        registry={{ entities: { users: { views: { detail: RegistryDetail } } } }}
        client={fakeClient()}
      >
        <Probe />
      </RegistryProvider>
    )
    await flush()
    expect(document.body.textContent).toContain('declared-list')
    expect(document.body.textContent).toContain('registry-detail')
  })
})

describe('custom field widget typed boundary (round-26)', () => {
  it('custom select widget receives the typed value and its typed onChange round-trips', async () => {
    const calls: unknown[] = []
    const seen: unknown[] = []
    const CustomSelect = ({ value, onChange }: FieldWidgetProps) => {
      seen.push(value)
      return (
        <button
          type="button"
          onClick={() => {
            onChange?.('number:1')
            calls.push('clicked')
          }}
        >
          pick-tagged
        </button>
      )
    }
    const entity = users({
      fields: [
        ...users().fields,
        {
          name: 'state',
          type: 'string',
          label: 'State',
          required: false,
          enum: [1, 'number:1'],
          widget: 'select'
        }
      ]
    })
    const client: McpUiClient = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e, verb, args) => {
        if (verb === 'update') calls.push(args)
        return { id: '1' }
      }
    }
    render(
      <RegistryProvider registry={{ FieldWidget: { select: CustomSelect } }} client={client}>
        <McpUiProvider client={client}>
          <EntityFormView
            entity={entity}
            entities={[entity]}
            mode="update"
            record={{ id: '1', name: 'Ada', email: 'a@x.dev', state: 'number:1' }}
            client={client}
          />
        </McpUiProvider>
      </RegistryProvider>
    )
    await flush()
    // Typed boundary: the custom widget sees the record's typed value, not DOM encoding.
    expect(seen).toContain('number:1')
    const btn = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'pick-tagged'
    )!
    await act(async () => {
      btn.click()
    })
    await flush()
    const form = document.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new form.ownerDocument!.defaultView!.Event('submit', { bubbles: true, cancelable: true })
      )
    })
    await flush()
    // Typed onChange round-trips: submitted payload keeps the string, not number 1.
    expect(JSON.stringify(calls)).toContain('"number:1"')
    expect(JSON.stringify(calls)).not.toContain('"state":1')
  })
})

describe('theme application', () => {
  it('emits CSS vars on the scoped root and host dark flips data attribute + dark tokens', async () => {
    render(
      <ThemedRoot
        theme={{ primary: '#2563eb', dark: { primary: '#60a5fa' } }}
        client={fakeClient({ theme: 'dark' })}
      >
        <p>hi</p>
      </ThemedRoot>
    )
    await flush()
    const el = document.querySelector('[data-mcp-ui-theme]')
    expect(el).toBeTruthy()
    expect(el?.getAttribute('data-mcp-ui-theme')).toBe('dark')
    expect((el as HTMLElement).style.getPropertyValue('--primary')).toBe('#60a5fa')
  })

  it('light host keeps light tokens and data attribute', async () => {
    render(
      <ThemedRoot
        theme={{ primary: '#2563eb', dark: { primary: '#60a5fa' } }}
        client={fakeClient({ theme: 'light' })}
      >
        <p>hi</p>
      </ThemedRoot>
    )
    await flush()
    const el = document.querySelector('[data-mcp-ui-theme]')
    expect(el?.getAttribute('data-mcp-ui-theme')).toBe('light')
    expect((el as HTMLElement).style.getPropertyValue('--primary')).toBe('#2563eb')
  })
})

describe('fix round: entity states threaded, kind precedence consistent', () => {
  it('entity-level EmptyState override renders inside EntityListView', async () => {
    const EntityEmptyCustom = () => <p>entity-empty-marker</p>
    const entity = users()
    const emptyClient: McpUiClient = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async () => ({ items: [] })
    }
    render(
      <RegistryProvider
        registry={{ entities: { users: { EmptyState: EntityEmptyCustom } } }}
        manifest={{ version: 1, app: { name: 'admin' }, entities: [entity], warnings: [] }}
        client={emptyClient}
      >
        <McpUiProvider client={emptyClient}>
          <EntityListView entity={entity} entities={[entity]} />
        </McpUiProvider>
      </RegistryProvider>
    )
    await flush(25)
    expect(document.body.textContent).toContain('entity-empty-marker')
  })

  it('app kind beats entity kind in both registry and fieldWidgetFor; per-field beats kinds', async () => {
    const AppEmail = (_p: FieldWidgetProps) => <span>app-email</span>
    const EntityEmail = (_p: FieldWidgetProps) => <span>entity-email</span>
    const PerFieldName = (_p: FieldWidgetProps) => <span>per-field-name</span>
    const AppText = (_p: FieldWidgetProps) => <span>app-text</span>
    const entity = users()
    const emailField = entity.fields.find((f) => f.name === 'email')!
    const nameField = entity.fields.find((f) => f.name === 'name')!
    let seen: {
      registryEmail?: unknown
      resolvedEmail?: unknown
      resolvedName?: unknown
    } = {}
    function Probe() {
      const ctx = useMcpUiRegistry()
      seen = {
        registryEmail: ctx.registry.FieldWidget['email'],
        resolvedEmail: ctx.fieldWidgetFor(entity, emailField).component,
        resolvedName: ctx.fieldWidgetFor(entity, nameField).component
      }
      return null
    }
    render(
      <RegistryProvider
        registry={{
          FieldWidget: { email: AppEmail, text: AppText },
          entities: { users: { FieldWidget: { email: EntityEmail } } },
          fields: { users: { name: PerFieldName } }
        }}
        manifest={{ version: 1, app: { name: 'admin' }, entities: [entity], warnings: [] }}
        client={fakeClient()}
      >
        <Probe />
      </RegistryProvider>
    )
    await flush()
    expect(seen.registryEmail).toBe(AppEmail)
    expect(seen.resolvedEmail).toBe(AppEmail)
    expect(seen.resolvedName).toBe(PerFieldName)
  })

  it('custom select widget can clear an optional enum field (round-32)', async () => {
    const calls: { verb: string; args?: unknown }[] = []
    const client: McpUiClient = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_entity, verb, args) => {
        calls.push({ verb: String(verb), args })
        return { ok: true }
      }
    }
    const ClearableRole = ({ value, onChange }: FieldWidgetProps) => (
      <div>
        <span>role:{String(value ?? '')}</span>
        <button type="button" onClick={() => onChange?.('')}>
          Clear role
        </button>
      </div>
    )
    const entity = users({
      tools: {
        list: 'users.list',
        get: 'users.get',
        create: 'users.create',
        update: 'users.update'
      },
      fields: [
        ...users().fields,
        {
          name: 'role',
          type: 'string',
          label: 'Role',
          required: false,
          enum: ['admin', 'member'],
          widget: 'select'
        }
      ]
    })
    render(
      <RegistryProvider
        registry={{ fields: { users: { role: ClearableRole } } }}
        manifest={{ version: 1, app: { name: 'admin' }, entities: [entity], warnings: [] }}
        client={client}
      >
        <McpUiProvider client={client}>
          <EntityFormView
            entity={entity}
            entities={[entity]}
            mode="update"
            record={{ id: '1', name: 'Ada', email: 'ada@example.com', role: 'admin' }}
          />
        </McpUiProvider>
      </RegistryProvider>
    )
    await flush()
    expect(document.body.textContent).toContain('role:admin')
    const clear = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Clear role'
    )!
    act(() => {
      clear.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
    await flush()
    const submit = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Update Users'
    )!
    act(() => {
      submit.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(document.body.textContent).not.toContain('must be one of')
    const update = calls.find((c) => c.verb === 'update')
    expect(update).toBeTruthy()
    expect((update!.args as Record<string, unknown>).role).toBeUndefined()
  })
})
