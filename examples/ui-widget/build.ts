import { fileURLToPath } from 'node:url'
import { buildMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/build'
import def from './def.js'

// Required with components: defModule bundles the component from its own module.
// fallow-ignore-start code-duplication -- standalone examples mirror ui-admin intentionally
const { outputs, warnings } = await buildMcpApp(def, {
  outdir: fileURLToPath(new URL('./dist/mcp-ui', import.meta.url)),
  defModule: fileURLToPath(new URL('./def.tsx', import.meta.url))
})
for (const warning of warnings) console.warn(warning)
console.log(`Built ${outputs.length} MCP UI surface(s): ${outputs.join(', ')}`)
// fallow-ignore-end code-duplication
