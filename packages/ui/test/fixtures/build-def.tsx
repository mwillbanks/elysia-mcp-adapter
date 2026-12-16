import { createMcpApp, widget } from '../../src/index.js'
import { OrderWidget } from './widget-card.js'

export default createMcpApp({
  name: 'admin',
  include: ['users.*'],
  widgets: [widget('orders.track', OrderWidget)]
})
