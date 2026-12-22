import { describe, expect, mock, spyOn, test } from 'bun:test'
import { Elysia } from 'elysia'
import {
  getMcpInvocationContext,
  getMcpRegistry,
  MCP_FILES_EXTENSION_ID,
  MCP_FILES_REVISION,
  mcp,
  type DetailedTask,
  type McpFileContinuation,
  type McpFileUploadOptions,
  type TaskProvider
} from '../src/index.js'
import { modernRpc, rpc } from './helpers.js'

const capabilityKey = 'io.modelcontextprotocol/clientCapabilities'
const taskId = 'io.modelcontextprotocol/tasks'
const fixedClock = 1_800_000_000_000
const file = { id: 'in', mimeType: 'text/plain', size: 3 }
const schema = {
  type: 'object',
  properties: {
    file: {
      type: 'object',
      'x-mcp-file': { maxSize: 10 },
      properties: {
        id: { type: 'string' },
        mimeType: { type: 'string' },
        size: { type: 'integer', minimum: 0 },
        data: { type: 'string' }
      },
      required: ['id', 'mimeType', 'size']
    }
  },
  required: ['file']
}
const downloads = [
  {
    url: 'https://files.example.test/download',
    credentials: 'omit',
    mimeType: 'text/plain',
    size: 3
  }
]
const downloadResult = {
  content: [{ type: 'text' as const, text: 'Download ready' }],
  _meta: { [MCP_FILES_EXTENSION_ID]: { downloads } }
}

const approvalRequests = {
  approval: {
    method: 'elicitation/create' as const,
    params: {
      mode: 'form' as const,
      message: 'Approve file',
      requestedSchema: { type: 'object' as const, properties: {} }
    }
  }
}

function caps(
  settings: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  tasks = false
) {
  return {
    [capabilityKey]: {
      ...extra,
      extensions: { [MCP_FILES_EXTENSION_ID]: settings, ...(tasks && { [taskId]: {} }) }
    }
  }
}

function call(app: Elysia, params: Record<string, unknown> = {}, headers?: Record<string, string>) {
  return modernRpc(
    app,
    'tools/call',
    {
      name: 'read-file',
      arguments: { file },
      _meta: caps({ upload: {} }),
      ...params
    },
    headers
  )
}

function storage() {
  const states = new Map<string, McpFileContinuation>()
  const authorize = mock(() => true)
  const issue = mock<McpFileUploadOptions['provider']['issue']>((files, context) =>
    files.map(({ file }) => ({
      reference: 'verified-file',
      target: {
        fileId: file.id,
        url: 'https://files.example.test/upload',
        credentials: 'omit',
        expiresAt: new Date(context.expiresAt).toISOString()
      }
    }))
  )
  const confirm = mock<McpFileUploadOptions['provider']['confirm']>(() => ({ size: 3 }))
  const finalize = mock(() => {})
  const upload: McpFileUploadOptions = {
    provider: { authorize, issue, confirm, finalize },
    continuations: {
      save: (token, state) => {
        states.set(token, state)
      },
      read: (token) => states.get(token),
      consume: (token) => states.delete(token)
    }
  }
  return { upload, authorize, issue, confirm, finalize }
}

describe('Files draft on modern MCP', () => {
  test('advertises the exact opt-in and filters file schemas for legacy or incompatible clients', async () => {
    const app = new Elysia()
      .use(
        mcp({
          allowedRoutes: [],
          transport: { protocolVersions: ['2026-07-28', '2025-11-25'] },
          extensions: { files: { version: MCP_FILES_REVISION, maxInlineBytes: 3 } }
        })
      )
      .mcpTool('read-file', () => 'ok', { inputSchema: schema })
      .mcpTool('ordinary', () => 'ok')

    const discovery = await modernRpc(app, 'server/discover')
    expect(discovery.body.result.capabilities.extensions[MCP_FILES_EXTENSION_ID]).toEqual({
      maxInlineBytes: 3
    })
    const supported = await modernRpc(app, 'tools/list', { _meta: caps({}) })
    expect(supported.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      'read-file',
      'ordinary'
    ])
    for (const params of [{}, { _meta: caps({ revision: 'future' }) }]) {
      const result = await modernRpc(app, 'tools/list', params)
      expect(result.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
        'ordinary'
      ])
    }
    const classic = await rpc(app, 'tools/list')
    expect(classic.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      'ordinary'
    ])
  })

  test('requires modern configuration even with duplicate legacy versions', () => {
    expect(() =>
      mcp({
        transport: { protocolVersions: ['2025-11-25', '2025-11-25'] },
        extensions: { files: {} }
      })
    ).toThrow('Files require MCP 2026-07-28')
  })

  test('leaves room for base64 data and its minimum modern request envelope', async () => {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'a',
        arguments: { id: 'a', mimeType: 'a/b', size: 4, data: 'YWJjZA==' },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          [capabilityKey]: {}
        }
      }
    })
    const minimum = Buffer.byteLength(body)
    for (const maxRequestBytes of [8, minimum - 1]) {
      expect(() => mcp({ extensions: { files: { maxInlineBytes: 4, maxRequestBytes } } })).toThrow(
        'must fit the base64 inline limit'
      )
    }
    const app = new Elysia()
      .use(mcp({ extensions: { files: { maxInlineBytes: 4, maxRequestBytes: minimum } } }))
      .mcpTool('a', () => 'received', { inputSchema: schema.properties.file })
    const response = await app.handle(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
          'mcp-method': 'tools/call',
          'mcp-name': 'a'
        },
        body
      })
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      result: { content: [{ type: 'text', text: 'received' }] }
    })
  })

  test('limits encoded request bytes while a chunked body is still arriving', async () => {
    const app = new Elysia().use(mcp({ extensions: { files: { maxRequestBytes: 7 } } }))
    const cancel = mock(() => {})
    const chunks = ['["é', 'éé', 'unexpected']
    const pull = mock((controller: ReadableStreamDefaultController<Uint8Array>) => {
      controller.enqueue(new TextEncoder().encode(chunks.shift()))
    })
    const response = await app.handle(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': '1' },
        body: new ReadableStream({ pull, cancel }, { highWaterMark: 0 })
      })
    )
    expect(response.status).toBe(413)
    expect(pull).toHaveBeenCalledTimes(2)
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  test('validates inline bytes and calls the Elysia route with its local hook', async () => {
    const beforeHandle = mock(() => {})
    const app = new Elysia()
      .use(
        mcp({
          inputMode: 'flatten',
          extensions: { files: { maxInlineBytes: 3 } }
        })
      )
      .post(
        '/read-file',
        ({ request }) => ({
          body: new TextDecoder().decode(
            getMcpInvocationContext(request)?.files?.inline.get(file.id)
          )
        }),
        {
          beforeHandle,
          mcp: { name: 'read-file', inputSchema: schema }
        }
      )
    const valid = await call(app, { arguments: { file: { ...file, data: 'YWJj' } }, _meta: {} })
    expect(valid.body.result.structuredContent).toEqual({ body: 'abc' })
    for (const input of [
      { ...file, data: '%%%%' },
      { ...file, data: null },
      { ...file, size: 4, data: 'YWJjZA==' }
    ]) {
      const bad = await call(app, { arguments: { file: input } })
      expect(bad.body.result.isError).toBeTrue()
    }
    expect(beforeHandle).toHaveBeenCalledTimes(1)
  })

  test('validates overlapping file schema branches and accepts a zero-byte input', async () => {
    const provider = storage()
    const inspected = mock(() => ({ mimeType: 'text/plain' }))
    const fileSchema = schema.properties.file
    const app = new Elysia()
      .use(
        mcp({
          extensions: {
            files: { upload: provider.upload, maxInlineBytes: 3, inspectInline: inspected }
          }
        })
      )
      .mcpTool(
        'read-file',
        (_args, context) => String(context.files?.inline.get(file.id)?.length),
        {
          inputSchema: {
            ...schema,
            properties: {
              file: {
                anyOf: [
                  fileSchema,
                  { ...fileSchema, 'x-mcp-file': { accept: ['text/plain'], maxSize: 3 } }
                ]
              }
            }
          }
        }
      )
    const empty = await call(app, { arguments: { file: { ...file, size: 0 } }, _meta: {} })
    expect(empty.body.result.content).toEqual([{ type: 'text', text: '0' }])
    expect(provider.issue).not.toHaveBeenCalled()
    expect(inspected).not.toHaveBeenCalled()
    const inline = await call(app, { arguments: { file: { ...file, data: 'YWJj' } }, _meta: {} })
    expect(inline.body.result.content).toEqual([{ type: 'text', text: '3' }])
    expect(inspected).toHaveBeenCalledTimes(1)
  })

  test('discovers and validates files from contains and triggered dependent schemas', async () => {
    const marker = schema.properties.file
    const app = new Elysia()
      .use(mcp({ allowedRoutes: [], extensions: { files: { maxInlineBytes: 3 } } }))
      .mcpTool(
        'read-file',
        (_args, context) =>
          Array.from(context.files?.inline.keys() ?? [])
            .sort()
            .join(','),
        {
          inputSchema: {
            type: 'object',
            properties: {
              entries: { type: 'array', contains: marker },
              includeFile: { type: 'boolean' }
            },
            dependentSchemas: { includeFile: { properties: { file: marker } } }
          }
        }
      )
    const hidden = await modernRpc(app, 'tools/list')
    expect(hidden.body.result.tools).toEqual([])
    const visible = await modernRpc(app, 'tools/list', { _meta: caps({}) })
    expect(visible.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      'read-file'
    ])

    const entries = ['caption', { ...file, id: 'array', data: 'YWJj' }]
    const dependent = { ...file, id: 'dependent', size: 0 }
    const both = await call(app, {
      arguments: { entries, includeFile: false, file: dependent },
      _meta: {}
    })
    expect(both.body.result.content).toEqual([{ type: 'text', text: 'array,dependent' }])
    const arrayOnly = await call(app, { arguments: { entries, file: dependent }, _meta: {} })
    expect(arrayOnly.body.result.content).toEqual([{ type: 'text', text: 'array' }])
    const invalid = await call(app, {
      arguments: { entries: [{ ...file, data: '%%%%' }] },
      _meta: {}
    })
    expect(invalid.body.result.isError).toBeTrue()
  })

  test('collects only unevaluated properties and items', async () => {
    const marker = schema.properties.file
    const app = new Elysia().use(mcp({ allowedRoutes: [], extensions: { files: {} } })).mcpTool(
      'read-file',
      (_args, context) =>
        Array.from(context.files?.inline.keys() ?? [])
          .sort()
          .join(','),
      {
        inputSchema: {
          type: 'object',
          allOf: [{ properties: { label: { type: 'string' } } }],
          properties: {
            entries: {
              type: 'array',
              allOf: [{ prefixItems: [{ type: 'number' }] }],
              contains: { type: 'string' },
              unevaluatedItems: {
                ...marker,
                properties: { ...marker.properties, id: { const: 'in' } }
              }
            }
          },
          unevaluatedProperties: marker
        }
      }
    )
    const hidden = await modernRpc(app, 'tools/list')
    expect(hidden.body.result.tools).toEqual([])
    const empty = { ...file, size: 0 }
    const result = await call(app, {
      arguments: {
        label: 'caption',
        entries: [1, 'caption', empty],
        extra: { ...empty, id: 'extra' }
      }
    })
    expect(result.body.result.content).toEqual([{ type: 'text', text: 'extra,in' }])
    const invalid = await call(app, {
      arguments: { entries: [1, 'caption', { ...empty, id: 'other' }] }
    })
    expect(invalid.body.result.isError).toBeTrue()
  })

  test('discards annotations from an array branch with invalid unevaluated items', async () => {
    const marker = schema.properties.file
    const app = new Elysia()
      .use(mcp({ extensions: { files: {} } }))
      .mcpTool(
        'read-file',
        (_args, context) => [...(context.files?.inline.keys() ?? [])].join(','),
        {
          inputSchema: {
            type: 'object',
            properties: { file: marker },
            anyOf: [
              {
                properties: {
                  ignored: marker,
                  entries: { type: 'array', contains: { type: 'string' }, unevaluatedItems: marker }
                }
              },
              { properties: { entries: { type: 'array', items: { type: ['string', 'number'] } } } }
            ]
          }
        }
      )
    const empty = { ...file, size: 0 }
    const result = await call(app, {
      arguments: { file: empty, ignored: { ...empty, id: 'ignored' }, entries: ['caption', 42] }
    })
    expect(result.body.result.content).toEqual([{ type: 'text', text: 'in' }])
  })

  test('validates the conditional arm selected after checking unevaluated items', async () => {
    const app = new Elysia()
      .use(mcp({ extensions: { files: {} } }))
      .mcpTool('read-file', () => 'accepted', {
        inputSchema: {
          type: 'object',
          properties: { file: schema.properties.file },
          if: {
            properties: {
              entries: {
                type: 'array',
                contains: { type: 'string' },
                unevaluatedItems: { type: 'object' }
              }
            }
          },
          then: {},
          else: { required: ['approved'] }
        }
      })
    const args = { file: { ...file, size: 0 }, entries: ['caption', 42] }
    const invalid = await call(app, { arguments: args })
    expect(invalid.body.result.isError).toBeTrue()
    const valid = await call(app, { arguments: { ...args, approved: true } })
    expect(valid.body.result.content).toEqual([{ type: 'text', text: 'accepted' }])
  })

  test('discovers and prepares file arguments in a schema dependency', async () => {
    const app = new Elysia()
      .use(mcp({ extensions: { files: {} } }))
      .mcpTool(
        'read-file',
        (_args, context) => [...(context.files?.inline.keys() ?? [])].join(','),
        {
          inputSchema: {
            type: 'object',
            properties: { includeFile: { type: 'boolean' } },
            dependencies: { includeFile: schema }
          }
        }
      )
    const hidden = await modernRpc(app, 'tools/list', {})
    expect(hidden.body.result.tools).toEqual([])
    const listed = await modernRpc(app, 'tools/list', { _meta: caps({}) })
    expect(listed.body.result.tools).toHaveLength(1)
    const supplied = await call(app, {
      arguments: { includeFile: true, file: { ...file, size: 0 } }
    })
    expect(supplied.body.result.content).toEqual([{ type: 'text', text: 'in' }])
  })

  test('accounts for zero-minimum contains before selecting a file or string branch', async () => {
    for (const keyword of ['anyOf', 'oneOf']) {
      const app = new Elysia()
        .use(mcp({ extensions: { files: {} } }))
        .mcpTool(
          'read-file',
          (_args, context) => [...(context.files?.inline.keys() ?? [])].join(','),
          {
            inputSchema: {
              type: 'object',
              properties: {
                entry: {
                  [keyword]: [
                    {
                      type: 'array',
                      contains: schema.properties.file,
                      minContains: 0,
                      unevaluatedItems: false
                    },
                    { type: 'string' }
                  ]
                }
              },
              required: ['entry'],
              additionalProperties: false
            }
          }
        )
      const supplied = { ...file, size: 0 }
      const matched = await call(app, { arguments: { entry: [supplied] } })
      expect(matched.body.result.content).toEqual([{ type: 'text', text: 'in' }])
      const empty = await call(app, { arguments: { entry: [] } })
      expect(empty.body.result.content).toEqual([{ type: 'text', text: '' }])
      const text = await call(app, { arguments: { entry: 'caption' } })
      expect(text.body.result.content).toEqual([{ type: 'text', text: '' }])
      const unmatched = await call(app, { arguments: { entry: [supplied, 42] } })
      expect(unmatched.body.result.isError).toBeTrue()
      const extra = await call(app, { arguments: { entry: [], extra: true } })
      expect(extra.body.result.isError).toBeTrue()
    }
  })

  test('rejects an unproductive reference cycle in file argument validation', async () => {
    const inputSchema = {
      ...schema,
      properties: {
        ...schema.properties,
        entries: {
          type: 'array',
          contains: { type: 'string' },
          unevaluatedItems: false
        }
      }
    }
    const handler = mock(() => 'unexpected')
    const app = new Elysia()
      .use(mcp({ extensions: { files: {} } }))
      .mcpTool('acyclic-file', () => 'accepted', { inputSchema })
      .mcpTool('read-file', handler, { inputSchema: { ...inputSchema, $ref: '#' } })
    const args = { file: { ...file, size: 0 }, entries: ['note'] }
    const acyclic = await call(app, { name: 'acyclic-file', arguments: args })
    expect(acyclic.body.result.content).toEqual([{ type: 'text', text: 'accepted' }])
    const cyclic = await call(app, { arguments: args })
    expect(cyclic.body.result.isError).toBeTrue()
    expect(handler).not.toHaveBeenCalled()
  })

  test('matches branches using their resource and ignores annotations under not', async () => {
    const marker = schema.properties.file
    const app = new Elysia()
      .use(mcp({ extensions: { files: {} } }))
      .mcpTool(
        'read-file',
        (_args, context) => [...(context.files?.inline.keys() ?? [])].join(','),
        {
          inputSchema: {
            type: 'object',
            properties: { template: { const: 'file' } },
            anyOf: [
              { properties: { kind: { $ref: '#/properties/template' }, value: marker } },
              { properties: { kind: { const: 'text' }, value: { type: 'string' } } }
            ],
            not: { properties: { forbidden: { 'x-mcp-file': {} } }, required: ['forbidden'] }
          }
        }
      )
    const text = await call(app, { arguments: { kind: 'text', value: 'ordinary' } })
    expect(text.body.result.content).toEqual([{ type: 'text', text: '' }])
    const annotated = await call(app, { arguments: { kind: 'file', value: { ...file, size: 0 } } })
    expect(annotated.body.result.content).toEqual([{ type: 'text', text: 'in' }])
    const forbidden = await call(app, {
      arguments: { kind: 'text', value: 'ordinary', forbidden: 0 }
    })
    expect(forbidden.body.result.isError).toBeTrue()
  })

  test('resolves a recursive dynamic reference in the outer resource', async () => {
    const app = new Elysia()
      .use(mcp({ extensions: { files: {} } }))
      .mcpTool(
        'read-file',
        (_args, context) => [...(context.files?.inline.keys() ?? [])].join(','),
        {
          inputSchema: {
            type: 'object',
            properties: { tree: { $ref: '#/$defs/strict' } },
            $defs: {
              base: {
                $id: 'https://schemas.example.test/base',
                $dynamicAnchor: 'node',
                type: 'object',
                properties: { child: { anyOf: [{ $dynamicRef: '#node' }, { type: 'string' }] } }
              },
              strict: {
                $id: 'https://schemas.example.test/strict',
                $dynamicAnchor: 'node',
                $ref: 'base',
                properties: { file: schema.properties.file }
              }
            }
          }
        }
      )
    const result = await call(app, {
      arguments: { tree: { child: { file: { ...file, size: 0 } } } }
    })
    expect(result.body.result.content).toEqual([{ type: 'text', text: 'in' }])
  })

  test('publishes the required FileInput shape for an annotated schema', async () => {
    const handler = mock(() => 'ran')
    const app = new Elysia().use(mcp({ extensions: { files: {} } })).mcpTool('read-file', handler, {
      inputSchema: { type: 'object', properties: { file: { 'x-mcp-file': {} } } }
    })
    const listed = await modernRpc(app, 'tools/list', { _meta: caps({}) })
    expect(listed.body.result.tools[0].inputSchema.properties.file.allOf).toEqual([
      expect.objectContaining({ type: 'object', required: ['id', 'mimeType', 'size'] })
    ])
    const invalid = await call(app, { arguments: { file: { id: 'in', size: 0 } } })
    expect(invalid.body.result.isError).toBeTrue()
    expect(handler).not.toHaveBeenCalled()
    const valid = await call(app, { arguments: { file: { ...file, size: 0 } } })
    expect(valid.body.result.content).toEqual([{ type: 'text', text: 'ran' }])
  })

  test('resolves marked files across embedded resources and dictionary schemas', async () => {
    const marker = { type: 'object', 'x-mcp-file': {} }
    const app = new Elysia()
      .use(mcp({ extensions: { files: { maxInlineBytes: 9 } } }))
      .mcpTool(
        'read-file',
        (_args, context) => [...(context.files?.inline.keys() ?? [])].sort().join(','),
        {
          inputSchema: {
            type: 'object',
            properties: {
              local: {
                $id: 'https://schemas.example.test/embedded-files',
                $defs: { File: marker },
                type: 'object',
                properties: { nested: { $ref: '#/$defs/File' } }
              },
              external: { $ref: 'https://schemas.example.test/embedded-files#/$defs/File' },
              dictionary: {
                type: 'object',
                patternProperties: { '^primary_': marker },
                additionalProperties: marker
              }
            }
          }
        }
      )
    const hidden = await modernRpc(app, 'tools/list', {})
    expect(hidden.body.result.tools).toEqual([])
    const listed = await modernRpc(app, 'tools/list', { _meta: caps({}) })
    expect(listed.body.result.tools).toHaveLength(1)

    const argumentsWithFiles = {
      local: { nested: { ...file, id: 'embedded', data: 'YWJj' } },
      external: { ...file, id: 'absolute', data: 'YWJj' },
      dictionary: {
        primary_read: { ...file, id: 'pattern', data: 'YWJj' },
        other: { ...file, id: 'dictionary', size: 0 }
      }
    }
    const valid = await call(app, { arguments: argumentsWithFiles, _meta: {} })
    expect(valid.body.result.content).toEqual([
      { type: 'text', text: 'absolute,dictionary,embedded,pattern' }
    ])
    argumentsWithFiles.dictionary.primary_read.data = 'bad!'
    const invalid = await call(app, { arguments: argumentsWithFiles, _meta: {} })
    expect(invalid.body.result.isError).toBeTrue()
  })

  test('verifies file extensions against inspected inline and staged bytes', async () => {
    const provider = storage()
    const inspectInline = mock(() => ({ extension: '.txt' }))
    const handler = mock(() => 'ran')
    const marked = schema.properties.file
    const app = new Elysia()
      .use(
        mcp({
          extensions: { files: { upload: provider.upload, maxInlineBytes: 3, inspectInline } }
        })
      )
      .mcpTool('read-file', handler, {
        inputSchema: {
          ...schema,
          properties: { file: { ...marked, 'x-mcp-file': { accept: ['.pdf'] } } }
        }
      })
    const digest = {
      algorithm: 'sha-256' as const,
      value: 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0'
    }
    const named = { ...file, name: 'upload.pdf', digest }
    const noncanonical = await call(app, {
      arguments: {
        file: { ...named, digest: { ...digest, value: digest.value.slice(0, -1) + '1' } }
      }
    })
    expect(noncanonical.body.result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'Invalid file tool arguments' }]
    })
    const inline = await call(app, { arguments: { file: { ...named, data: 'YWJj' } } })
    expect(inline.body.result.isError).toBeTrue()

    const initial = await call(app, { arguments: { file: named } })
    const requestState = initial.body.result.requestState
    provider.confirm.mockReturnValueOnce({ size: 3, extension: '.txt', digest })
    const rejected = await call(app, { arguments: { file: named }, requestState })
    expect(rejected.body.result.isError).toBeTrue()
    expect(handler).not.toHaveBeenCalled()
    provider.confirm.mockReturnValueOnce({ size: 3, extension: '.pdf' })
    const missingDigest = await call(app, { arguments: { file: named }, requestState })
    expect(missingDigest.body.result.isError).toBeTrue()
    provider.confirm.mockReturnValueOnce({ size: 3, extension: '.pdf', digest })
    const accepted = await call(app, { arguments: { file: named }, requestState })
    expect(accepted.body.result.content).toEqual([{ type: 'text', text: 'ran' }])
  })

  test('rejects a method override header on a target routed to the MCP application', async () => {
    const provider = storage()
    provider.issue.mockImplementationOnce((files, context) =>
      files.map(({ file }) => ({
        reference: 'verified-file',
        target: {
          fileId: file.id,
          path: '/upload/file',
          credentials: 'omit',
          expiresAt: new Date(context.expiresAt).toISOString(),
          headers: { 'X-HTTP-Method-Override': 'DELETE' }
        }
      }))
    )
    const handler = mock(() => 'ran')
    const app = new Elysia()
      .use(mcp({ extensions: { files: { upload: provider.upload } } }))
      .mcpTool('read-file', handler, { inputSchema: schema })
    const response = await call(app)
    expect(response.body.result.isError).toBeTrue()
    expect(response.body.result._meta?.[MCP_FILES_EXTENSION_ID]).toBeUndefined()
    expect(handler).not.toHaveBeenCalled()
  })

  test('authorizes targets and binds continuations to the original principal and request', async () => {
    const clock = spyOn(Date, 'now').mockReturnValue(fixedClock)
    try {
      const provider = storage()
      const handler = mock(() => 'ran')
      const auth = {
        resource: 'http://localhost/mcp',
        authorizationServers: ['https://auth.example.test'],
        verifyAccessToken: (token: string) => ({
          tokenType: 'access_token' as const,
          issuer: 'https://auth.example.test',
          audience: 'http://localhost/mcp',
          subject: token,
          scopes: [],
          expiresAt: 1_900_000_000
        })
      }
      const app = new Elysia()
        .use(mcp({ extensions: { files: { upload: provider.upload }, auth } }))
        .mcpTool('read-file', handler, { inputSchema: schema })
      const headers = { authorization: 'Bearer alice' }
      const initial = await call(app, {}, headers)
      expect(initial.body.result).toMatchObject({
        resultType: 'input_required',
        requestState: expect.any(String),
        _meta: { [MCP_FILES_EXTENSION_ID]: { uploads: [{ fileId: 'in' }] } }
      })
      expect(initial.body.result).not.toHaveProperty('inputRequests')
      expect(initial.body.result).not.toHaveProperty('uploads')
      expect(handler).not.toHaveBeenCalled()
      const requestState = initial.body.result.requestState
      const wrong = await call(app, { requestState }, { authorization: 'Bearer bob' })
      const changed = await call(
        app,
        { requestState, arguments: { file: { ...file, size: 4 } } },
        headers
      )
      const capabilityChanged = await call(
        app,
        { requestState, _meta: caps({ upload: {}, download: {} }) },
        headers
      )
      expect([wrong, changed, capabilityChanged].map((reply) => reply.body.error.code)).toEqual([
        -32602, -32602, -32602
      ])
      expect(provider.confirm).not.toHaveBeenCalled()
      const outcomes = await Promise.all([
        call(app, { requestState }, headers),
        call(app, { requestState }, headers)
      ])
      expect(
        outcomes.map(({ body }) => body.result?.resultType ?? body.error?.code).sort()
      ).toEqual([-32602, 'complete'])
      expect(handler).toHaveBeenCalledTimes(1)
      expect(provider.finalize).toHaveBeenCalledTimes(1)
      const second = await call(app, {}, headers)
      clock.mockReturnValue(fixedClock + 5 * 60_000)
      const expired = await call(app, { requestState: second.body.result.requestState }, headers)
      expect(expired.body.error.code).toBe(-32602)
    } finally {
      clock.mockRestore()
    }
  })

  test('does not return targets or state that expired while saving a continuation', async () => {
    const clock = spyOn(Date, 'now').mockReturnValue(fixedClock)
    try {
      for (const phase of ['target', 'upload', 'input'] as const) {
        clock.mockReturnValue(fixedClock)
        const { upload, issue } = storage()
        upload.ttlMs = 1000
        if (phase === 'target') {
          const originalIssue = issue.getMockImplementation()!
          issue.mockImplementation(async (files, context) =>
            (await originalIssue(files, context)).map(({ reference, target }) => ({
              reference,
              target: { ...target, expiresAt: new Date(fixedClock + 500).toISOString() }
            }))
          )
        }
        const save = upload.continuations.save
        upload.continuations.save = async (token, state) => {
          await save(token, state)
          if (state.phase === 'input' || phase !== 'input') {
            clock.mockReturnValue(fixedClock + (phase === 'target' ? 500 : 1000))
          }
        }
        const app = new Elysia()
          .use(mcp({ extensions: { files: { upload } } }))
          .mcpTool(
            'read-file',
            () => ({ resultType: 'input_required' as const, requestState: 'state' }),
            {
              inputSchema: schema
            }
          )
        const first = await call(app)
        const result =
          phase === 'input'
            ? await call(app, { requestState: first.body.result.requestState })
            : first
        expect(result.body.result.isError).toBeTrue()
        expect(result.body.result).not.toHaveProperty('requestState')
      }
    } finally {
      clock.mockRestore()
    }
  })

  test('checks negotiation, authorization and storage before dispatching', async () => {
    const provider = storage()
    const handler = mock(() => 'ran')
    const app = new Elysia()
      .use(mcp({ extensions: { files: { upload: provider.upload } } }))
      .mcpTool('read-file', handler, { inputSchema: schema })
    const missing = await call(app, { _meta: {} })
    expect(missing.body.error).toMatchObject({ code: -32021 })
    expect(provider.issue).not.toHaveBeenCalled()

    provider.authorize.mockReturnValueOnce(false)
    expect((await call(app)).body.result.isError).toBeTrue()
    expect(provider.issue).not.toHaveBeenCalled()
    const first = await call(app)
    provider.confirm.mockImplementationOnce(() => {
      throw new Error('private target credential')
    })
    const bad = await call(app, { requestState: first.body.result.requestState })
    expect(bad.body.result.isError).toBeTrue()
    expect(JSON.stringify(bad.body)).not.toContain('private target credential')
    expect(handler).not.toHaveBeenCalled()
  })

  test('reports continuation save failures as sanitized protocol errors', async () => {
    const clock = spyOn(Date, 'now').mockReturnValue(fixedClock)
    try {
      const { upload } = storage()
      upload.continuations.save = () => {
        throw new Error('private storage credential')
      }
      const handler = mock(() => 'ran')
      const app = new Elysia()
        .use(mcp({ extensions: { files: { upload } } }))
        .mcpTool('read-file', handler, { inputSchema: schema })
      const response = await call(app)
      expect(response.status).toBe(500)
      expect(response.body.error).toMatchObject({
        code: -32603,
        message: 'File continuation storage is unavailable'
      })
      expect(JSON.stringify(response.body)).not.toContain('private storage credential')
      expect(handler).not.toHaveBeenCalled()
    } finally {
      clock.mockRestore()
    }
  })

  test('carries confirmed uploads through a later input-required round trip', async () => {
    const provider = storage()
    const app = new Elysia()
      .use(
        mcp({
          core: { continuation: { signingKey: '0123456789abcdef0123456789abcdef' } },
          extensions: { files: { upload: provider.upload } }
        })
      )
      .mcpTool(
        'read-file',
        (_args, context) => {
          if (context.requestState === undefined) {
            return {
              resultType: 'input_required' as const,
              requestState: 'handler-state',
              inputRequests: approvalRequests,
              _meta: downloadResult._meta
            }
          }
          return {
            state: context.requestState,
            file: context.files?.uploads.get(file.id),
            answer: context.inputResponses?.approval
          }
        },
        { inputSchema: schema }
      )
    const _meta = caps({ upload: {} }, { elicitation: {} })
    const first = await call(app, { _meta })
    const uploaded = await call(app, { requestState: first.body.result.requestState, _meta })
    expect(uploaded.body.result.resultType).toBe('input_required')
    expect(uploaded.body.result.requestState).toMatch(/^mcp-file\./u)
    expect(uploaded.body.result._meta).not.toHaveProperty(MCP_FILES_EXTENSION_ID)
    const complete = await call(app, {
      requestState: uploaded.body.result.requestState,
      inputResponses: { approval: { action: 'accept', content: {} } },
      _meta
    })
    expect(complete.body.result.structuredContent).toEqual({
      state: 'handler-state',
      file: 'verified-file',
      answer: { action: 'accept', content: {} }
    })
    expect(provider.confirm).toHaveBeenCalledTimes(1)
    expect(provider.finalize).toHaveBeenCalledTimes(1)
    const replay = await call(app, { requestState: uploaded.body.result.requestState })
    expect(replay.body.error.code).toBe(-32602)
  })

  test('does not store a replacement continuation when the client cannot supply input', async () => {
    const { upload } = storage()
    const save = mock(upload.continuations.save)
    upload.continuations.save = save
    const app = new Elysia().use(mcp({ extensions: { files: { upload } } })).mcpTool(
      'read-file',
      () => ({
        resultType: 'input_required' as const,
        requestState: 'handler-state',
        inputRequests: approvalRequests
      }),
      { inputSchema: schema }
    )
    const initial = await call(app)
    const result = await call(app, { requestState: initial.body.result.requestState })
    expect(result.body.error.code).toBe(-32021)
    expect(save).toHaveBeenCalledTimes(1)
  })

  test('rejects download-only tool registration without Files', () => {
    const explicit = new Elysia()
      .use(mcp())
      .mcpTool('download-explicit', () => downloadResult, { fileDownloads: 'required' })
    const route = new Elysia().use(mcp()).get('/download-route', () => downloadResult, {
      mcp: { name: 'download-route', fileDownloads: 'required' }
    })
    expect(() => getMcpRegistry(explicit)).toThrow(/download-explicit.*Files/)
    expect(() => getMcpRegistry(route)).toThrow(/download-route.*Files/)
  })

  test('rejects a download target at expiration and accepts it before expiration', async () => {
    const clock = spyOn(Date, 'now').mockReturnValue(fixedClock)
    try {
      const target = { ...downloads[0]!, expiresAt: new Date(fixedClock + 1).toISOString() }
      const app = new Elysia().use(mcp({ extensions: { files: {} } })).mcpTool('read-file', () => ({
        ...downloadResult,
        _meta: { [MCP_FILES_EXTENSION_ID]: { downloads: [target] } }
      }))
      const params = { arguments: {}, _meta: caps({ download: {} }) }
      const ready = await call(app, params)
      expect(ready.body.result._meta[MCP_FILES_EXTENSION_ID].downloads).toEqual([target])
      clock.mockReturnValue(fixedClock + 1)
      const expired = await call(app, params)
      expect(expired.body.result.isError).toBeTrue()
      expect(expired.body.result._meta?.[MCP_FILES_EXTENSION_ID]).toBeUndefined()
    } finally {
      clock.mockRestore()
    }
  })

  test('rejects download-only calls before dispatch when download was not declared', async () => {
    const handler = mock(() => downloadResult)
    const app = new Elysia()
      .use(mcp({ extensions: { files: {} } }))
      .mcpTool('read-file', handler, { fileDownloads: 'required' })
    const blocked = await call(app, { arguments: {}, _meta: caps({}) })
    expect(blocked.body.error).toMatchObject({
      code: -32021,
      data: { requiredCapabilities: { extensions: { [MCP_FILES_EXTENSION_ID]: { download: {} } } } }
    })
    expect(handler).not.toHaveBeenCalled()
    const allowed = await call(app, { arguments: {}, _meta: caps({ download: {} }) })
    expect(allowed.body.result._meta[MCP_FILES_EXTENSION_ID]).toEqual({ downloads })
  })

  test('creates Tasks after upload and gates download metadata by the original call', async () => {
    const provider = storage()
    const records = new Map<string, DetailedTask>()
    const create: TaskProvider['create'] = async ({ execution }, _owner, scheduler) => {
      expect(execution.fileTransfers).toEqual({
        download: records.size === 0,
        uploads: { in: 'verified-file' },
        handlerState: 'approved-state'
      })
      expect(execution.params).not.toHaveProperty('requestState')
      const record: DetailedTask = {
        taskId: String(records.size + 1),
        status: 'completed',
        createdAt: '2026-11-30T00:00:00.000Z',
        lastUpdatedAt: '2026-11-30T00:00:00.000Z',
        ttlMs: 1000,
        result: await scheduler.invoke()
      }
      records.set(record.taskId, record)
      return record
    }
    const tasks: TaskProvider = {
      create,
      get: async (id) => records.get(id),
      cancel: async () => false,
      update: async () => false,
      requestInput: async () => false
    }
    const app = new Elysia()
      .use(mcp({ extensions: { tasks: { provider: tasks }, files: { upload: provider.upload } } }))
      .mcpTool('read-file', () => downloadResult, {
        inputSchema: schema,
        taskExecution: 'required',
        beforeTask: (_args, context) =>
          context.requestState === undefined
            ? { resultType: 'input_required' as const, requestState: 'approved-state' }
            : undefined
      })
    for (const download of [true, false]) {
      const _meta = caps({ upload: {}, ...(download && { download: {} }) }, {}, true)
      const first = await call(app, { _meta })
      expect(records.size).toBe(download ? 0 : 1)
      const preflight = await call(app, { _meta, requestState: first.body.result.requestState })
      expect(preflight.body.result.resultType).toBe('input_required')
      const started = await call(app, { _meta, requestState: preflight.body.result.requestState })
      expect(started.body.result.resultType).toBe('task')
      const retrieved = await modernRpc(app, 'tasks/get', {
        taskId: started.body.result.taskId,
        _meta: caps({ download: {} }, {}, true)
      })
      expect(retrieved.body.result.status).toBe('completed')
      expect(retrieved.body.result.result._meta?.[MCP_FILES_EXTENSION_ID]).toEqual(
        download ? { downloads } : undefined
      )
    }
  })
})
