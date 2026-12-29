import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { runBun as run } from './run-bun.js'

const workspace = resolve(import.meta.dir, '..')
const uiWorkspace = join(workspace, 'packages', 'ui')
const temporary = import.meta.main ? mkdtempSync(join(tmpdir(), 'elysia-mcp-ui-packed-')) : ''

async function pack(cwd: string, label: string): Promise<string> {
  const destination = join(temporary, label)
  await run(['pm', 'pack', '--destination', destination], cwd)
  const archive = readdirSync(destination).find((name) => name.endsWith('.tgz'))
  if (!archive) throw new Error(`Bun pack did not create an archive for ${label}`)
  return join(destination, archive)
}

const consumerSource = `
import { Elysia, t } from 'elysia'
import { mcp } from '@mwillbanks/elysia-mcp-adapter'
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
const app = new Elysia()
  .use(mcp({ extensions: { apps: {} } }))
  .get('/users', () => [{ id:'1' }], {
    response: t.Array(t.Object({id:t.String()})),
    mcp: {name:'users.list'}
  })
const registration = registerMcpApp(app, def, {html:'<!doctype html><html><body><!--mcp-ui-manifest--></body></html>'})
const uri = 'ui://admin/index.html'
if (!registration.resourceUris.includes(uri)) throw new Error('Missing UI resource')
const method='resources/read'
const version='2026-07-28'
const response=await app.handle(new Request('http://localhost/mcp',{
  method:'POST',
  headers:{
    'content-type':'application/json',
    accept:'application/json, text/event-stream',
    'mcp-protocol-version':version,
    'mcp-method':method,
    'mcp-name':uri
  },
  body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:{uri,_meta:{
    'io.modelcontextprotocol/protocolVersion':version,
    'io.modelcontextprotocol/clientInfo':{name:'packed-consumer',version:'1.0.0'},
    'io.modelcontextprotocol/clientCapabilities':{extensions:{'io.modelcontextprotocol/ui':{}}}
  }}})
}))
const rpc=await response.json() as {result?:{contents?:{uri:string,text:string}[]}}
const resource=rpc.result?.contents?.[0]
if(!response.ok || resource?.uri!==uri || !resource.text.includes('data-mcp-ui-manifest') || !resource.text.includes('users.list')){
  throw new Error('Packed adapter could not serve the registered UI: '+JSON.stringify(rpc))
}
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

async function verifyVersion(directory: string, source: string, name: string) {
  const installed = await Bun.file(join(directory, 'node_modules', name, 'package.json')).json()
  let expected = source
  if (source.endsWith('.tgz')) {
    const files = await new Bun.Archive(await Bun.file(source).arrayBuffer()).files()
    const manifest = files.get('package/package.json')
    if (!manifest) throw new Error('Missing packed manifest: ' + name)
    expected = (await manifest.json()).version
  }
  assert.equal(installed.name, name)
  assert.equal(installed.version, expected, 'Incorrect installed version: ' + name)
}

async function verify(directory: string, coreArchive: string, uiArchive: string) {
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
          '@modelcontextprotocol/ext-apps': '2.2.0',
          '@tanstack/react-form': '1.33.6',
          '@tanstack/react-hotkeys': '1.1.0',
          '@tanstack/react-pacer': '0.25.0',
          '@tanstack/react-query': '5.109.0',
          '@tanstack/react-router': '1.172.1',
          '@tanstack/react-table': '9.3.8',
          elysia: '1.4.34',
          react: '19.3.1',
          'react-dom': '19.3.1'
        },
        devDependencies: {
          '@types/react': '19.3.4',
          '@types/react-dom': '19.3.0',
          typescript: '7.1.2'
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
  await verifyVersion(directory, coreArchive, '@mwillbanks/elysia-mcp-adapter')
  await verifyVersion(directory, uiArchive, '@mwillbanks/elysia-mcp-adapter-ui')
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
}

async function publishedCore(): Promise<string> {
  const { peerDependencies } = await Bun.file(join(uiWorkspace, 'package.json')).json()
  return peerDependencies['@mwillbanks/elysia-mcp-adapter'].split(' || ')[0].replace(/^\^/u, '')
}

async function defaultCore(published?: boolean) {
  return published ? publishedCore() : pack(workspace, 'core')
}

export function normalizePackageSource(source: string, cwd = process.cwd()): string {
  return source.endsWith('.tgz') ? resolve(cwd, source) : source
}

async function main(): Promise<void> {
  try {
    const { values } = parseArgs({
      options: {
        core: { type: 'string' },
        ui: { type: 'string' },
        'also-core': { type: 'string' },
        'published-core': { type: 'boolean' }
      }
    })
    const first = values.core ?? (await defaultCore(values['published-core']))
    const archive = normalizePackageSource(values.ui ?? (await pack(uiWorkspace, 'ui')))
    const cores = [first, values['also-core']]
      .filter((source) => source !== undefined)
      .map((source) => normalizePackageSource(source))
    for (const [i, source] of cores.entries()) {
      await verify(join(temporary, 'consumer-' + i), source, archive)
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

if (import.meta.main) await main()
