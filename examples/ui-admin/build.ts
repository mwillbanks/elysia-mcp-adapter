import { fileURLToPath } from 'node:url'
import { buildMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/build'
import def from './def.js'

// Required when components are present: defModule lets entries import widget
// components from their own modules (imports intact) instead of embedding source.
const { outputs, warnings } = await buildMcpApp(def, {
  outdir: fileURLToPath(new URL('./dist/mcp-ui', import.meta.url)),
  defModule: fileURLToPath(new URL('./def.tsx', import.meta.url))
})
for (const warning of warnings) console.warn(warning)
console.log(`Built ${outputs.length} MCP UI surface(s): ${outputs.join(', ')}`)
