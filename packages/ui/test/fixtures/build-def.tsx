import { createMcpApp, widget } from '../../src/index.js'
import { OrderWidget } from './widget-card.js'

function SettingsPage() {
  return <p>settings-route-page</p>
}

export default createMcpApp({
  name: 'admin',
  title: 'Admin',
  theme: { primary: '#123456' },
  include: ['users.*'],
  routes: [{ path: '/settings', component: SettingsPage }],
  widgets: [widget('orders.track', OrderWidget, { tool: 'orders.track' })]
})
