import { expect, mock, test } from 'bun:test'
import { Elysia } from 'elysia'
import { mcp } from '../src/index.js'
import { modernRpc } from './helpers.js'

test('ignores then and else schemas when if is absent', async () => {
  const handler = mock((_args, context) => {
    expect(context.files).toBeUndefined()
    return 'ordinary tool'
  })
  const app = new Elysia()
    .use(mcp({ allowedRoutes: [], extensions: { files: {} } }))
    .mcpTool('ordinary', handler, {
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string' } },
        then: { properties: { file: { type: 'object', 'x-mcp-file': {} } } },
        else: { properties: { otherFile: { type: 'object', 'x-mcp-file': {} } } }
      }
    })

  const listed = await modernRpc(app, 'tools/list')
  expect(listed.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['ordinary'])

  const called = await modernRpc(app, 'tools/call', {
    name: 'ordinary',
    arguments: { name: 'plain text' }
  })
  expect(called.body.result.content).toEqual([{ type: 'text', text: 'ordinary tool' }])
  expect(handler).toHaveBeenCalledTimes(1)
})
