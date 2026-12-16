import { mcp } from '@mwillbanks/elysia-mcp-adapter'
import { registerMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/server'
import { Elysia } from 'elysia'
import def from './def.js'

// fallow-ignore-start code-duplication -- standalone examples mirror ui-admin intentionally
const indexHtml = await Bun.file(new URL('./dist/mcp-ui/index.html', import.meta.url)).text()
const widgetHtml = await Bun.file(
  new URL('./dist/mcp-ui/orders.track.html', import.meta.url)
).text()

const orders = new Map([
  ['9', { id: '9', status: 'pending', total: 42.5 }],
  ['10', { id: '10', status: 'shipped', total: 7 }]
])

export const app = new Elysia()
  .use(
    mcp({
      allowedRoutes: [],
      extensions: { apps: {} },
      transport: { allowedOrigins: ['http://localhost:3000'] }
    })
  )
  .mcpTool(
    'orders.track',
    ({ id }: { id: string }) => {
      const order = orders.get(id)
      return {
        content: [
          {
            type: 'text' as const,
            text: order ? `Order ${order.id}: ${order.status}` : 'Order not found'
          }
        ],
        structuredContent: order ?? {}
      }
    },
    {
      description: 'Track an order',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false
      },
      app: { resourceUri: 'ui://tracker/orders.track.html', visibility: ['model', 'app'] }
    }
  )

registerMcpApp(app, def, {
  html: { perSurface: { index: indexHtml, 'orders.track': widgetHtml } }
})

if (import.meta.main) app.listen(3000)
// fallow-ignore-end code-duplication
