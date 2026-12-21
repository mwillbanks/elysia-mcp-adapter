export const MCP_ACTION_METADATA_ID = 'io.modelcontextprotocol/action-metadata' as const
export const MCP_TRUST_ANNOTATIONS_ID = 'io.modelcontextprotocol/trust-annotations' as const
export const MCP_TOOL_ANNOTATIONS_REVISION = 'fecace78a9552f70ba735d750fc3c4b190e20429' as const

export const MCP_DATA_LABELS_ID = 'io.modelcontextprotocol/data-labels' as const
export const MCP_PRIMITIVE_ANNOTATIONS_ID = 'io.modelcontextprotocol/primitive-annotations' as const

export interface McpAnnotationSchemes {
  schemes: readonly string[]
}

export interface McpPrimitiveAnnotations extends McpAnnotationSchemes {
  tools?: Record<string, Record<string, unknown>>
  resources?: Record<string, Record<string, unknown>>
  resourceTemplates?: Record<string, Record<string, unknown>>
  prompts?: Record<string, Record<string, unknown>>
}

export interface McpActionMetadata {
  inputMetadata?: { destination?: string; sensitivity?: string }
  returnMetadata?: { source?: string; sensitivity?: string }
  outcome?: 'benign' | 'consequential' | 'irreversible'
  requiresReview?: boolean
}

export interface McpTrustEvidenceReference {
  type: string
  digest: string
  canonicalization: string
  schema?: string
  ref?: string
}

export interface McpTrustAnnotations {
  sensitive?: boolean
  untrusted?: boolean
  evidenceRef?: McpTrustEvidenceReference
}
