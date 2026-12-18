import { describe, expect, it } from 'bun:test'
import { createMcpApp, crud, defaultTheme, mcpApp, widget } from '../src/index.js'

const UsersPage = () => null
const OrderCard = () => null

const declaredUsers = crud('users', {
  title: 'Users',
  idField: 'id',
  collectionKey: 'users',
  tools: { list: 'users.list', get: 'users.get', create: 'users.create' },
  fields: { email: { label: 'Email', widget: 'email' } },
  views: { list: true, create: 'dialog', delete: false },
  transport: 'rest',
  can: () => true
})

describe('mcpApp builder', () => {
  it('fluent chain deep-equals the equivalent createMcpApp literal', () => {
    const theme = { primary: '#2563eb', background: '#ffffff', radius: '0.5rem' }
    const routing = { basePath: '/admin', detail: '/:id' }

    const viaBuilder = mcpApp({ name: 'admin', title: 'Admin' })
      .theme(theme)
      .entity(declaredUsers)
      .route('/users', UsersPage)
      .widget('orders.track', OrderCard, { tool: 'orders.get' })
      .include('users.*')
      .include('orders.*')
      .exclude('secrets.*')
      .routing(routing)
      .build()

    const viaLiteral = createMcpApp({
      name: 'admin',
      title: 'Admin',
      theme,
      entities: [declaredUsers],
      routes: [{ path: '/users', component: UsersPage }],
      widgets: [widget('orders.track', OrderCard, { tool: 'orders.get' })],
      include: ['users.*', 'orders.*'],
      exclude: ['secrets.*'],
      routing
    })

    expect(viaBuilder).toEqual(viaLiteral)
  })

  it('include/exclude patterns accumulate in order', () => {
    const config = mcpApp({ name: 'a' }).include('b.*').include('a.*').exclude('x.*').build()

    expect(config.include).toEqual(['b.*', 'a.*'])
    expect(config.exclude).toEqual(['x.*'])
  })

  it("a second app's theme does not mutate the first (no singleton)", () => {
    const first = mcpApp({ name: 'a' }).theme({ primary: '#111111' }).build()
    const second = mcpApp({ name: 'b' }).theme({ primary: '#222222' }).build()

    expect(first.theme?.primary).toBe('#111111')
    expect(second.theme?.primary).toBe('#222222')
    expect(defaultTheme.primary).not.toBe('#111111')
    expect(defaultTheme.primary).not.toBe('#222222')
  })

  it('builder accumulation does not mutate the init literal', () => {
    const init = { name: 'a', routing: { basePath: '/admin' }, include: ['users.*'] }
    const builderApp = mcpApp(init)

    builderApp.routing({ detail: '/:id' }).include('orders.*')

    expect(init.routing).toEqual({ basePath: '/admin' })
    expect(init.include).toEqual(['users.*'])
    expect(builderApp.build().routing).toEqual({ basePath: '/admin', detail: '/:id' })
  })
})
