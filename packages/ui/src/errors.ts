export class McpUiError extends Error {
  readonly code: string
  constructor(message: string, code = 'mcp-ui-error') {
    super(message)
    this.name = new.target.name
    this.code = code
  }
}

/** The bridge app is not connected yet (or never connected). */
export class McpUiConnectionError extends McpUiError {
  constructor(message = 'MCP host app is not connected') {
    super(message, 'not-connected')
  }
}

/** The manifest transport for an entity verb cannot be served by this client. */
export class McpUiTransportError extends McpUiError {
  readonly entity?: string
  readonly verb?: string
  constructor(message: string, opts: { entity?: string; verb?: string } = {}) {
    super(message, 'transport-unsupported')
    this.entity = opts.entity
    this.verb = opts.verb
  }
}
