import './setup-dom.js'
import { afterEach, describe, expect, it } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useForm } from '@tanstack/react-form'
import { act, createElement, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ExtractedList, ManifestEntity } from '../src/manifest/index.js'
import type { McpUiClient } from '../src/runtime/client.js'
import { McpUiToolError } from '../src/runtime/client.js'
import { McpUiProvider } from '../src/data/hooks.js'
import {
  applyServerIssues,
  coerceValues,
  decodeOptionValue,
  encodeOptionChange,
  encodeOptionValue,
  entityFormSchema,
  extractServerIssues,
  initialValues,
  validateFieldValue,
  type FormLike
} from '../src/data/form.js'
import { entityColumns, fetchAllRows, listSupport, serverListArgs } from '../src/data/table.js'
import { defaultFieldWidgets } from '../src/crud/field-widgets.js'
import {
  EntityDeleteDialog,
  EntityDetailView,
  EntityFormView,
  EntityListView,
  EntityLoading,
  type CrudNavigateAction
} from '../src/crud/index.js'
import { Dialog } from '../src/components/ui/dialog.js'
import { RegistryProvider } from '../src/registry.js'
import type { McpAppConfig } from '../src/config.js'

type Row = Record<string, unknown>

const users = (over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key: 'users',
    title: 'Users',
    idField: 'id',
    collectionKey: 'users',
    tools: {
      list: 'users.list',
      get: 'users.get',
      create: 'users.create',
      update: 'users.update',
      delete: 'users.delete'
    },
    routeOps: {},
    transports: {},
    relations: [
      { field: 'teamId', entity: 'teams', targetField: 'id', labelField: 'name', source: 'field' }
    ],
    views: { list: true, detail: true, create: 'dialog', update: 'dialog', delete: 'dialog' },
    fields: [
      { name: 'id', type: 'string', label: 'Id', required: false, readOnly: true },
      { name: 'name', type: 'string', label: 'Name', required: true },
      {
        name: 'email',
        type: 'string',
        label: 'Email',
        required: true,
        format: 'email',
        widget: 'email'
      },
      {
        name: 'role',
        type: 'string',
        label: 'Role',
        required: true,
        enum: ['admin', 'member'],
        widget: 'select'
      },
      { name: 'active', type: 'boolean', label: 'Active', required: false, widget: 'switch' },
      { name: 'age', type: 'integer', label: 'Age', required: false },
      { name: 'teamId', type: 'string', label: 'Team', required: false },
      {
        name: 'password',
        type: 'string',
        label: 'Password',
        required: false,
        format: 'password',
        widget: 'password'
      }
    ],
    ...over
  }) as ManifestEntity

const teams = (over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key: 'teams',
    title: 'Teams',
    idField: 'id',
    tools: { list: 'teams.list', get: 'teams.get' },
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

const stateField = (over: Partial<ManifestEntity['fields'][number]> = {}) =>
  ({
    name: 'state',
    type: 'string',
    label: 'State',
    required: false,
    ...over
  }) as ManifestEntity['fields'][number]

interface FakeCall {
  entityKey: string
  verb: string
  args?: Row
}

function fakeClient(handler: (call: FakeCall) => unknown) {
  const calls: FakeCall[] = []
  const client: McpUiClient = {
    mode: 'bridge',
    host: {},
    call: async () => null,
    callEntity: async (entity, verb, args) => {
      const entry: FakeCall = {
        entityKey: entity.key,
        verb: String(verb),
        args: args as Row | undefined
      }
      calls.push(entry)
      return handler(entry)
    }
  }
  return { client, calls }
}

let root: Root | undefined
afterEach(() => {
  if (root) act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})

function render(node: ReactNode, client: McpUiClient) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  const r = root
  act(() => {
    r.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <McpUiProvider client={client}>{node}</McpUiProvider>
      </QueryClientProvider>
    )
  })
}

async function flush(times = 20) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
  }
}

const text = () => document.body.textContent ?? ''
const byLabel = (label: string) =>
  [...document.querySelectorAll('input,select,textarea')].find((el) => {
    const id = el.id
    return (
      (id && document.querySelector(`label[for="${id}"]`)?.textContent?.includes(label)) ||
      el.getAttribute('aria-label') === label
    )
  }) as HTMLInputElement | HTMLSelectElement | undefined

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const view = el.ownerDocument!.defaultView as unknown as {
    HTMLInputElement: { prototype: object }
    HTMLSelectElement: { prototype: object }
    Event: typeof Event
  }
  const proto =
    el.tagName === 'SELECT' ? view.HTMLSelectElement.prototype : view.HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  act(() => {
    if (setter) setter.call(el, value)
    else el.value = value
    el.dispatchEvent(new view.Event('input', { bubbles: true }))
    el.dispatchEvent(new view.Event('change', { bubbles: true }))
  })
}

function click(el: Element) {
  act(() => {
    el.dispatchEvent(new el.ownerDocument!.defaultView!.MouseEvent('click', { bubbles: true }))
  })
}

const buttonByText = (t: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t)

const ROWS: Row[] = [
  { id: '1', name: 'Ada', email: 'ada@example.com', role: 'admin', active: true, teamId: 't1' },
  { id: '2', name: 'Bo', email: 'bo@example.com', role: 'member', active: false, teamId: 't2' }
]

describe('data/table mapping', () => {
  it('builds columns from entity fields', () => {
    const cols = entityColumns(users()) as { accessorKey?: string; header?: unknown }[]
    expect(cols.map((c) => c.accessorKey)).toContain('name')
    expect(cols.map((c) => c.accessorKey)).toContain('email')
  })

  it('detects server pagination args from the list query schema', () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: {
              page: { type: 'integer' },
              pageSize: { type: 'integer' },
              role: { type: 'string' }
            }
          }
        }
      } as ManifestEntity['routeOps']
    })
    expect(
      serverListArgs(entity, {
        pageIndex: 1,
        pageSize: 2,
        sorting: [],
        columnFilters: [{ id: 'role', value: 'admin' }]
      })
    ).toEqual({
      page: 2,
      pageSize: 2,
      role: 'admin'
    })
  })
})

describe('data/form mapping', () => {
  it('entityFormSchema validates required/enum/format from manifest fields', () => {
    const schema = entityFormSchema(users(), 'create') as {
      '~standard': {
        validate: (v: unknown) => { value?: unknown; issues?: { message: string; path: unknown }[] }
      }
    }
    const ok = schema['~standard'].validate({ name: 'Ada', email: 'a@b.co', role: 'admin' })
    expect(ok.issues).toBeUndefined()
    const bad = schema['~standard'].validate({ email: 'nope', role: 'root' })
    const paths = (bad.issues ?? []).map((i) => (i.path as unknown[])[0])
    expect(paths).toContain('name')
    expect(paths).toContain('email')
    expect(paths).toContain('role')
  })

  it('extractServerIssues parses tool-error JSON and applies issues to fields', async () => {
    const err = new McpUiToolError(
      JSON.stringify({
        issues: [
          { path: 'email', message: 'taken' },
          { path: 'unknown.deep', message: 'wat' }
        ]
      })
    )
    const issues = extractServerIssues(err)
    expect(issues).toEqual([
      { path: 'email', message: 'taken' },
      { path: 'unknown.deep', message: 'wat' }
    ])

    let form!: FormLike & {
      getFieldMeta(field: string): { errors?: readonly unknown[] } | undefined
    }
    function Probe() {
      form = useForm({ defaultValues: { email: '' } }) as typeof form
      return null
    }
    const { client } = fakeClient(() => null)
    render(<Probe />, client)
    const unmapped = applyServerIssues(form, issues, ['email', 'name'])
    expect(unmapped).toEqual([{ path: 'unknown.deep', message: 'wat' }])
    expect((form.getFieldMeta('email' as never)?.errors ?? []).join(' ')).toContain('taken')
  })
})

describe('EntityListView', () => {
  it('renders rows and server pagination controls', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { page: { type: 'integer' }, pageSize: { type: 'integer' } }
          }
        }
      } as ManifestEntity['routeOps']
    })
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      const page = (args?.page as number | undefined) ?? 1
      const items =
        page === 1 ? ROWS : [{ id: '3', name: 'Cy', email: 'cy@example.com', role: 'member' }]
      return { items, page, total: 3 } satisfies ExtractedList
    })
    render(<EntityListView entity={entity} entities={[entity, teams()]} />, client)
    await flush()
    expect(text()).toContain('Ada')
    expect(text()).toContain('Bo')
    expect(text()).toContain('Page 1 of 2')
    click(buttonByText('Next')!)
    await flush()
    expect(calls.some((c) => c.verb === 'list' && c.args?.page === 2)).toBe(true)
    expect(text()).toContain('Cy')
  })

  it('read-only entity shows no create/edit/delete affordances', async () => {
    const entity = users({
      views: { list: true, detail: true, create: false, update: false, delete: false }
    })
    const { client } = fakeClient(() => ({ items: ROWS }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).toContain('Ada')
    expect(buttonByText('Create')).toBeUndefined()
    expect(buttonByText('Edit')).toBeUndefined()
    expect(buttonByText('Delete')).toBeUndefined()
    expect(text()).not.toContain('Create User')
  })

  it('delete requires confirm dialog then calls delete verb', async () => {
    const entity = users()
    const { client, calls } = fakeClient(({ verb }) =>
      verb === 'list' ? { items: ROWS } : { ok: true }
    )
    render(<EntityListView entity={entity} entities={[entity, teams()]} />, client)
    await flush()
    click(buttonByText('Delete')!)
    await flush()
    expect(text()).toContain('Delete')
    expect(calls.some((c) => c.verb === 'delete')).toBe(false)
    click(buttonByText('Confirm delete')!)
    await flush()
    expect(calls).toContainEqual({ entityKey: 'users', verb: 'delete', args: { id: '1' } })
  })

  it('deleting the sole row of the last page steps back instead of stranding on an empty page', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { page: { type: 'integer' }, pageSize: { type: 'integer' } }
          }
        }
      } as ManifestEntity['routeOps']
    })
    let deleted = false
    const { client } = fakeClient(({ verb, args }) => {
      if (verb === 'delete') {
        deleted = true
        return { ok: true }
      }
      if (verb !== 'list') return {}
      const live = deleted
        ? ROWS
        : [...ROWS, { id: '3', name: 'Cy', email: 'cy@example.com', role: 'member' }]
      const page = (args?.page as number | undefined) ?? 1
      const lim = 2 // server-capped page size (view requests 10)
      return { items: live.slice((page - 1) * lim, page * lim), total: live.length }
    })
    render(<EntityListView entity={entity} entities={[entity, teams()]} />, client)
    await flush()
    expect(text()).toContain('Page 1 of 2')
    click(buttonByText('Next')!)
    await flush()
    expect(text()).toContain('Cy')
    click(buttonByText('Delete')!)
    await flush()
    click(buttonByText('Confirm delete')!)
    await flush()
    // Page 2 settled empty after the delete: clamp back to page 1.
    expect(text()).toContain('Page 1 of 1')
    expect(text()).toContain('Ada')
  })
})

describe('client-side declared can (per-record gating)', () => {
  const ownedRows: Row[] = [
    { id: '1', name: 'Mine', email: 'mine@example.com', role: 'member', ownerId: 'me' },
    { id: '2', name: 'Theirs', email: 'theirs@example.com', role: 'member', ownerId: 'other' }
  ]
  const appConfig = (can: McpAppConfig['entities'][number]['can']): McpAppConfig =>
    ({
      name: 'admin',
      entities: [{ key: 'users', can }],
      routes: [],
      widgets: [],
      include: [],
      exclude: []
    }) as McpAppConfig

  function renderWithConfig(node: ReactNode, client: McpUiClient, config: McpAppConfig) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    root = createRoot(el)
    const r = root
    act(() => {
      r.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <RegistryProvider config={config} client={client}>
            <McpUiProvider client={client}>{node}</McpUiProvider>
          </RegistryProvider>
        </QueryClientProvider>
      )
    })
  }

  const editButtons = () =>
    [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Edit')

  it('owner-gated update: Edit shown for own row only in list', async () => {
    const entity = users()
    const can = ({ action, user, record }: { action: string; user?: unknown; record?: unknown }) =>
      action !== 'update' ||
      (record as Row | undefined)?.ownerId === (user as { id?: string } | undefined)?.id
    const { client } = fakeClient(({ verb }) => (verb === 'list' ? { items: ownedRows } : {}))
    client.host = { user: { id: 'me' }, scopes: [] }
    renderWithConfig(
      <EntityListView entity={entity} entities={[entity]} />,
      client,
      appConfig(can as never)
    )
    await flush()
    expect(editButtons().length).toBe(1)
  })

  it('scopes-gated create: Create hidden when scope absent, shown when host carries it', async () => {
    const entity = users()
    const can = ({ action, scopes }: { action: string; scopes: readonly string[] }) =>
      action !== 'create' || scopes.includes('users:create')
    const { client } = fakeClient(() => ({ items: ownedRows }))
    client.host = { scopes: [] }
    renderWithConfig(
      <EntityListView entity={entity} entities={[entity]} />,
      client,
      appConfig(can as never)
    )
    await flush()
    expect(buttonByText('Create')).toBeUndefined()
  })

  it('missing host session (no scopes/user) defers to the server manifest instead of re-denying', async () => {
    const entity = users()
    const can = ({ action, scopes }: { action: string; scopes: readonly string[] }) =>
      action !== 'create' || scopes.includes('users:create')
    const { client } = fakeClient(() => ({ items: ownedRows }))
    // host stays {} — bridge mounts without mount-supplied session info.
    renderWithConfig(
      <EntityListView entity={entity} entities={[entity]} />,
      client,
      appConfig(can as never)
    )
    await flush()
    expect(buttonByText('Create')).toBeTruthy()
  })

  it('detail buttons gated per record: other-owned record hides Edit/Delete', async () => {
    const entity = users()
    const can = ({ action, user, record }: { action: string; user?: unknown; record?: unknown }) =>
      !['update', 'delete'].includes(action) ||
      (record as Row | undefined)?.ownerId === (user as { id?: string } | undefined)?.id
    const { client } = fakeClient(() => ({ items: [] }))
    client.host = { user: { id: 'me' }, scopes: [] }
    renderWithConfig(
      <EntityDetailView entity={entity} entities={[entity]} record={ownedRows[1]} />,
      client,
      appConfig(can as never)
    )
    await flush()
    expect(buttonByText('Edit')).toBeUndefined()
    expect(buttonByText('Delete')).toBeUndefined()
  })

  it('async can on client is treated as deny (sync required, documented)', async () => {
    const entity = users()
    const { client } = fakeClient(() => ({ items: ownedRows }))
    client.host = { scopes: [] }
    renderWithConfig(
      <EntityListView entity={entity} entities={[entity]} />,
      client,
      appConfig((async () => true) as never)
    )
    await flush()
    expect(buttonByText('Create')).toBeUndefined()
    expect(editButtons().length).toBe(0)
  })

  it('no declared can: behavior unchanged (Create/Edit/Delete visible)', async () => {
    const entity = users()
    const { client } = fakeClient(() => ({ items: ownedRows }))
    renderWithConfig(
      <EntityListView entity={entity} entities={[entity]} />,
      client,
      appConfig(undefined)
    )
    await flush()
    expect(buttonByText('Create')).toBeTruthy()
    expect(editButtons().length).toBe(2)
    expect(
      [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Delete')
        .length
    ).toBe(2)
  })
})

describe('EntityDetailView', () => {
  it('renders fields including the relation label', async () => {
    const entity = users()
    const { client } = fakeClient(({ entityKey, verb }) => {
      if (entityKey === 'teams' && verb === 'list')
        return { items: [{ id: 't1', name: 'Platform' }] }
      if (verb === 'get') return ROWS[0]
      return { items: [] }
    })
    render(
      <EntityDetailView entity={entity} entities={[entity, teams()]} record={ROWS[0]} />,
      client
    )
    await flush()
    expect(text()).toContain('Ada')
    expect(text()).toContain('ada@example.com')
    expect(text()).toContain('Platform')
  })

  it('absent FK never matches an id-less related row (round-36)', async () => {
    const base = users()
    const entity = users({
      relations: [
        ...base.relations,
        {
          field: 'backupTeamId',
          entity: 'teams',
          targetField: 'id',
          labelField: 'name',
          source: 'field'
        }
      ],
      fields: [
        ...base.fields,
        { name: 'backupTeamId', type: 'string', label: 'Backup team', required: false }
      ]
    })
    const { client } = fakeClient(({ entityKey, verb }) => {
      if (entityKey === 'teams' && verb === 'list')
        return { items: [{ id: 't1', name: 'Platform' }, { name: 'Ghost' }] }
      return { items: [] }
    })
    render(
      <EntityDetailView entity={entity} entities={[entity, teams()]} record={ROWS[0]} />,
      client
    )
    await flush()
    expect(text()).toContain('Platform')
    expect(text()).not.toContain('Ghost')
  })
})

describe('EntityFormView', () => {
  it('create submits a typed payload with enum/boolean/number coercion', async () => {
    const entity = users()
    const { client, calls } = fakeClient(({ verb }) =>
      verb === 'create' ? { id: '9' } : { items: [] }
    )
    let submitted = false
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="create"
        onSuccess={() => {
          submitted = true
        }}
      />,
      client
    )
    await flush()
    setValue(byLabel('Name')!, 'Ada')
    setValue(byLabel('Email')!, 'ada@example.com')
    setValue(byLabel('Role')!, 'admin')
    setValue(byLabel('Age')!, '36')
    const sw = document.querySelector('[role="switch"]')
    expect(sw).toBeTruthy()
    click(sw!)
    await flush()
    const form = document.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new form.ownerDocument!.defaultView!.Event('submit', { bubbles: true, cancelable: true })
      )
    })
    await flush()
    const create = calls.find((c) => c.verb === 'create')
    expect(create?.args).toMatchObject({
      name: 'Ada',
      email: 'ada@example.com',
      role: 'admin',
      active: true,
      age: 36
    })
    expect(submitted).toBe(true)
  })

  it('relation field renders a select populated from the related list', async () => {
    const entity = users()
    const { client } = fakeClient(({ entityKey, verb }) =>
      entityKey === 'teams' && verb === 'list'
        ? { items: [{ id: 't1', name: 'Platform' }] }
        : { items: [] }
    )
    render(<EntityFormView entity={entity} entities={[entity, teams()]} mode="create" />, client)
    await flush()
    const select = byLabel('Team')!
    expect(select?.tagName).toBe('SELECT')
    expect(select?.textContent).toContain('Platform')
  })

  it('server issue lands on the email field', async () => {
    const entity = users()
    const { client } = fakeClient(({ verb }) => {
      if (verb === 'create')
        throw new McpUiToolError(
          JSON.stringify({ issues: [{ path: 'email', message: 'Email taken' }] })
        )
      return { items: [] }
    })
    render(<EntityFormView entity={entity} entities={[entity, teams()]} mode="create" />, client)
    await flush()
    setValue(byLabel('Name')!, 'Ada')
    setValue(byLabel('Email')!, 'ada@example.com')
    setValue(byLabel('Role')!, 'member')
    await flush()
    const form = document.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new form.ownerDocument!.defaultView!.Event('submit', { bubbles: true, cancelable: true })
      )
    })
    await flush()
    expect(text()).toContain('Email taken')
  })

  it('update prefills values, never prefills secrets, and omits untouched secret', async () => {
    const entity = users()
    const { client, calls } = fakeClient(({ verb }) =>
      verb === 'update' ? { id: '1' } : { items: [] }
    )
    const record = { ...ROWS[0], password: 'hashed-secret-value' }
    render(
      <EntityFormView entity={entity} entities={[entity, teams()]} mode="update" record={record} />,
      client
    )
    await flush()
    expect(byLabel('Name')?.value).toBe('Ada')
    expect(byLabel('Password')?.value).toBe('')
    setValue(byLabel('Name')!, 'Ada Lovelace')
    await flush()
    const form = document.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new form.ownerDocument!.defaultView!.Event('submit', { bubbles: true, cancelable: true })
      )
    })
    await flush()
    const update = calls.find((c) => c.verb === 'update')
    expect(update?.args?.id).toBe('1')
    expect(update?.args?.name).toBe('Ada Lovelace')
    expect(update?.args).not.toHaveProperty('password')
  })
})

describe('form array/object preservation', () => {
  it('update submits original array/object values unchanged, never stringified', async () => {
    const entity = users({
      fields: [
        ...users().fields,
        { name: 'tags', type: 'array', label: 'Tags', required: false },
        { name: 'meta', type: 'object', label: 'Meta', required: false }
      ]
    })
    const { client, calls } = fakeClient(({ verb }) =>
      verb === 'update' ? { id: '1' } : { items: [] }
    )
    const record = { ...ROWS[0], tags: ['a', 'b'], meta: { a: 1 } }
    render(
      <EntityFormView entity={entity} entities={[entity, teams()]} mode="update" record={record} />,
      client
    )
    await flush()
    // No text inputs for array/object fields: they cannot round-trip through
    // a string input without corruption, so they are not editable in v1.
    expect(byLabel('Tags')).toBeUndefined()
    expect(byLabel('Meta')).toBeUndefined()
    setValue(byLabel('Name')!, 'Ada Lovelace')
    await flush()
    const form = document.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new form.ownerDocument!.defaultView!.Event('submit', { bubbles: true, cancelable: true })
      )
    })
    await flush()
    const update = calls.find((c) => c.verb === 'update')
    expect(update?.args?.tags).toEqual(['a', 'b'])
    expect(update?.args?.meta).toEqual({ a: 1 })
    expect(update?.args?.name).toBe('Ada Lovelace')
  })
})

describe('route param name differing from id field', () => {
  it('detail get sends the route param key (orderId), not the record id field', async () => {
    const entity = users({
      idField: 'id',
      routeOps: {
        get: {
          toolName: 'users.get',
          method: 'GET',
          path: '/orders/:orderId',
          paramsSchema: { type: 'object', properties: { orderId: { type: 'string' } } }
        }
      }
    })
    const { client, calls } = fakeClient(({ verb }) => (verb === 'get' ? ROWS[0] : { items: [] }))
    render(<EntityDetailView entity={entity} entities={[entity]} id="7" />, client)
    await flush()
    const get = calls.find((c) => c.verb === 'get')
    expect(get?.args).toEqual({ orderId: '7' })
  })

  it('derives the param key from the path when there is no params schema', async () => {
    const entity = users({
      idField: 'id',
      routeOps: {
        get: {
          toolName: 'users.get',
          method: 'GET',
          path: '/orders/:orderId'
        }
      }
    })
    const { client, calls } = fakeClient(({ verb }) => (verb === 'get' ? ROWS[0] : { items: [] }))
    render(<EntityDetailView entity={entity} entities={[entity]} id="7" />, client)
    await flush()
    const get = calls.find((c) => c.verb === 'get')
    expect(get?.args).toEqual({ orderId: '7' })
  })

  it('null get renders a not-found error, not perpetual loading', async () => {
    const entity = users()
    const { client } = fakeClient(() => null)
    render(<EntityDetailView entity={entity} entities={[entity]} id="missing" />, client)
    await flush()
    expect(text()).toContain('not found')
  })
})

describe('relation paging', () => {
  it('relation select pages through the related list until exhausted', async () => {
    const entity = users()
    const teamsPaged = teams({
      routeOps: {
        list: {
          toolName: 'teams.list',
          method: 'GET',
          path: '/teams',
          querySchema: {
            type: 'object',
            properties: { cursor: { type: 'string' }, page: { type: 'number' } }
          }
        }
      }
    })
    const { client } = fakeClient(({ entityKey, verb, args }) => {
      if (entityKey === 'teams' && verb === 'list') {
        return args?.cursor
          ? { items: [{ id: 't2', name: 'Second' }] }
          : { items: [{ id: 't1', name: 'First' }], nextCursor: 'c2' }
      }
      return { items: [] }
    })
    render(<EntityFormView entity={entity} entities={[entity, teamsPaged]} mode="create" />, client)
    await flush()
    const select = byLabel('Team')!
    expect(select?.textContent).toContain('First')
    expect(select?.textContent).toContain('Second')
  })
})

describe('relation paging with cursor+page contract', () => {
  it('falls through to page increments when nextCursor is absent', async () => {
    const entity = users()
    const teamsPaged = teams({
      routeOps: {
        list: {
          toolName: 'teams.list',
          method: 'GET',
          path: '/teams',
          querySchema: {
            type: 'object',
            properties: { cursor: { type: 'string' }, page: { type: 'number' } }
          }
        }
      }
    })
    const { client } = fakeClient(({ entityKey, verb, args }) => {
      if (entityKey === 'teams' && verb === 'list') {
        return args?.page === 2
          ? { items: [{ id: 't2', name: 'Second' }], total: 2 }
          : { items: [{ id: 't1', name: 'First' }], total: 2 }
      }
      return { items: [] }
    })
    render(<EntityFormView entity={entity} entities={[entity, teamsPaged]} mode="create" />, client)
    await flush()
    const select = byLabel('Team')!
    expect(select?.textContent).toContain('First')
    expect(select?.textContent).toContain('Second')
  })
})

describe('search debounce', () => {
  it('collapses rapid keystrokes into one search call', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { search: { type: 'string' } } }
        }
      }
    })
    const { client, calls } = fakeClient(() => ({ items: ROWS }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    const input = document.querySelector('input[aria-label="Filter"]') as HTMLInputElement | null
    expect(input).toBeTruthy()
    setValue(input!, 'a')
    setValue(input!, 'ad')
    setValue(input!, 'ada')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })
    await flush()
    const searched = calls.filter((c) => c.verb === 'list' && c.args?.search !== undefined)
    expect(searched.length).toBe(1)
    expect(searched[0]?.args?.search).toBe('ada')
  })

  it('collapses rapid string-filter keystrokes into one call', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { city: { type: 'string' } } }
        }
      }
    })
    const { client, calls } = fakeClient(() => ({ items: ROWS }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    const input = document.querySelector(
      'input[aria-label="Filter city"]'
    ) as HTMLInputElement | null
    expect(input).toBeTruthy()
    setValue(input!, 'a')
    setValue(input!, 'ad')
    setValue(input!, 'admin')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })
    await flush()
    const filtered = calls.filter((c) => c.verb === 'list' && c.args?.city !== undefined)
    expect(filtered.length).toBe(1)
    expect(filtered[0]?.args?.city).toBe('admin')
  })
})

describe('browser step validation (round-6)', () => {
  it('datetime-local and number inputs carry step="any" so fractional/seconds values can submit', async () => {
    const entity = users({
      fields: [
        ...users().fields,
        {
          name: 'startsAt',
          type: 'string',
          label: 'Starts At',
          required: false,
          format: 'date-time'
        },
        { name: 'score', type: 'number', label: 'Score', required: false }
      ]
    })
    const { client } = fakeClient(() => ({ items: [] }))
    const record = { ...ROWS[0], startsAt: '2026-01-01T12:00:30.500Z', score: 1.5 }
    render(
      <EntityFormView entity={entity} entities={[entity, teams()]} mode="update" record={record} />,
      client
    )
    await flush()
    expect(byLabel('Starts At')?.getAttribute('step')).toBe('any')
    expect(byLabel('Score')?.getAttribute('step')).toBe('any')
  })

  it('switching the record prop resets a touched form to the new record', async () => {
    const entity = users()
    const { client } = fakeClient(({ verb }) => (verb === 'update' ? { id: '2' } : { items: [] }))
    const el = document.createElement('div')
    document.body.appendChild(el)
    const r = createRoot(el)
    root = r
    const view = (record: Row) => (
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <EntityFormView
          entity={entity}
          entities={[entity, teams()]}
          mode="update"
          record={record}
          client={client}
        />
      </QueryClientProvider>
    )
    act(() => {
      r.render(view({ ...ROWS[0], id: '1', name: 'Ada' }))
    })
    await flush()
    setValue(byLabel('Name')!, 'Ada Typed')
    await flush()
    expect(byLabel('Name')?.value).toBe('Ada Typed')
    act(() => {
      r.render(view({ ...ROWS[0], id: '2', name: 'Bo' }))
    })
    await flush()
    expect(byLabel('Name')?.value).toBe('Bo')
  })
})

describe('nullable enum submission (round-22)', () => {
  it('coerces the "null" selection to real null, and the sentinel back to null', () => {
    const entity = users({
      fields: [
        ...users().fields,
        {
          name: 'state',
          type: 'string',
          label: 'State',
          required: false,
          enum: ['x', null]
        }
      ]
    })
    expect(coerceValues(entity, 'create', { state: 'null' }).state).toBeNull()
    expect(coerceValues(entity, 'create', { state: '__mcp_ui_null__' }).state).toBeNull()
    expect(coerceValues(entity, 'create', { state: 'x' }).state).toBe('x')
    expect(
      validateFieldValue(
        entity.fields.find((f) => f.name === 'state')!,
        '__mcp_ui_null__',
        'create'
      )
    ).toEqual([])
  })
})

describe('option value codec (round-23)', () => {
  it('actual null coerces to null and validates when a null option exists', () => {
    const entity = users({
      fields: [...users().fields, stateField({ required: true, enum: ['x', null] })]
    })
    expect(coerceValues(entity, 'update', { state: null }).state).toBeNull()
    expect('state' in coerceValues(entity, 'update', { state: null })).toBe(true)
    expect(
      validateFieldValue(stateField({ required: true, enum: ['x', null] }), null, 'update')
    ).toEqual([])
  })

  it('sentinel decodes to null for declared options fields too', () => {
    const entity = users({
      fields: [
        ...users().fields,
        stateField({
          options: [
            { value: null, label: 'None' },
            { value: 'a', label: 'A' }
          ]
        })
      ]
    })
    expect(coerceValues(entity, 'create', { state: '__mcp_ui_null__' }).state).toBeNull()
  })

  it('cross-type collisions encode type-tagged and decode back typed', () => {
    const field = stateField({ enum: [1, '1', true, 'true', null] })
    expect(encodeOptionValue(field, 1)).toBe('number:1')
    expect(encodeOptionValue(field, '1')).toBe('string:1')
    expect(encodeOptionValue(field, true)).toBe('boolean:true')
    expect(encodeOptionValue(field, null)).toBe('__mcp_ui_null__')
    expect(decodeOptionValue(field, 'number:1')).toEqual({ found: true, value: 1 })
    expect(decodeOptionValue(field, 'string:1')).toEqual({ found: true, value: '1' })
    expect(decodeOptionValue(field, '__mcp_ui_null__')).toEqual({ found: true, value: null })
  })

  it('encoding is injective: decode(encode(v)) === v for tag-shaped, sentinel, and empty values', () => {
    const sets: unknown[][] = [[1, '1', 'number:1'], ['__mcp_ui_null__', null], ['']]
    for (const values of sets) {
      const field = stateField({ enum: values as never })
      for (const v of values) {
        expect(decodeOptionValue(field, encodeOptionValue(field, v))).toEqual({
          found: true,
          value: v
        })
      }
    }
    // Empty-string enum is submittable via its tagged encoding (not dropped as empty).
    const entity = users({ fields: [...users().fields, stateField({ enum: ['', 'x'] })] })
    expect(
      coerceValues(entity, 'create', {
        state: encodeOptionValue(stateField({ enum: ['', 'x'] }), '')
      }).state
    ).toBe('')
  })

  it('cross-type value with exactly one string-match option encodes as that option (round-31)', () => {
    const field = stateField({ enum: ['1', '2'] })
    expect(encodeOptionValue(field, 1)).toBe('1')
    expect(encodeOptionValue(stateField({ enum: ['true'] }), true)).toBe('true')
    // Exact members of a colliding set still tag (injectivity preserved).
    expect(encodeOptionValue(stateField({ enum: [1, '1'] }), 1)).toBe('number:1')
    const entity = users({
      fields: [...users().fields, { ...field, name: 'level', label: 'Level' }]
    })
    const record = { ...ROWS[0], level: 1 }
    const initial = initialValues(entity, 'update', record)
    expect(initial.level).toBe('1')
    expect(
      validateFieldValue(
        entity.fields.find((f) => f.name === 'level')!,
        initial.level,
        'update'
      )
    ).toEqual([])
    expect(coerceValues(entity, 'update', initial).level).toBe('1')
  })

  it('encodeOptionChange passes clear signals through unencoded (round-32)', () => {
    const field = stateField({ enum: ['a', 'b'] })
    expect(encodeOptionChange(field, '')).toBe('')
    expect(encodeOptionChange(field, undefined)).toBeUndefined()
    expect(encodeOptionChange(field, 'a')).toBe('a')
    expect(validateFieldValue(field, encodeOptionChange(field, ''), 'create')).toEqual([])
    // '' as a declared option keeps its escaped encoding.
    expect(encodeOptionChange(stateField({ enum: ['', 'x'] }), '')).toBe('string:')
  })

  it('unset optional enum prefill stays a clear signal, not encoded garbage (round-33)', () => {
    const field = stateField({ enum: ['admin', 'member'] })
    expect(encodeOptionChange(field, null)).toBeNull()
    expect(encodeOptionChange(stateField({ enum: ['a', null] }), null)).toBe('__mcp_ui_null__')
    expect(decodeOptionValue(stateField({ enum: ['null', 'undefined'] }), null)).toEqual({
      found: false
    })
    expect(decodeOptionValue(stateField({ enum: ['null', 'undefined'] }), undefined)).toEqual({
      found: false
    })
    expect(decodeOptionValue(stateField({ enum: ['a', null] }), null)).toEqual({
      found: true,
      value: null
    })
    for (const unset of ['', null] as const) {
      const entity = users({
        fields: [...users().fields, { ...field, name: 'level', label: 'Level' }]
      })
      const record = { ...ROWS[0], level: unset }
      const initial = initialValues(entity, 'update', record)
      expect(initial.level).toBe(unset)
      const levelField = entity.fields.find((f) => f.name === 'level')!
      expect(validateFieldValue(levelField, initial.level, 'update')).toEqual([])
      expect(coerceValues(entity, 'update', initial).level).toBeUndefined()
    }
  })

  it('declared options beyond the inferred enum decode and validate', () => {
    const field = stateField({
      enum: [1, 2],
      options: [
        { value: 1, label: 'One' },
        { value: 3, label: 'Three' }
      ]
    })
    expect(decodeOptionValue(field, '3')).toEqual({ found: true, value: 3 })
    expect(validateFieldValue(field, '3', 'create')).toEqual([])
  })
})

describe('typed record values round-trip through initialValues (round-25)', () => {
  it('coerce(initialValues(record)) preserves typed tag-shaped/sentinel/empty values', () => {
    for (const [field, recordValue] of [
      [stateField({ enum: [1, 'number:1'] }), 'number:1'],
      [stateField({ enum: ['__mcp_ui_null__', null] }), '__mcp_ui_null__'],
      [stateField({ enum: ['__mcp_ui_null__', null] }), null],
      [stateField({ enum: ['', 'x'] }), '']
    ] as const) {
      const entity = users({ fields: [...users().fields, field] })
      const record = { ...ROWS[0], [field.name]: recordValue }
      const roundTripped = coerceValues(entity, 'update', initialValues(entity, 'update', record))[
        field.name
      ]
      expect(roundTripped).toEqual(recordValue)
    }
  })

  it('enum validation message lists declared options beyond the enum', () => {
    const field = stateField({
      enum: [1, 2],
      options: [
        { value: 1, label: 'One' },
        { value: 3, label: 'Three' }
      ]
    })
    expect(validateFieldValue(field, 'nope', 'create').join(' ')).toContain('3')
  })
})

describe('date-time validation (refactor regression)', () => {
  it('garbage date-time values fail validation with the date-time message', () => {
    const field = stateField({ name: 'when', label: 'When', format: 'date-time' })
    expect(validateFieldValue(field, 'not-a-date', 'create')).toEqual([
      'When must be a valid date-time'
    ])
    expect(validateFieldValue(field, '2026-01-01T12:00', 'create')).toEqual([])
  })
})

describe('date-time round-trip and numeric options (round-4)', () => {
  it('prefills datetime-local format and coerces back to ISO on submit', () => {
    const entity = users({
      fields: [
        ...users().fields,
        {
          name: 'startsAt',
          type: 'string',
          label: 'Starts At',
          required: false,
          format: 'date-time'
        }
      ]
    })
    const record = { ...ROWS[0], startsAt: '2026-01-01T12:00:00.000Z' }
    const initial = initialValues(entity, 'update', record)
    expect(String(initial.startsAt)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    const payload = coerceValues(entity, 'update', { ...initial, startsAt: '2026-01-01T12:00' })
    expect(String(payload.startsAt)).toMatch(/^2026-01-01T12:00:00\.000Z$/)

    // Seconds/milliseconds survive the round-trip (unrelated edits must not zero them).
    const precise = { ...record, startsAt: '2026-01-01T12:00:30.500Z' }
    const preciseInitial = initialValues(entity, 'update', precise)
    expect(String(preciseInitial.startsAt)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:30(\.500)?$/)
    const precisePayload = coerceValues(entity, 'update', preciseInitial)
    expect(String(precisePayload.startsAt)).toBe('2026-01-01T12:00:30.500Z')
  })

  it('coerces declared numeric options to numbers, not strings', () => {
    const entity = users({
      fields: [
        ...users().fields,
        {
          name: 'level',
          type: 'string',
          label: 'Level',
          required: false,
          options: [
            { value: 1, label: 'One' },
            { value: 2, label: 'Two' }
          ]
        }
      ]
    })
    const payload = coerceValues(entity, 'create', { level: '2' })
    expect(payload.level).toBe(2)
  })
})

describe('page-arg bare-array pagination (round-4)', () => {
  it('Next is enabled on a full page without total/nextCursor and fetches page 2', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { page: { type: 'number' }, pageSize: { type: 'number' } }
          }
        }
      }
    })
    const page1 = Array.from({ length: 20 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      return args?.page === 2
        ? { items: [{ ...ROWS[0], id: '21', name: 'User21' }] }
        : { items: page1 }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    const next = buttonByText('Next')!
    expect(next.disabled).toBe(false)
    click(next)
    await flush()
    expect(calls.some((c) => c.verb === 'list' && c.args?.page === 2)).toBe(true)
  })
})

describe('fetchAllRows cursor+limit exact-size final page (round-4)', () => {
  it('does not duplicate rows when the final cursor page is exactly the limit', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { cursor: { type: 'string' }, limit: { type: 'integer' } }
          }
        }
      }
    })
    const mk = (from: number) => Array.from({ length: 100 }, (_, i) => ({ id: String(from + i) }))
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) =>
        a?.cursor === 'c2' ? { items: mk(101) } : { items: mk(1), nextCursor: 'c2' }
    } as never
    const rows = await fetchAllRows(fake, entity)
    expect(rows.length).toBe(200)
    expect(new Set(rows.map((r) => r.id)).size).toBe(200)
  })
})

describe('cursor-only exact final page (round-7)', () => {
  it('Next disabled when a full page carries no nextCursor', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      }
    })
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...ROWS[0], id: String(i + 1) }))
    const { client } = fakeClient(({ verb }) => (verb === 'list' ? { items: ten } : {}))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(buttonByText('Next')?.disabled).toBe(true)
  })
})

describe('offset pagination contract (round-7)', () => {
  it('listSupport/serverListArgs/fetchAllRows speak offset', async () => {
    const entity = users({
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
    })
    expect(listSupport(entity).serverPagination).toBe(true)
    expect(
      serverListArgs(entity, { pageIndex: 2, pageSize: 10, sorting: [], columnFilters: [] })
    ).toEqual({ offset: 20, limit: 10 })

    const all = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1) }))
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) => ({
        items: all.slice(Number(a?.offset ?? 0), Number(a?.offset ?? 0) + 10)
      })
    } as never
    const rows = await fetchAllRows(fake, entity)
    expect(rows.length).toBe(25)
  })
})

describe('form entity switch with equal ids (round-7)', () => {
  it('remounts when the entity changes even if the record id is the same', async () => {
    const usersEnt = users()
    const teamsEnt = teams()
    const { client } = fakeClient(() => ({ items: [] }))
    const el = document.createElement('div')
    document.body.appendChild(el)
    const r = createRoot(el)
    root = r
    const view = (entity: ManifestEntity, record: Row) => (
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <EntityFormView
          entity={entity}
          entities={[entity]}
          mode="update"
          record={record}
          client={client}
        />
      </QueryClientProvider>
    )
    act(() => {
      r.render(view(usersEnt, { id: '1', name: 'Ada' }))
    })
    await flush()
    setValue(byLabel('Name')!, 'Ada Typed')
    await flush()
    act(() => {
      r.render(view(teamsEnt, { id: '1', name: 'TeamA' }))
    })
    await flush()
    expect(byLabel('Name')?.value).toBe('TeamA')
  })
})

describe('delete dialog record switch (round-8)', () => {
  it('error state resets when the record prop changes', async () => {
    const entity = users()
    const { client } = fakeClient(({ verb }) => {
      if (verb === 'delete') throw new McpUiToolError('db down')
      return { items: [] }
    })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const r = createRoot(el)
    root = r
    const view = (record: Row) => (
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <EntityDeleteDialog
          entity={entity}
          record={record}
          presentation="dialog"
          open
          onOpenChange={() => undefined}
          client={client}
        />
      </QueryClientProvider>
    )
    act(() => {
      r.render(view({ id: '1', name: 'Ada' }))
    })
    await flush()
    click(buttonByText('Confirm delete')!)
    await flush()
    expect(text()).toContain('db down')
    act(() => {
      r.render(view({ id: '2', name: 'Bo' }))
    })
    await flush()
    expect(text()).not.toContain('db down')
  })
})

describe('fetchAllRows cursor+limit size arg (round-9)', () => {
  it('sends the declared limit so server defaults do not cap the walk at 25 pages', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: { cursor: { type: 'string' }, limit: { type: 'integer' } }
          }
        }
      }
    })
    const all = Array.from({ length: 300 }, (_, i) => ({ id: String(i + 1) }))
    const seenLimits: unknown[] = []
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) => {
        seenLimits.push(a?.limit)
        const lim = typeof a?.limit === 'number' ? a.limit : 10
        const off = a?.cursor ? Number(String(a.cursor).slice(1)) : 0
        const items = all.slice(off, off + lim)
        return { items, ...(off + lim < all.length ? { nextCursor: `c${off + lim}` } : {}) }
      }
    } as never
    const rows = await fetchAllRows(fake, entity)
    expect(rows.length).toBe(300)
    expect(seenLimits[0]).toBe(100)
  })
})

describe('fetchAllRows clamped-limit escalation (round-10)', () => {
  it('escalates the size arg toward total when the server defaults/clamps low', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { limit: { type: 'integer' } } }
        }
      }
    })
    const all = Array.from({ length: 300 }, (_, i) => ({ id: String(i + 1) }))
    const seenLimits: unknown[] = []
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) => {
        seenLimits.push(a?.limit)
        const lim = typeof a?.limit === 'number' ? a.limit : 10
        return { items: all.slice(0, lim), total: all.length }
      }
    } as never
    const rows = await fetchAllRows(fake, entity)
    expect(rows.length).toBe(300)
    expect(seenLimits).toEqual([100, 1000])
  })
})

describe('fetchAllRows clamped limit (round-11)', () => {
  it('throws a typed error instead of silently truncating when the server caps the size arg', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { limit: { type: 'integer' } } }
        }
      }
    })
    const all = Array.from({ length: 300 }, (_, i) => ({ id: String(i + 1) }))
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) => {
        const lim = typeof a?.limit === 'number' ? Math.min(a.limit, 50) : 50
        return { items: all.slice(0, lim), total: all.length }
      }
    } as never
    await expect(fetchAllRows(fake, entity)).rejects.toThrow(/cap|truncat|more rows/i)
  })
})

describe('limit-only list view + fetch guards (round-12)', () => {
  it('list view fetches the full set for limit-only contracts (rows beyond server default reachable)', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { limit: { type: 'integer' } } }
        }
      }
    })
    const all = Array.from({ length: 25 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      const lim = typeof args?.limit === 'number' ? args.limit : 10
      return { items: all.slice(0, lim), total: all.length }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(calls.some((c) => c.verb === 'list' && c.args?.limit === 100)).toBe(true)
    click(buttonByText('Next')!)
    await flush()
    expect(text()).toContain('User11')
  })

  it('fetchAllRows throws on a repeated cursor instead of appending duplicates', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      }
    })
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async () => ({ items: [{ id: '1' }], nextCursor: 'c2' })
    } as never
    await expect(fetchAllRows(fake, entity)).rejects.toThrow(/cursor|truncat/i)
  })

  it('fetchAllRows stops after one call on an empty offset page', async () => {
    const entity = users({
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
    })
    let count = 0
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async () => {
        count++
        return { items: [] }
      }
    } as never
    const rows = await fetchAllRows(fake, entity)
    expect(rows).toEqual([])
    expect(count).toBe(1)
  })
})

describe('relation select fetch failure (round-13)', () => {
  it('shows the error and keeps the current FK value as an option', async () => {
    const entity = users()
    const { client } = fakeClient(({ entityKey, verb }) => {
      if (entityKey === 'teams' && verb === 'list') throw new McpUiToolError('teams endpoint down')
      return { items: [] }
    })
    const record = { ...ROWS[0], teamId: 't9' }
    render(
      <EntityFormView entity={entity} entities={[entity, teams()]} mode="update" record={record} />,
      client
    )
    await flush()
    expect(text()).toContain('teams endpoint down')
    const select = byLabel('Team')!
    expect(select?.textContent).toContain('t9')
  })
})

describe('alternating cursor cycle (round-14)', () => {
  it('fetchAllRows throws on an A→B→A cursor cycle', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      }
    })
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) => ({
        items: [{ id: String(a?.cursor ?? 'start') }],
        nextCursor: a?.cursor === 'A' ? 'B' : 'A'
      })
    } as never
    await expect(fetchAllRows(fake, entity)).rejects.toThrow(/cursor|truncat/i)
  })

  it('list view disables Next when the next cursor was already used', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      }
    })
    const { client } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      return {
        items: [
          {
            ...ROWS[0],
            id: String(args?.cursor ?? 'start'),
            name: `page-${args?.cursor ?? 'start'}`
          }
        ],
        nextCursor: args?.cursor === 'A' ? 'B' : 'A'
      }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Next')!)
    await flush()
    click(buttonByText('Next')!)
    await flush()
    expect((buttonByText('Next') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('fetchAllRows repeated page (round-15)', () => {
  it('throws typed instead of returning duplicated rows when a page repeats verbatim', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { page: { type: 'number' } } }
        }
      }
    })
    let count = 0
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async () => {
        count++
        return { items: [{ id: '1' }, { id: '2' }, { id: '3' }] }
      }
    } as never
    await expect(fetchAllRows(fake, entity)).rejects.toThrow(/truncat|repeated/i)
    expect(count).toBeLessThanOrEqual(3)
  })
})

describe('fetchAllRows repeated page without idField values (round-16)', () => {
  it('throws on a verbatim repeated page keyed by a non-idField field', async () => {
    const entity = users({
      idField: 'id',
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { page: { type: 'number' } } }
        }
      }
    })
    let count = 0
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async () => {
        count++
        return { items: [{ uid: 'a' }, { uid: 'b' }], total: 100 }
      }
    } as never
    await expect(fetchAllRows(fake, entity)).rejects.toThrow(/truncat|repeated/i)
    expect(count).toBeLessThanOrEqual(3)
  })
})

describe('fetchAllRows cap exhaustion (round-21)', () => {
  it('throws typed instead of silently returning a truncated set at maxPages', async () => {
    const entity = users({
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
    })
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) => {
        const page = typeof a?.page === 'number' ? a.page : 1
        const lim = typeof a?.limit === 'number' ? a.limit : 100
        return {
          items: Array.from({ length: lim }, (_, i) => ({ id: String((page - 1) * lim + i + 1) })),
          total: 100000
        }
      }
    } as never
    await expect(fetchAllRows(fake, entity, 3)).rejects.toThrow(/truncat/i)
  })
})

describe('capped limit list view (round-25)', () => {
  it('Next stays enabled when the server caps limit below the requested size', async () => {
    const entity = users({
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
    })
    const all = Array.from({ length: 12 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      const lim = Math.min(typeof args?.limit === 'number' ? args.limit : 5, 5)
      const page = typeof args?.page === 'number' ? args.page : 1
      return { items: all.slice((page - 1) * lim, page * lim), total: all.length }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).toContain('User1')
    const next = buttonByText('Next') as HTMLButtonElement
    expect(next.disabled).toBe(false)
    click(next)
    await flush()
    expect(calls.some((c) => c.verb === 'list' && c.args?.page === 2)).toBe(true)
    expect(text()).toContain('User6')
  })
})

describe('capped limit with total/offset (round-26)', () => {
  const capped = (over: object) =>
    users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          ...over
        } as never
      }
    })

  it('total contract: pageCount uses observed size, rows beyond cap reachable', async () => {
    const entity = capped({
      querySchema: {
        type: 'object',
        properties: { page: { type: 'number' }, limit: { type: 'number' } }
      }
    })
    const all = Array.from({ length: 12 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      const lim = Math.min(typeof args?.limit === 'number' ? args.limit : 5, 5)
      const page = typeof args?.page === 'number' ? args.page : 1
      return { items: all.slice((page - 1) * lim, page * lim), total: all.length }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).toContain('Page 1 of 3')
    click(buttonByText('Next')!)
    await flush()
    click(buttonByText('Next')!)
    await flush()
    expect(text()).toContain('User11')
  })

  it('offset contract: Next advances by the observed page size, not the requested size', async () => {
    const entity = capped({
      querySchema: {
        type: 'object',
        properties: { offset: { type: 'number' }, limit: { type: 'number' } }
      }
    })
    const all = Array.from({ length: 12 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      const lim = Math.min(typeof args?.limit === 'number' ? args.limit : 5, 5)
      const off = typeof args?.offset === 'number' ? args.offset : 0
      return { items: all.slice(off, off + lim), total: all.length }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Next')!)
    await flush()
    expect(calls.some((c) => c.verb === 'list' && c.args?.offset === 5)).toBe(true)
    expect(text()).toContain('User6')
  })

  it('select renders enum ∪ declared options; current enum value is selectable', async () => {
    const entity = users({
      fields: [
        ...users().fields,
        stateField({
          enum: [1, 2],
          options: [
            { value: 1, label: 'One' },
            { value: 3, label: 'Three' }
          ]
        })
      ]
    })
    const { client } = fakeClient(() => ({ items: [] }))
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], state: 2 }}
      />,
      client
    )
    await flush()
    const select = byLabel('State')!
    expect(select?.textContent).toContain('Three')
    expect(select?.textContent).toContain('2')
    expect((select as HTMLSelectElement).value).toBe('2')
  })
})

describe('option codec + paging residuals (round-17post)', () => {
  it('tagged colliding enum values validate against their typed value', () => {
    const field = stateField({ type: 'integer', enum: [1, '1'] })
    expect(validateFieldValue(field, 'number:1', 'create')).toEqual([])
    expect(validateFieldValue(field, 'string:1', 'create')).toEqual([])
  })

  it('coerceValues omits non-numeric values for number fields instead of submitting strings', () => {
    const entity = users({
      fields: [...users().fields, { name: 'age', type: 'integer', label: 'Age', required: false }]
    })
    const payload = coerceValues(entity, 'create', { age: 'abc' })
    expect(payload).not.toHaveProperty('age')
  })

  it('textarea widget renders a textarea control', async () => {
    const entity = users({
      fields: [
        ...users().fields,
        { name: 'bio', type: 'string', label: 'Bio', required: false, widget: 'textarea' }
      ]
    })
    const { client } = fakeClient(() => ({ items: [] }))
    render(<EntityFormView entity={entity} entities={[entity, teams()]} mode="create" />, client)
    await flush()
    expect(document.querySelector('textarea')).toBeTruthy()
  })

  it('list Next stops when the server repeats the same page', async () => {
    const entity = users({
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
    })
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...ROWS[0], id: String(i + 1) }))
    const { client } = fakeClient(({ verb }) => (verb === 'list' ? { items: ten } : {}))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Next')!)
    await flush()
    expect((buttonByText('Next') as HTMLButtonElement).disabled).toBe(true)
  })

  it('small search result does not pin the page size after clearing', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: {
            type: 'object',
            properties: {
              page: { type: 'number' },
              limit: { type: 'number' },
              search: { type: 'string' }
            }
          }
        }
      }
    })
    const all = Array.from({ length: 25 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      const lim = typeof args?.limit === 'number' ? args.limit : 10
      const page = typeof args?.page === 'number' ? args.page : 1
      const filtered = args?.search ? all.slice(0, 4) : all
      return { items: filtered.slice((page - 1) * lim, page * lim), total: filtered.length }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    const input = document.querySelector('input[aria-label="Filter"]') as HTMLInputElement
    setValue(input, 'ada')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300))
    })
    await flush()
    setValue(input, '')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300))
    })
    await flush()
    const lastList = [...calls].reverse().find((c) => c.verb === 'list')
    expect(lastList?.args?.limit).toBe(10)
  })
})

describe('codec validation residuals (round-27)', () => {
  it('sentinel null validates clean on email/date format enum fields', () => {
    const email = stateField({ type: 'string', format: 'email', enum: ['a@b.com', null] })
    expect(validateFieldValue(email, '__mcp_ui_null__', 'create')).toEqual([])
    const when = stateField({
      type: 'string',
      format: 'date-time',
      enum: ['2026-01-01T00:00:00.000Z', null]
    })
    expect(validateFieldValue(when, '__mcp_ui_null__', 'create')).toEqual([])
  })

  it('coerceValues omits non-numeric values for enum-bearing numeric fields too', () => {
    const entity = users({
      fields: [
        ...users().fields,
        stateField({ name: 'age', type: 'integer', label: 'Age', enum: [1, 2] })
      ]
    })
    const payload = coerceValues(entity, 'create', { age: 'abc' })
    expect(payload).not.toHaveProperty('age')
  })

  it('small complete dataset without total does not enable a phantom Next', async () => {
    const entity = users({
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
    })
    const { client } = fakeClient(({ verb }) => (verb === 'list' ? { items: ROWS } : {}))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect((buttonByText('Next') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('limit-only last-page delete clamp (round-29)', () => {
  it('steps back when the sole row of the last client page is deleted', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { limit: { type: 'integer' } } }
        }
      }
    })
    let deleted = false
    const all = Array.from({ length: 21 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client } = fakeClient(({ verb, args }) => {
      if (verb === 'delete') {
        deleted = true
        return { ok: true }
      }
      if (verb !== 'list') return {}
      const live = deleted ? all.slice(0, 20) : all
      const lim = typeof args?.limit === 'number' ? args.limit : 5
      return { items: live.slice(0, lim), total: live.length }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Next')!)
    await flush()
    click(buttonByText('Next')!)
    await flush()
    expect(text()).toContain('User21')
    click(buttonByText('Delete')!)
    await flush()
    click(buttonByText('Confirm delete')!)
    await flush()
    expect(text()).toContain('Page 2 of 2')
    expect(text()).toContain('User11')
    expect(text()).not.toContain('User21')
  })
})

describe('plain-list page count with foreign total (round-29)', () => {
  it('counts pages over the fetched set, not the server total', async () => {
    const entity = users()
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...ROWS[0],
      id: String(i + 1),
      name: `User${i + 1}`
    }))
    const { client } = fakeClient(({ verb }) =>
      verb === 'list' ? { items: many, total: 100 } : {}
    )
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).toContain('Page 1 of 2')
    click(buttonByText('Next')!)
    await flush()
    expect(text()).toContain('Page 2 of 2')
    expect((buttonByText('Next') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('relation select cross-type FK display (round-30)', () => {
  it('numeric FK matching a string-id option displays selected', async () => {
    const entity = users()
    const { client } = fakeClient(({ entityKey, verb }) =>
      entityKey === 'teams' && verb === 'list'
        ? { items: [{ id: '1', name: 'Platform' }] }
        : { items: [] }
    )
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], teamId: 1 }}
      />,
      client
    )
    await flush()
    const select = byLabel('Team') as HTMLSelectElement | undefined
    expect(select?.value).toBe('1')
  })
})

describe('relation select enum-encoded state (round-31)', () => {
  it('decodes the field enum encoding before matching related items', async () => {
    const base = users()
    const entity = users({
      fields: base.fields.map((f) => (f.name === 'teamId' ? { ...f, enum: [1, '1'] } : f))
    })
    const { client } = fakeClient(({ entityKey, verb }) =>
      entityKey === 'teams' && verb === 'list'
        ? { items: [{ id: '1', name: 'Platform' }] }
        : { items: [] }
    )
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], teamId: 1 }}
      />,
      client
    )
    await flush()
    const select = byLabel('Team') as HTMLSelectElement | undefined
    expect(select?.value).toBe('1')
    expect(text()).not.toContain('number:1')
  })
})

describe('relation placeholder clear (round-33)', () => {
  it("placeholder omits the FK even when '' is a declared field option", async () => {
    const base = users()
    const entity = users({
      fields: base.fields.map((f) =>
        f.name === 'teamId' ? { ...f, required: false, enum: ['', 't1'] } : f
      )
    })
    const { client, calls } = fakeClient(({ entityKey, verb }) =>
      entityKey === 'teams' && verb === 'list'
        ? { items: [{ id: 't1', name: 'Platform' }] }
        : { ok: true }
    )
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], teamId: 't1' }}
      />,
      client
    )
    await flush()
    setValue(byLabel('Team')!, '')
    await flush()
    const form = document.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new form.ownerDocument!.defaultView!.Event('submit', { bubbles: true, cancelable: true })
      )
    })
    await flush()
    const update = calls.find((c) => c.verb === 'update')
    expect(update).toBeTruthy()
    expect(update?.args?.teamId).toBeUndefined()
  })

  it('null-prefilled optional enum submits omitted, no membership error (round-33)', async () => {
    const base = users()
    const entity = users({
      fields: base.fields.map((f) => (f.name === 'role' ? { ...f, required: false } : f))
    })
    const { client, calls } = fakeClient(() => ({ ok: true }))
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], role: null }}
      />,
      client
    )
    await flush()
    expect((byLabel('Role') as HTMLSelectElement | undefined)?.value).toBe('')
    const form = document.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(
        new form.ownerDocument!.defaultView!.Event('submit', { bubbles: true, cancelable: true })
      )
    })
    await flush()
    expect(text()).not.toContain('must be one of')
    const update = calls.find((c) => c.verb === 'update')
    expect(update).toBeTruthy()
    expect(update?.args?.role).toBeUndefined()
  })
})

describe('relation select genuine empty/null ids (round-34)', () => {
  it("displays the ''-id option instead of the placeholder", async () => {
    const entity = users()
    const { client } = fakeClient(({ entityKey, verb }) =>
      entityKey === 'teams' && verb === 'list'
        ? {
            items: [
              { id: '', name: 'Empty Team' },
              { id: 't1', name: 'Platform' }
            ]
          }
        : { items: [] }
    )
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], teamId: '' }}
      />,
      client
    )
    await flush()
    expect((byLabel('Team') as HTMLSelectElement | undefined)?.value).toBe('string:')
  })

  it('displays the null-id option instead of the placeholder', async () => {
    const entity = users()
    const { client } = fakeClient(({ entityKey, verb }) =>
      entityKey === 'teams' && verb === 'list'
        ? {
            items: [
              { id: null, name: 'No Team' },
              { id: 't1', name: 'Platform' }
            ]
          }
        : { items: [] }
    )
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], teamId: null }}
      />,
      client
    )
    await flush()
    expect((byLabel('Team') as HTMLSelectElement | undefined)?.value).toBe('__mcp_ui_null__')
  })
})

describe('relation select cleared state vs id-less rows (round-35)', () => {
  it('cleared value shows the placeholder, not an id-less row', async () => {
    const entity = users()
    const { client } = fakeClient(({ entityKey, verb }) =>
      entityKey === 'teams' && verb === 'list' ? { items: [{ name: 'Ghost' }] } : { items: [] }
    )
    render(
      <EntityFormView
        entity={entity}
        entities={[entity, teams()]}
        mode="update"
        record={{ ...ROWS[0], teamId: 't1' }}
      />,
      client
    )
    await flush()
    setValue(byLabel('Team')!, '')
    await flush()
    expect((byLabel('Team') as HTMLSelectElement | undefined)?.value).toBe('')
  })
})

describe('list capability detection', () => {
  const withQuery = (properties: Record<string, unknown>) =>
    users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties }
        }
      } as ManifestEntity['routeOps']
    })

  it('filter-only contract is not server pagination but is server filtering', () => {
    const support = listSupport(withQuery({ role: { type: 'string' } }))
    expect(support.serverPagination).toBe(false)
    expect(support.serverFiltering).toBe(true)
    expect(support.stringFilterArgs).toEqual(['role'])
  })

  it('limit-only contract is not server pagination (nowhere to page to)', () => {
    const support = listSupport(withQuery({ limit: { type: 'integer' } }))
    expect(support.serverPagination).toBe(false)
    expect(support.pageSizeArg).toBe('limit')
  })

  it('limit-only: serverListArgs omits page size; fetchAllRows escalates it', async () => {
    const limitEntity = withQuery({ limit: { type: 'integer' }, search: { type: 'string' } })
    const args = serverListArgs(limitEntity, {
      pageIndex: 1,
      pageSize: 10,
      sorting: [],
      columnFilters: [],
      search: 'ada'
    })
    expect(args).toEqual({ search: 'ada' })

    const all = [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }, { id: '5' }]
    const seenLimits: unknown[] = []
    const fake = {
      mode: 'bridge',
      host: {},
      call: async () => null,
      callEntity: async (_e: unknown, _v: unknown, a?: Record<string, unknown>) => {
        seenLimits.push(a?.limit)
        const lim = typeof a?.limit === 'number' ? a.limit : 2
        return { items: all.slice(0, lim) }
      }
    } as never
    const rows = await fetchAllRows(fake, limitEntity)
    expect(rows.length).toBe(5)
    expect(seenLimits[0]).toBe(100)
  })

  it('nullable string filter is a string filter arg', () => {
    const support = listSupport(
      withQuery({
        status: { anyOf: [{ type: 'string' }, { type: 'null' }] }
      })
    )
    expect(support.stringFilterArgs).toEqual(['status'])
  })

  it('cursor contract is server pagination; sort-only is not', () => {
    expect(listSupport(withQuery({ cursor: { type: 'string' } })).serverPagination).toBe(true)
    const sortOnly = listSupport(withQuery({ sort: { type: 'string' } }))
    expect(sortOnly.serverPagination).toBe(false)
    expect(sortOnly.serverSorting).toBe(true)
  })
})

describe('cursor pagination', () => {
  it('sends the stored cursor on page 2 and disables Next without a nextCursor', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      } as ManifestEntity['routeOps']
    })
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      return args?.cursor === 'cur1'
        ? { items: [{ ...ROWS[1], id: '3', name: 'Cy' }] }
        : { items: ROWS, nextCursor: 'cur1' }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).toContain('Ada')
    click(buttonByText('Next')!)
    await flush()
    expect(calls.some((c) => c.verb === 'list' && c.args?.cursor === 'cur1')).toBe(true)
    expect(text()).toContain('Cy')
    expect((buttonByText('Next') as HTMLButtonElement).disabled).toBe(true)
  })

  it('rapid double-click on Next cannot skip a page with a stale cursor', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { cursor: { type: 'string' } } }
        }
      } as ManifestEntity['routeOps']
    })
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      if (args?.cursor === 'cur2') return { items: [{ ...ROWS[0], id: '3', name: 'Cy' }] }
      if (args?.cursor === 'cur1') return { items: ROWS, nextCursor: 'cur2' }
      return { items: ROWS, nextCursor: 'cur1' }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    const next = buttonByText('Next')!
    click(next)
    // Second click before the fetch settles must be a no-op (Next disabled
    // or ignored): no call may be issued without the page-2 cursor.
    click(buttonByText('Next')!)
    await flush()
    const listCalls = calls.filter((c) => c.verb === 'list')
    expect(listCalls.map((c) => c.args?.cursor ?? 'none')).toEqual(['none', 'cur1'])
    expect(text()).toContain('Page 2')
    expect(text()).not.toContain('Cy')
  })
})

describe('filter-only contract (client pagination, server filter args)', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: String(i + 1),
    name: `User${i + 1}`,
    email: `u${i + 1}@example.com`,
    role: i % 2 === 0 ? 'admin' : 'member'
  }))

  it('paginates locally and sends the declared filter arg from its toolbar control', async () => {
    const entity = users({
      routeOps: {
        list: {
          toolName: 'users.list',
          method: 'GET',
          path: '/users',
          querySchema: { type: 'object', properties: { role: { type: 'string' } } }
        }
      } as ManifestEntity['routeOps']
    })
    const { client, calls } = fakeClient(({ verb, args }) => {
      if (verb !== 'list') return {}
      const role = args?.role as string | undefined
      return { items: role ? many.filter((r) => r.role === role) : many }
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).toContain('User1')
    expect(text()).toContain('Page 1 of 2')

    click(buttonByText('Next')!)
    await flush()
    expect(text()).toContain('User12')
    expect(calls.filter((c) => c.verb === 'list').some((c) => c.args && 'page' in c.args)).toBe(
      false
    )

    const control = document.querySelector('select[aria-label="Filter role"]') as HTMLSelectElement
    expect(control).toBeTruthy()
    setValue(control, 'admin')
    // Filter inputs debounce ~250ms like search.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
    })
    await flush()
    expect(calls.some((c) => c.verb === 'list' && c.args?.role === 'admin')).toBe(true)
  })
})

describe('view-mode branching', () => {
  const rowsClient = () =>
    fakeClient(({ verb }) => (verb === 'list' ? { items: ROWS } : { ok: true }))

  it("create:'dialog' renders a Dialog inline even when navigate is present", async () => {
    const entity = users({
      views: { list: true, detail: true, create: 'dialog', update: false, delete: false }
    })
    const navigated: CrudNavigateAction[] = []
    const { client } = rowsClient()
    render(
      <EntityListView entity={entity} entities={[entity]} navigate={(a) => navigated.push(a)} />,
      client
    )
    await flush()
    click(buttonByText('Create')!)
    await flush()
    expect(navigated).toEqual([])
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
    expect(document.querySelector('form')).toBeTruthy()
  })

  it("create:'page' navigates when navigate is present, inline section otherwise", async () => {
    const entity = users({
      views: { list: true, detail: true, create: 'page', update: false, delete: false }
    })
    const navigated: CrudNavigateAction[] = []
    const { client } = rowsClient()
    render(
      <EntityListView entity={entity} entities={[entity]} navigate={(a) => navigated.push(a)} />,
      client
    )
    await flush()
    click(buttonByText('Create')!)
    await flush()
    expect(navigated.map((a) => a.view)).toEqual(['create'])
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it("update:'sheet' renders a Sheet inline even when navigate is present", async () => {
    const entity = users({
      views: { list: true, detail: true, create: false, update: 'sheet', delete: false }
    })
    const navigated: CrudNavigateAction[] = []
    const { client } = rowsClient()
    render(
      <EntityListView entity={entity} entities={[entity]} navigate={(a) => navigated.push(a)} />,
      client
    )
    await flush()
    click(buttonByText('Edit')!)
    await flush()
    expect(navigated).toEqual([])
    expect(document.querySelector('[data-slot="sheet"]')).toBeTruthy()
    expect(document.querySelector('form')).toBeTruthy()
  })

  it("delete:'page' navigates when navigate is present", async () => {
    const entity = users({
      views: { list: true, detail: true, create: false, update: false, delete: 'page' }
    })
    const navigated: CrudNavigateAction[] = []
    const { client } = rowsClient()
    render(
      <EntityListView entity={entity} entities={[entity]} navigate={(a) => navigated.push(a)} />,
      client
    )
    await flush()
    click(buttonByText('Delete')!)
    await flush()
    expect(navigated.map((a) => a.view)).toEqual(['delete'])
    expect(text()).not.toContain('Confirm delete')
  })

  it("detail edit respects 'dialog' mode with navigate present", async () => {
    const entity = users()
    const navigated: CrudNavigateAction[] = []
    const { client } = fakeClient(() => ({ items: [] }))
    render(
      <EntityDetailView
        entity={entity}
        entities={[entity]}
        record={ROWS[0]}
        navigate={(a) => navigated.push(a)}
      />,
      client
    )
    await flush()
    click(buttonByText('Edit')!)
    await flush()
    expect(navigated).toEqual([])
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
  })

  const detailModeEntity = (detail: 'dialog' | 'sheet' | 'page') =>
    users({
      views: { list: true, detail, create: false, update: false, delete: false }
    })

  it("detail:'dialog' from list renders Dialog chrome and never navigates", async () => {
    const entity = detailModeEntity('dialog')
    const navigated: CrudNavigateAction[] = []
    const { client } = rowsClient()
    render(
      <EntityListView entity={entity} entities={[entity]} navigate={(a) => navigated.push(a)} />,
      client
    )
    await flush()
    click(buttonByText('View')!)
    await flush()
    expect(navigated).toEqual([])
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog).toBeTruthy()
    expect(dialog.textContent).toContain('ada@example.com')
  })

  it("detail:'sheet' from list renders Sheet chrome and never navigates", async () => {
    const entity = detailModeEntity('sheet')
    const navigated: CrudNavigateAction[] = []
    const { client } = rowsClient()
    render(
      <EntityListView entity={entity} entities={[entity]} navigate={(a) => navigated.push(a)} />,
      client
    )
    await flush()
    click(buttonByText('View')!)
    await flush()
    expect(navigated).toEqual([])
    const sheet = document.querySelector('[data-slot="sheet"]')!
    expect(sheet).toBeTruthy()
    expect(sheet.textContent).toContain('ada@example.com')
  })

  it("detail:'page' from list navigates when navigate is present", async () => {
    const entity = detailModeEntity('page')
    const navigated: CrudNavigateAction[] = []
    const { client } = rowsClient()
    render(
      <EntityListView entity={entity} entities={[entity]} navigate={(a) => navigated.push(a)} />,
      client
    )
    await flush()
    click(buttonByText('View')!)
    await flush()
    expect(navigated.map((a) => a.view)).toEqual(['detail'])
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('detail:true (page-like) from list renders an inline section without navigate', async () => {
    const entity = users({
      views: { list: true, detail: true, create: false, update: false, delete: false }
    })
    const { client } = rowsClient()
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('View')!)
    await flush()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(text()).toContain('ada@example.com')
  })
})

describe('Dialog a11y', () => {
  it('moves focus inside on open, closes on Escape, and returns focus', async () => {
    function Probe() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open thing
          </button>
          <Dialog open={open} onOpenChange={setOpen} title="Thing">
            <button type="button">Inside</button>
          </Dialog>
        </>
      )
    }
    const { client } = fakeClient(() => null)
    render(<Probe />, client)
    await flush()
    const trigger = buttonByText('Open thing')!
    act(() => {
      ;(trigger as HTMLElement).focus()
    })
    click(trigger)
    await flush()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog).toBeTruthy()
    expect(dialog.contains(document.activeElement)).toBe(true)

    const view = document.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }
    await act(async () => {
      document.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await flush()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('traps Tab inside the dialog (wraps last→first and first→last on Shift+Tab)', async () => {
    function Probe() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open thing
          </button>
          <Dialog open={open} onOpenChange={setOpen} title="Thing">
            <button type="button">First inside</button>
            <button type="button">Second inside</button>
          </Dialog>
        </>
      )
    }
    const { client } = fakeClient(() => null)
    render(<Probe />, client)
    await flush()
    click(buttonByText('Open thing')!)
    await flush()
    const first = buttonByText('First inside')!
    const close = buttonByText('Close')!
    expect(document.activeElement).toBe(first)

    const view = document.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }
    const tab = (shiftKey: boolean) =>
      act(async () => {
        document.dispatchEvent(
          new view.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true })
        )
      })
    // Shift+Tab on the first focusable wraps to the last (Close).
    await tab(true)
    expect(document.activeElement).toBe(close)
    // Tab on the last focusable wraps back to the first — never leaves the dialog.
    await tab(false)
    expect(document.activeElement).toBe(first)
    expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true)
  })
})

describe('delete dialog built-in close button (Task 1)', () => {
  it('does not render the built-in Close button in the delete dialog', async () => {
    const entity = users()
    const { client } = fakeClient(({ verb }) => (verb === 'list' ? { items: ROWS } : { ok: true }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Delete')!)
    await flush()
    expect(text()).toContain('Cancel')
    expect(text()).toContain('Confirm delete')
    expect(buttonByText('Close')).toBeUndefined()
  })
})

describe('form cancel button (Task 2)', () => {
  it('create dialog form footer has a Cancel button next to the submit', async () => {
    const entity = users({
      views: { list: true, detail: true, create: 'dialog', update: false, delete: false }
    })
    const { client } = fakeClient(() => ({ items: ROWS }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Create')!)
    await flush()
    expect(buttonByText('Create Users')).toBeTruthy()
    expect(buttonByText('Cancel')).toBeTruthy()
  })
})

describe('form cancel button (Task 2)', () => {
  it('create dialog form footer has a Cancel button next to the submit', async () => {
    const entity = users({
      views: { list: true, detail: true, create: 'dialog', update: false, delete: false }
    })
    const { client } = fakeClient(() => ({ items: ROWS }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Create')!)
    await flush()
    expect(buttonByText('Create Users')).toBeTruthy()
    expect(buttonByText('Cancel')).toBeTruthy()
  })

  it('clicking Cancel in the inline create dialog closes the overlay', async () => {
    const entity = users({
      views: { list: true, detail: true, create: 'dialog', update: false, delete: false }
    })
    const { client } = fakeClient(() => ({ items: ROWS }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(buttonByText('Create')!)
    await flush()
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
    click(buttonByText('Cancel')!)
    await flush()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})

describe('EntityLoading skeleton default (Task 3)', () => {
  it('renders a skeleton matching entity columns instead of the loading text', async () => {
    const entity = users()
    const { client } = fakeClient(() => ({}))
    render(<EntityLoading entity={entity} />, client)
    await flush()
    expect(text()).not.toContain('Loading…')
    expect(document.querySelector('[role="status"]')).toBeTruthy()
  })
})

describe('code and markdown default field widgets (Task 4)', () => {
  it('are registered in defaultFieldWidgets', () => {
    expect(typeof defaultFieldWidgets.code).toBe('function')
    expect(typeof defaultFieldWidgets.markdown).toBe('function')
  })
})

describe('data table features (Task 8)', () => {
  const tableEntity = () =>
    users({
      table: {
        rowMenu: 'menu',
        bulkSelect: true,
        columnCustomization: true,
        expandable: true,
        customActions: [{ id: 'track', label: 'Track', tool: 'orders.track' }]
      }
    })
  const tableRows: Row[] = [{ ...ROWS[0], items: [{ id: 'i1', label: 'Widget' }] }, { ...ROWS[1] }]
  const byAria = (label: string) => document.querySelector(`[aria-label="${label}"]`)

  it('renders a 3-dot row menu with Edit, Delete, and custom actions instead of row buttons', async () => {
    const entity = tableEntity()
    const toolCalls: { tool: string; args?: Row }[] = []
    const { client } = fakeClient(({ verb }) =>
      verb === 'list' ? { items: tableRows } : { ok: true }
    )
    client.call = async (tool, args) => {
      toolCalls.push({ tool, args })
      return { ok: true }
    }
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(buttonByText('View')).toBeUndefined()
    expect(buttonByText('Edit')).toBeUndefined()
    expect(buttonByText('Delete')).toBeUndefined()
    click(byAria('Row actions')!)
    await flush()
    const menu = document.querySelector('[role="menu"]')
    expect(menu?.textContent).toContain('Edit')
    expect(menu?.textContent).toContain('Delete')
    expect(menu?.textContent).toContain('Track')
    click(buttonByText('Track')!)
    await flush()
    expect(toolCalls).toContainEqual({ tool: 'orders.track', args: { id: '1' } })
  })

  it('selects rows and bulk-deletes only records can allows', async () => {
    const entity = tableEntity()
    const can = ({ action, record }: { action: string; record?: unknown }) =>
      action !== 'delete' || (record as Row | undefined)?.id === '1'
    const { client, calls } = fakeClient(({ verb }) =>
      verb === 'list' ? { items: tableRows } : { ok: true }
    )
    client.host = { user: { id: 'me' }, scopes: [] }
    const el = document.createElement('div')
    document.body.appendChild(el)
    root = createRoot(el)
    const r = root
    act(() => {
      r.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <RegistryProvider
            config={
              {
                name: 'admin',
                entities: [{ key: 'users', can }],
                routes: [],
                widgets: [],
                include: [],
                exclude: []
              } as McpAppConfig
            }
            client={client}
          >
            <McpUiProvider client={client}>
              <EntityListView entity={entity} entities={[entity]} />
            </McpUiProvider>
          </RegistryProvider>
        </QueryClientProvider>
      )
    })
    await flush()
    expect(byAria('Select 1')).toBeTruthy()
    expect(byAria('Select 2')).toBeTruthy()
    click(byAria('Select 1')!)
    click(byAria('Select 2')!)
    await flush()
    click(buttonByText('Delete selected')!)
    await flush()
    expect(calls.filter((c) => c.verb === 'delete')).toEqual([
      { entityKey: 'users', verb: 'delete', args: { id: '1' } }
    ])
  })

  it('toggles column visibility from the column header menu', async () => {
    const entity = tableEntity()
    const { client } = fakeClient(() => ({ items: tableRows }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).toContain('ada@example.com')
    click(byAria('Customize columns')!)
    await flush()
    click(byAria('Email')!)
    await flush()
    expect(text()).not.toContain('ada@example.com')
    expect(text()).toContain('Ada')
  })

  it('expands rows that have nested values and collapses them', async () => {
    const entity = tableEntity()
    const { client } = fakeClient(() => ({ items: tableRows }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(text()).not.toContain('Widget')
    click(byAria('Expand row')!)
    await flush()
    expect(text()).toContain('Widget')
    click(byAria('Collapse row')!)
    await flush()
    expect(text()).not.toContain('Widget')
  })
})

describe('code and markdown widgets render (review fix)', () => {
  const coded = () =>
    users({
      fields: [
        ...users().fields,
        { name: 'config', type: 'string', label: 'Config', required: false, widget: 'code' },
        { name: 'notes', type: 'string', label: 'Notes', required: false, widget: 'markdown' }
      ]
    })

  it('detail view renders code highlighted and markdown parsed, not raw text', async () => {
    const entity = coded()
    const { client } = fakeClient(() => null)
    render(
      <EntityDetailView
        entity={entity}
        entities={[entity]}
        record={{ ...ROWS[0], config: 'const x = 1', notes: '# Hello' }}
      />,
      client
    )
    await flush()
    expect(document.querySelector('pre')).toBeTruthy()
    expect(document.querySelector('h1')).toBeTruthy()
  })

  it('edit form renders the code and markdown widgets for those fields', async () => {
    const entity = coded()
    const { client } = fakeClient(() => null)
    render(
      <EntityFormView
        entity={entity}
        entities={[entity]}
        mode="update"
        record={{ ...ROWS[0], config: 'const x = 1', notes: '# Hello' }}
        client={client}
      />,
      client
    )
    await flush()
    expect(document.querySelector('pre')).toBeTruthy()
    expect(document.querySelector('h1')).toBeTruthy()
  })
})

describe('review fixes', () => {
  const tableEntity = () =>
    users({
      table: {
        rowMenu: 'menu',
        bulkSelect: true,
        expandable: true,
        customActions: [{ id: 'track', label: 'Track', tool: 'orders.track' }]
      }
    })

  it('bulk delete keeps the selection and reports the error when the delete tool throws', async () => {
    const entity = tableEntity()
    const { client } = fakeClient(({ verb }) => {
      if (verb === 'list') return { items: ROWS }
      throw new McpUiToolError('db down')
    })
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(document.querySelector('[aria-label="Select 1"]')!)
    await flush()
    click(buttonByText('Delete selected')!)
    await flush()
    expect(text()).toContain('db down')
    expect((document.querySelector('[aria-label="Select 1"]') as HTMLInputElement).checked).toBe(
      true
    )
  })

  it('bulk delete leaves rows it is not allowed to delete still selected', async () => {
    const entity = tableEntity()
    const can = ({ action, record }: { action: string; record?: unknown }) =>
      action !== 'delete' || (record as Row | undefined)?.id === '1'
    const { client } = fakeClient(({ verb }) => (verb === 'list' ? { items: ROWS } : { ok: true }))
    client.host = { user: { id: 'me' }, scopes: [] }
    const el = document.createElement('div')
    document.body.appendChild(el)
    root = createRoot(el)
    act(() => {
      root!.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <RegistryProvider
            config={
              {
                name: 'admin',
                entities: [{ key: 'users', can }],
                routes: [],
                widgets: [],
                include: [],
                exclude: []
              } as McpAppConfig
            }
            client={client}
          >
            <McpUiProvider client={client}>
              <EntityListView entity={entity} entities={[entity]} />
            </McpUiProvider>
          </RegistryProvider>
        </QueryClientProvider>
      )
    })
    await flush()
    click(document.querySelector('[aria-label="Select 1"]')!)
    click(document.querySelector('[aria-label="Select 2"]')!)
    await flush()
    click(buttonByText('Delete selected')!)
    await flush()
    expect((document.querySelector('[aria-label="Select 2"]') as HTMLInputElement).checked).toBe(
      true
    )
  })

  it('a custom row action sends the path-derived id argument name', async () => {
    const entity = tableEntity()
    entity.routeOps = {
      get: { path: '/users/:userId', paramsSchema: { properties: { userId: { type: 'string' } } } }
    } as unknown as ManifestEntity['routeOps']
    const toolCalls: { tool: string; args?: Row }[] = []
    const { client } = fakeClient(({ verb }) => (verb === 'list' ? { items: ROWS } : { ok: true }))
    client.call = async (tool, args) => {
      toolCalls.push({ tool, args })
      return { ok: true }
    }
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(document.querySelector('[aria-label="Row actions"]')!)
    await flush()
    click(buttonByText('Track')!)
    await flush()
    expect(toolCalls).toContainEqual({ tool: 'orders.track', args: { userId: '1' } })
  })

  it('list cells render the code and markdown widgets', async () => {
    const entity = users({
      fields: [
        ...users().fields,
        { name: 'notes', type: 'string', label: 'Notes', required: false, widget: 'markdown' }
      ]
    })
    const { client } = fakeClient(() => ({ items: [{ ...ROWS[0], notes: '# Hello' }] }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    expect(document.querySelector('h1')).toBeNull()
    expect(text()).toContain('Hello')
  })

  it('an expanded row shows array items but not other nested objects', async () => {
    const entity = users({ table: { expandable: true } })
    const { client } = fakeClient(() => ({
      items: [{ ...ROWS[0], items: [{ id: 'i1', label: 'Widget' }], meta: { secret: 'hidden' } }]
    }))
    render(<EntityListView entity={entity} entities={[entity]} />, client)
    await flush()
    click(document.querySelector('[aria-label="Expand row"]')!)
    await flush()
    expect(text()).toContain('Widget')
    expect(text()).not.toContain('hidden')
  })
})

describe('relation links in detail (Task 5)', () => {
  it('relation value renders as a link that navigates to the related record detail', async () => {
    const entity = users()
    const teamsEntity = teams()
    const navigated: CrudNavigateAction[] = []
    const { client } = fakeClient(({ entityKey, verb }) => {
      if (entityKey === 'teams' && verb === 'list')
        return { items: [{ id: 't1', name: 'Platform' }] }
      if (verb === 'get') return ROWS[0]
      return { items: [] }
    })
    render(
      <EntityDetailView
        entity={entity}
        entities={[entity, teamsEntity]}
        record={ROWS[0]}
        navigate={(a) => navigated.push(a)}
      />,
      client
    )
    await flush()
    expect(text()).toContain('Platform')
    const link = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Platform')
    )
    expect(link).toBeTruthy()
    click(link!)
    await flush()
    expect(navigated).toEqual([{ view: 'detail', entity: teamsEntity, id: 't1' }])
  })
})
