import { mcpApp } from '@mwillbanks/elysia-mcp-adapter-ui'
import { OrderCard } from './order-card.js'

/** Widget-only app: one surface bound to the `orders.track` tool result. */
export default mcpApp({ name: 'tracker', title: 'Order tracker' })
  .widget('orders.track', OrderCard, { tool: 'orders.track' })
  .build()
