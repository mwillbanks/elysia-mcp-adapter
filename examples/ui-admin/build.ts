import { buildMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/build'
import def from './def.js'

// Primary widget path: pass defModule so widget components bundle from their
// own modules (imports intact) instead of toString-embedded source.
const { outputs, warnings } = await buildMcpApp(def, {
  outdir: new URL('./dist/mcp-ui', import.meta.url).pathname,
  defModule: new URL('./def.tsx', import.meta.url).pathname
})
for (const warning of warnings) console.warn(warning)
console.log(`Built ${outputs.length} MCP UI surface(s): ${outputs.join(', ')}`)
