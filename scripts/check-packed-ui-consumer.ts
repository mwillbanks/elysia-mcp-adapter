import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runBun as run } from './run-bun.js'

const workspace = resolve(import.meta.dir, '..')
const uiWorkspace = join(workspace, 'packages', 'ui')
const temporary = mkdtempSync(join(tmpdir(), 'elysia-mcp-ui-packed-'))

async function pack(cwd: string, label: string): Promise<string> {
  const destination = join(temporary, label)
  await run(['pm', 'pack', '--destination', destination], cwd)
  const archive = readdirSync(destination).find((name) => name.endsWith('.tgz'))
  if (!archive) throw new Error(`Bun pack did not create an archive for ${label}`)
  return join(destination, archive)
}

const consumerSource = `
import { crud, mcpApp } from '@mwillbanks/elysia-mcp-adapter-ui'
import { buildMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/build'
import { EntityListView } from '@mwillbanks/elysia-mcp-adapter-ui/crud'
import { buildManifest } from '@mwillbanks/elysia-mcp-adapter-ui/manifest'
import { inspectMcpUiManifest, registerMcpApp } from '@mwillbanks/elysia-mcp-adapter-ui/server'
import { WidgetShell, useWidget } from '@mwillbanks/elysia-mcp-adapter-ui/widgets'

const def = mcpApp({ name: 'admin' })
  .include('users.*')
  .entity(crud('orders', { fields: { total: { label: 'Order total' } } }))
  .build()
const manifest = buildManifest({ config: def, tools: [], routeMeta: new Map() })
const checks = [
  typeof mcpApp,
  typeof crud,
  typeof buildMcpApp,
  typeof buildManifest,
  typeof EntityListView,
  typeof WidgetShell,
  typeof useWidget,
  typeof registerMcpApp,
  typeof inspectMcpUiManifest,
  manifest.version
]
console.log(checks.map(String).join(','))
`

async function main(): Promise<void> {
  try {
    // UI peer-depends on the core adapter; pack both from this workspace so
    // the consumer exercises the exact source + .d.ts model that ships.
    const coreArchive = await pack(workspace, 'core')
    const uiArchive = await pack(uiWorkspace, 'ui')
    const directory = join(temporary, 'consumer')
    mkdirSync(directory, { recursive: true })
    await Bun.write(
      join(directory, 'package.json'),
      JSON.stringify(
        {
          private: true,
          type: 'module',
          dependencies: {
            '@mwillbanks/elysia-mcp-adapter': coreArchive,
            '@mwillbanks/elysia-mcp-adapter-ui': uiArchive,
            '@modelcontextprotocol/ext-apps': '2.0.4',
            '@tanstack/react-form': '1.33.6',
            '@tanstack/react-hotkeys': '0.38.0',
            '@tanstack/react-pacer': '0.24.1',
            '@tanstack/react-query': '5.108.7',
            '@tanstack/react-router': '1.171.0',
            '@tanstack/react-table': '9.3.1',
            elysia: '1.4.32',
            react: '19.3.1',
            'react-dom': '19.3.1'
          },
          devDependencies: {
            '@types/react': '19.3.3',
            '@types/react-dom': '19.3.0',
            typescript: '7.0.2'
          }
        },
        null,
        2
      )
    )
    await Bun.write(
      join(directory, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          module: 'ESNext',
          moduleResolution: 'Bundler',
          jsx: 'react-jsx',
          strict: true,
          noEmit: true,
          skipLibCheck: true
        }
      })
    )
    await Bun.write(join(directory, 'consumer.ts'), consumerSource)
    await run(['install', '--ignore-scripts', '--linker', 'hoisted'], directory)
    await run(['--bun', 'node_modules/typescript/bin/tsc', '--noEmit'], directory)
    const output = await run(['consumer.ts'], directory)
    if (
      !output.includes(
        'function,function,function,function,function,function,function,function,function,1'
      )
    )
      throw new Error(`Unexpected packed UI consumer output: ${output}`)
    // styles.css subpath ships as source, not a compiled entry.
    const styles = join(
      directory,
      'node_modules/@mwillbanks/elysia-mcp-adapter-ui/src/theme/theme.css'
    )
    if (!(await Bun.file(styles).exists())) throw new Error('Packed UI styles.css entry is missing')
    console.log('Packed UI consumer verified: subpath imports typecheck and run')
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

await main()
