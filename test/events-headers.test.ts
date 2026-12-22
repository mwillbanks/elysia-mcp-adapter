import { afterEach, describe, expect, test, vi } from 'bun:test'
import { Elysia } from 'elysia'
import {
  listEvents,
  pollEvents,
  streamEvents,
  subscribeEventsWebhook,
  unsubscribeEventsWebhook
} from '../src/extensions/events/runtime.js'
import type {
  McpEventDefinition,
  McpWebhookSubscriptionProvider,
  McpWebhookSubscriptionRecord
} from '../src/extensions/events/types.js'
import { eventPrincipalKey } from '../src/extensions/events/cursor.js'
import { deriveWebhookSubscriptionIdentity } from '../src/extensions/events/webhook.js'
import { MCP_EVENTS_REVISION, mcp, type McpEventsRevision } from '../src/index.js'
import { normalizeOptions } from '../src/options.js'
import type { McpInvocationContext } from '../src/types.js'
import { eventRequest, eventRpc } from './events-http.js'

const signingKey = 'events-beta-header-tests-key-longer-than-32-bytes'
const acceptedRevision = 'f77a5fe31b91c052dbfc2a37add98b9e84662b34'
const definition: McpEventDefinition = {
  name: 'region.changed',
  description: 'Region event',
  delivery: ['poll', 'push', 'webhook'],
  inputSchema: {
    type: 'object',
    properties: {
      region: { type: 'string', 'x-mcp-header': 'Region' },
      enabled: { type: 'boolean', 'x-mcp-header': 'Enabled' },
      sequence: { type: 'integer', 'x-mcp-header': 'Sequence' }
    },
    required: ['region']
  },
  payloadSchema: { type: 'object' }
}
const args = { region: 'us-west1', enabled: false, sequence: 0 }
const params = { name: definition.name, arguments: args, cursor: null }
const provider: McpWebhookSubscriptionProvider = {
  durability: 'ephemeral',
  get: () => null,
  upsert: () => {
    throw new Error('A mismatched request must not persist a subscription')
  },
  delete: () => {
    throw new Error('A mismatched request must not delete a subscription')
  },
  async *list() {},
  authorizeDelivery: () => false
}

function options(version: McpEventsRevision = MCP_EVENTS_REVISION) {
  return normalizeOptions({
    allowedRoutes: [],
    extensions: {
      events: {
        version,
        cursor: { signingKey },
        webhook: { provider }
      }
    }
  })
}

function context(
  headers: Record<string, string> = {},
  subject = 'events-header-test'
): McpInvocationContext {
  return {
    request: eventRequest('events/poll', params, { headers }),
    protocolVersion: '2026-07-28',
    authorization: {
      principal: {
        tokenType: 'access_token',
        subject,
        audience: 'http://localhost/mcp',
        expiresAt: 2_208_988_800,
        scopes: []
      },
      scopes: [],
      attributes: {}
    }
  }
}

function application() {
  return new Elysia()
    .use(mcp({ allowedRoutes: [], extensions: { events: { cursor: { signingKey } } } }))
    .mcpEvent(definition, () => ({ events: [], cursor: null }))
}

afterEach(() => {
  try {
    vi.clearAllTimers()
  } finally {
    vi.useRealTimers()
  }
})

describe('Events Beta mirrored subscription headers', () => {
  test('filters provider events before validating mirrored header annotations', async () => {
    vi.useFakeTimers()
    const config = options()
    config.extensions.events!.provider = {
      list: () => ({
        events: [
          {
            ...definition,
            authorization: { requiredScopes: ['events:read'] },
            inputSchema: {
              type: 'object',
              properties: { region: { type: 'object', 'x-mcp-header': 'Region' } }
            }
          }
        ]
      }),
      get: () => null,
      poll: () => ({ events: [], cursor: null })
    }
    const app = new Elysia().use(
      mcp({ allowedRoutes: [], extensions: { events: { cursor: { signingKey } } } })
    )

    await expect(
      listEvents(app, {}, eventRequest('events/list'), config, context())
    ).resolves.toMatchObject({ events: [] })
    expect(vi.getTimerCount()).toBe(0)
  })

  test('rejects missing and mismatched headers before polling or subscription work', async () => {
    vi.useFakeTimers()
    const app = application()
    const config = options()
    const webhookParams = {
      ...params,
      delivery: { url: 'https://receiver.example.test/events', secret: 'whsec_' + 'a'.repeat(43) }
    }
    const mismatchedHeaders: Record<string, string>[] = [{}, { 'mcp-param-region': 'different' }]
    for (const headers of mismatchedHeaders) {
      const invocation = context(headers)
      for (const operation of [
        () => pollEvents(app, params, config, invocation),
        () => streamEvents(app, params, 1, config, invocation),
        () => subscribeEventsWebhook(app, webhookParams, config, invocation),
        () => unsubscribeEventsWebhook(app, webhookParams, config, invocation)
      ]) {
        await expect(operation()).rejects.toMatchObject({ code: -32020, status: 400 })
      }
    }
  })

  test.each(['unavailable', 'invalid header schema'])(
    'removes the authenticated subscription when its catalog is %s',
    async (failure) => {
      vi.useFakeTimers()
      const invocation = context()
      const principal = eventPrincipalKey(invocation.authorization)!
      const url = 'https://receiver.example.test/events'
      const identity = deriveWebhookSubscriptionIdentity(
        principal,
        url,
        definition.name,
        args,
        signingKey
      )
      const record: McpWebhookSubscriptionRecord = {
        ...identity,
        principal,
        name: definition.name,
        arguments: args,
        url,
        secret: 'stored-secret',
        refreshBefore: null,
        verified: true,
        active: false,
        createdAt: '2026-11-30T00:00:00.000Z',
        updatedAt: '2026-11-30T00:00:00.000Z'
      }
      const config = options()
      const provisioned = config.extensions.events!
      const webhook = provisioned.webhook!
      provisioned.provider = {
        list: () => ({ events: [] }),
        get: () => {
          if (failure === 'unavailable') throw new Error('Catalog unavailable')
          return {
            ...definition,
            inputSchema: {
              type: 'object',
              properties: { region: { type: 'object', 'x-mcp-header': 'Region' } }
            }
          }
        },
        poll: () => ({ events: [], cursor: null })
      }
      const records = new Map([[record.key, record]])
      webhook.provider = {
        ...provider,
        get: (key) => records.get(key) ?? null,
        delete: (key) => records.delete(key)
      }
      const request = { ...params, delivery: { url } }
      const outsider = context({}, 'another-principal')
      await expect(
        unsubscribeEventsWebhook(new Elysia(), request, config, outsider)
      ).rejects.toMatchObject({ code: -32023 })
      expect(records.has(record.key)).toBeTrue()
      await expect(
        unsubscribeEventsWebhook(new Elysia(), request, config, invocation)
      ).resolves.toEqual({ resultType: 'complete' })
      expect(records.has(record.key)).toBeFalse()
    }
  )

  test('returns HeaderMismatch over HTTP and accepts encoded strings and false or zero values', async () => {
    vi.useFakeTimers()
    const app = application()
    const missing = await eventRpc(app, 'events/poll', params)
    expect(missing.status).toBe(400)
    expect(missing.body.error.code).toBe(-32020)
    const accepted = await eventRpc(app, 'events/poll', params, {
      headers: {
        'mcp-param-region': 'us-west1',
        'mcp-param-enabled': 'false',
        'mcp-param-sequence': '0'
      }
    })
    expect(accepted.status).toBe(200)
    expect(accepted.body.result).toMatchObject({ resultType: 'complete', events: [] })
    const unicode = await eventRpc(
      app,
      'events/poll',
      { ...params, arguments: { region: 'Montréal' } },
      { headers: { 'mcp-param-region': '=?base64?TW9udHLDqWFs?=' } }
    )
    expect(unicode.status).toBe(200)
    expect(unicode.body.result.events).toEqual([])
  })

  test('retains the accepted baseline without imposing new Beta header requirements', async () => {
    vi.useFakeTimers()
    const app = application()
    const previousBeta = options('c77b84395eff0ae32f53b0516c2214fe276ed050')
    await expect(pollEvents(app, params, previousBeta, context())).rejects.toMatchObject({
      code: -32020,
      status: 400
    })
    await expect(
      pollEvents(app, params, options(acceptedRevision), context())
    ).resolves.toMatchObject({
      events: []
    })
  })
})
