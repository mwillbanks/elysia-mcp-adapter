import { describe, expect, test } from 'bun:test'
import { createHistogram } from 'node:perf_hooks'
import {
  executeInterceptorChain,
  invokeInterceptor,
  type McpInterceptorRegistration
} from '../src/index.js'

const context = { request: new Request('http://localhost') }
const event = 'tools/call'
const phase = 'request'
const sink: McpInterceptorRegistration = {
  definition: { name: 'sink', type: 'sink', hooks: [{ events: [event], phase }] },
  handler: () => ({ recorded: true })
}

describe('sink boundaries', () => {
  test.each([
    ['missing', {}],
    ['inherited', Object.create({ recorded: true })],
    ['non-enumerable', Object.defineProperty({}, 'recorded', { value: true })],
    ['validation signature', { recorded: true, signature: undefined }]
  ])('rejects a %s result field', async (_label, result) => {
    await expect(
      invokeInterceptor(
        { ...sink, handler: () => result as { recorded: boolean } },
        { name: 'sink', event, phase, payload: null },
        context
      )
    ).rejects.toMatchObject({ reason: 'Result invalid' })
  })

  test.each(['payload', 'type', 'phase', 'interceptor'])(
    'rejects hidden and inherited sink %s without reading it',
    async (field) => {
      let reads = 0
      const property = { get: () => ++reads }
      const hidden = Object.defineProperty({ recorded: true }, field, property)
      const inherited = Object.assign(Object.create(Object.defineProperty({}, field, property)), {
        recorded: true
      })
      for (const result of [hidden, inherited]) {
        await expect(
          invokeInterceptor(
            { ...sink, handler: () => result },
            { name: 'sink', event, phase, payload: null },
            context
          )
        ).rejects.toMatchObject({ reason: 'Result invalid' })
      }
      expect(reads).toBe(0)
    }
  )

  test('emits the value used for validation without reading a result getter again', async () => {
    let reads = 0
    const result = await invokeInterceptor(
      {
        ...sink,
        handler: () => ({
          get recorded() {
            return ++reads === 1
          }
        })
      },
      { name: 'sink', event, phase, payload: null },
      context
    )
    expect(result).toMatchObject({ recorded: true })
    expect(reads).toBe(1)
  })

  test.each([
    ['raw buffer', () => ({ buffer: new SharedArrayBuffer(4) })],
    ['map key', () => new Map([[new SharedArrayBuffer(4), 0]])],
    ['map value in a set', () => new Map([[0, new Set([new DataView(new SharedArrayBuffer(4))])]])],
    ['WebAssembly memory', () => new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true })]
  ])('rejects shared memory in a %s before invoking the handler', async (_label, payload) => {
    let deliveries = 0
    const registration: McpInterceptorRegistration = {
      ...sink,
      handler: () => {
        deliveries++
        return { recorded: true }
      }
    }
    await expect(
      invokeInterceptor(registration, { name: 'sink', event, phase, payload: payload() }, context)
    ).rejects.toThrow('shared memory')
    expect(deliveries).toBe(0)
  })

  test('cannot expose shared bytes through an error cause', async () => {
    const payload = new Error('outer', { cause: new SharedArrayBuffer(4) })
    const registration: McpInterceptorRegistration = {
      ...sink,
      handler: ({ payload }) => ({ recorded: (payload as Error).cause === undefined })
    }
    const delivery = invokeInterceptor(
      registration,
      { name: 'sink', event, phase, payload },
      context
    )
    // Bun omits Error causes from its native clone. Engines that retain the cause must reject it.
    if (structuredClone(payload).cause === undefined) {
      expect(await delivery).toMatchObject({ recorded: true })
    } else {
      await expect(delivery).rejects.toThrow('shared memory')
    }
  })

  test('does not deliver shared storage to chained sinks', async () => {
    const storage = new SharedArrayBuffer(4)
    const bytes = new Uint8Array(storage)
    const data = new Map<unknown, unknown>()
    data.set(new Set([new DataView(storage)]), data)
    const payload = { bytes, data }
    let deliveries = 0
    const writer: McpInterceptorRegistration = {
      ...sink,
      handler: (invocation) => {
        deliveries++
        ;(invocation.payload as typeof payload).bytes[0] = 7
        return { recorded: true }
      }
    }
    const chain = await executeInterceptorChain(
      [{ registration: writer }, { registration: writer }],
      event,
      phase,
      payload,
      context
    )
    expect(deliveries).toBe(0)
    expect(bytes[0]).toBe(0)
    expect((chain.payload as typeof payload).bytes[0]).toBe(0)
  })

  test('does not deliver a native histogram with shared state', async () => {
    const histogram = createHistogram()
    const payload = { nested: new Set([histogram]) }
    let deliveries = 0
    const writer: McpInterceptorRegistration = {
      ...sink,
      handler: ({ payload }) => {
        deliveries++
        for (const target of (payload as { nested: Set<typeof histogram> }).nested) target.record(1)
        return { recorded: true }
      }
    }
    await expect(
      invokeInterceptor(writer, { name: 'sink', event, phase, payload }, context)
    ).rejects.toThrow('unsupported object')
    const chain = await executeInterceptorChain(
      [{ registration: writer }, { registration: writer }],
      event,
      phase,
      payload,
      context
    )
    expect(deliveries).toBe(0)
    expect(histogram.count).toBe(0)
    expect([...(chain.payload as { nested: Set<typeof histogram> }).nested][0]?.count).toBe(0)
  })

  test('inspects native properties retained on cloned collections', async () => {
    const payload = Object.assign(new Map(), { histogram: createHistogram() })
    const registration: McpInterceptorRegistration = {
      ...sink,
      handler: ({ payload }) => ({ recorded: !Object.hasOwn(payload as object, 'histogram') })
    }
    const delivery = invokeInterceptor(
      registration,
      { name: 'sink', event, phase, payload },
      context
    )
    if (Object.hasOwn(structuredClone(payload), 'histogram')) {
      await expect(delivery).rejects.toThrow('unsupported object')
    } else {
      expect(await delivery).toMatchObject({ recorded: true })
    }
  })

  test.each(['config', 'timeoutMs'])(
    'contains a failing sink %s getter and still delivers to its sibling',
    async (field) => {
      let failedCalls = 0
      let siblingCalls = 0
      const overrides = Object.defineProperty({}, field, {
        get() {
          throw new Error('Sink setup failed')
        }
      })
      const result = await executeInterceptorChain(
        [
          {
            registration: { ...sink, handler: () => ({ recorded: ++failedCalls > 0 }) },
            overrides
          },
          { registration: { ...sink, handler: () => ({ recorded: ++siblingCalls > 0 }) } }
        ],
        event,
        phase,
        'enforced',
        context
      )
      expect(result.payload).toBe('enforced')
      expect(failedCalls).toBe(0)
      expect(siblingCalls).toBe(1)
    }
  )

  test('preserves cyclic aliases and isolates ordinary bytes from sibling sinks', async () => {
    const buffer = new ArrayBuffer(4)
    const payload = { buffer, bytes: new Uint8Array(buffer), cycle: new Set<unknown>() }
    payload.cycle.add(payload)
    const observed: Array<{ aliases: boolean; byte: number | undefined }> = []
    const writer: McpInterceptorRegistration = {
      ...sink,
      handler: (invocation) => {
        const copy = invocation.payload as typeof payload
        observed.push({
          aliases: copy.buffer === copy.bytes.buffer && copy.cycle.has(copy),
          byte: copy.bytes[0]
        })
        copy.bytes[0] = 7
        return { recorded: true }
      }
    }
    const chain = await executeInterceptorChain(
      [{ registration: writer }, { registration: writer }],
      event,
      phase,
      payload,
      context
    )
    expect(observed).toEqual([
      { aliases: true, byte: 0 },
      { aliases: true, byte: 0 }
    ])
    expect(payload.bytes[0]).toBe(0)
    expect((chain.payload as typeof payload).bytes[0]).toBe(0)
  })
})

describe('interceptor snapshots', () => {
  const validator: McpInterceptorRegistration = {
    definition: { name: 'validator', type: 'validation', hooks: [{ events: [event], phase }] },
    handler: () => ({ valid: true })
  }
  const mutator: McpInterceptorRegistration = {
    definition: { name: 'mutator', type: 'mutation', hooks: [{ events: [event], phase }] },
    handler: ({ payload }) => ({ modified: true, payload })
  }

  test.each(['validator', 'mutator'])('isolates chain storage from an audit %s', async (kind) => {
    const registration = kind === 'validator' ? validator : mutator
    const payload = new Uint8Array(new SharedArrayBuffer(4))
    const writer: McpInterceptorRegistration = {
      ...registration,
      handler: ({ payload }) => {
        ;(payload as Uint8Array)[0] = 7
        return { valid: true, modified: true, payload }
      }
    }
    const chain = await executeInterceptorChain(
      [{ registration: writer, overrides: { mode: 'audit' } }],
      event,
      phase,
      payload,
      context
    )
    expect(payload[0]).toBe(0)
    expect((chain.payload as Uint8Array)[0]).toBe(0)
    expect(chain.audit).toMatchObject([{ status: 'failed' }])
  })

  test('delivers the payload snapshot that satisfied the schema', async () => {
    let reads = 0
    let delivered: unknown
    await invokeInterceptor(
      {
        ...validator,
        definition: { ...validator.definition, payloadSchema: { type: 'string' } },
        handler: ({ payload }) => {
          delivered = payload
          return { valid: true }
        }
      },
      {
        name: 'validator',
        event,
        phase,
        get payload() {
          return ++reads === 1 ? 'ok' : 0
        }
      },
      context
    )
    expect(delivered).toBe('ok')
    expect(reads).toBe(1)
  })

  test('rejects a hidden validator error before downstream execution', async () => {
    let deliveries = 0
    const denied: McpInterceptorRegistration = {
      ...validator,
      handler: () => Object.defineProperty({ valid: false }, 'severity', { value: 'error' })
    }
    const downstream: McpInterceptorRegistration = {
      ...sink,
      handler: () => {
        deliveries++
        return { recorded: true }
      }
    }
    await expect(
      executeInterceptorChain(
        [{ registration: denied }, { registration: downstream }, { registration: downstream }],
        event,
        phase,
        null,
        context
      )
    ).rejects.toMatchObject({ reason: 'Result invalid' })
    expect(deliveries).toBe(0)
  })

  test('rejects a validator that hides severity during snapshot capture', async () => {
    let deliveries = 0
    const result = {
      get valid() {
        Object.defineProperty(this, 'severity', { enumerable: false })
        return false
      },
      severity: 'error' as const
    }
    await expect(
      executeInterceptorChain(
        [
          { registration: { ...validator, handler: () => result } },
          { registration: { ...sink, handler: () => ({ recorded: ++deliveries > 0 }) } }
        ],
        event,
        phase,
        null,
        context
      )
    ).rejects.toMatchObject({ reason: 'Result invalid' })
    expect(deliveries).toBe(0)
  })

  test('rejects a message that deletes its path during snapshot capture', async () => {
    const message = {
      get message() {
        Reflect.deleteProperty(this, 'path')
        return 'invalid'
      },
      severity: 'warn' as const,
      path: '/item'
    }
    await expect(
      invokeInterceptor(
        { ...validator, handler: () => ({ valid: false, messages: [message] }) },
        { name: 'validator', event, phase, payload: null },
        context
      )
    ).rejects.toMatchObject({ reason: 'Result invalid' })
  })

  test('rejects message paths that would disappear from the snapshot', async () => {
    const message = Object.create({ path: 1 })
    Object.assign(message, { message: 'invalid', severity: 'warn' })
    await expect(
      invokeInterceptor(
        { ...validator, handler: () => ({ valid: false, messages: [message] }) },
        { name: 'validator', event, phase, payload: null },
        context
      )
    ).rejects.toMatchObject({ reason: 'Result invalid' })
  })

  test.each(['timeoutMs', 'payload'])(
    'rejects an invocation with hidden %s before calling its handler',
    async (field) => {
      const invocation = Object.defineProperty(
        { name: 'validator', event, phase, payload: null } as const,
        field,
        { value: 0, enumerable: false }
      )
      let calls = 0
      await expect(
        invokeInterceptor(
          { ...validator, handler: () => ({ valid: ++calls > 0 }) },
          invocation,
          context
        )
      ).rejects.toThrow(field)
      expect(calls).toBe(0)
    }
  )

  test('rejects hidden result metadata', async () => {
    const result = Object.defineProperty({ valid: true }, 'durationMs', { value: -1 })
    await expect(
      invokeInterceptor(
        { ...validator, handler: () => result },
        { name: 'validator', event, phase, payload: null },
        context
      )
    ).rejects.toMatchObject({ reason: 'Result invalid' })
  })

  test('emits the read-once message path that passed validation', async () => {
    let reads = 0
    const messages = [
      {
        message: 'invalid',
        severity: 'warn' as const,
        get path() {
          return ++reads === 1 ? '/item' : 0
        }
      }
    ]
    const result = await invokeInterceptor(
      {
        ...validator,
        handler: () => ({
          valid: false,
          messages: messages as Array<{
            message: string
            severity: 'warn'
            path: string
          }>
        })
      },
      { name: 'validator', event, phase, payload: null },
      context
    )
    expect(result).toMatchObject({ messages: [{ path: '/item' }] })
    expect(reads).toBe(1)
  })

  test('validates and delivers the same read-once metadata', async () => {
    let reads = 0
    const delivered: unknown[] = []
    await invokeInterceptor(
      {
        ...validator,
        handler: ({ context }) => {
          delivered.push(context?.timestamp)
          return { valid: true }
        }
      },
      {
        name: 'validator',
        event,
        phase,
        payload: null,
        context: {
          get timestamp() {
            return ++reads === 1 ? '2026-12-28T00:00:00Z' : 'invalid'
          }
        }
      },
      context
    )
    expect(delivered).toEqual(['2026-12-28T00:00:00Z'])
    expect(reads).toBe(1)
  })

  test('keeps the validated phase when the handler changes the snapshot', async () => {
    const invocation = { name: 'validator', event, phase, payload: null } as const
    const result = await invokeInterceptor(
      {
        ...validator,
        handler: (snapshot) => {
          snapshot.phase = 'response'
          return { valid: true }
        }
      },
      invocation,
      context
    )
    expect(result.phase).toBe('request')
  })

  test('rejects raw metadata prototypes before native cloning flattens them', async () => {
    class Metadata {
      [key: string]: unknown
      timestamp = '2026-12-28T00:00:00Z'
    }
    for (const metadata of [{ config: new Metadata() }, { context: new Metadata() }]) {
      await expect(
        invokeInterceptor(
          validator,
          { name: 'validator', event, phase, payload: null, ...metadata },
          context
        )
      ).rejects.toThrow('metadata is invalid')
    }
  })

  test('rejects shared storage in results before installing a mutation', async () => {
    const payload = new Uint8Array(new SharedArrayBuffer(4))
    const registration: McpInterceptorRegistration = {
      ...mutator,
      handler: () => ({ modified: true, payload })
    }
    await expect(
      invokeInterceptor(registration, { name: 'mutator', event, phase, payload: null }, context)
    ).rejects.toMatchObject({ reason: 'Result invalid' })
    const chain = await executeInterceptorChain(
      [{ registration, overrides: { failOpen: true } }],
      event,
      phase,
      'original',
      context
    )
    expect(chain.payload).toBe('original')
    expect(chain.audit).toMatchObject([{ status: 'failed' }])
  })
})
