import { describe, expect, it } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMcpApp, widget } from '../src/index.js'
import { buildMcpApp, entrySource } from '../src/build/index.js'
import { MCP_UI_MANIFEST_PLACEHOLDER, MCP_UI_SURFACE_PLACEHOLDER } from '../src/server/index.js'
import buildDef from './fixtures/build-def.js'
import { FixtureWidget } from './fixtures/fixture-widget.js'

/** Inline equivalent of scripts/verify-app-build.ts assertions (minus its one-HTML-per-dir rule,
 * which per-surface mode intentionally violates). */
function assertSelfContained(html: string): void {
  expect(html.trimStart().toLowerCase().startsWith('<!doctype html')).toBe(true)
  const markupOnly = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, '')
  expect(/<(?:script|link|img|source)\b[^>]+(?:src|href)=["'](?!data:|#)/iu.test(markupOnly)).toBe(
    false
  )
  expect(/sourceMappingURL|vite\/client|@vite|\/Volumes\/|\/Users\//u.test(html)).toBe(false)
}

async function tempOutdir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'mcp-ui-build-test-'))
}

const fixtureDef = () =>
  createMcpApp({
    name: 'admin',
    include: ['users.*'],
    widgets: [widget('orders.track', FixtureWidget)]
  })

describe('buildMcpApp', () => {
  it('per-surface (default): one self-contained HTML per surface with both placeholders', async () => {
    const outdir = await tempOutdir()
    try {
      const { outputs } = await buildMcpApp(buildDef, {
        outdir,
        defModule: fileURLToPath(new URL('./fixtures/build-def.tsx', import.meta.url))
      })
      expect(outputs.length).toBe(2)
      const byName = new Map(outputs.map((p) => [p.split('/').pop(), p]))
      expect([...byName.keys()].sort()).toEqual(['index.html', 'orders.track.html'])

      const indexHtml = await readFile(byName.get('index.html')!, 'utf8')
      const widgetHtml = await readFile(byName.get('orders.track.html')!, 'utf8')
      for (const html of [indexHtml, widgetHtml]) {
        assertSelfContained(html)
        expect(html).toContain(MCP_UI_MANIFEST_PLACEHOLDER)
        expect(html).toContain(MCP_UI_SURFACE_PLACEHOLDER)
      }
      // The widget surface carries its component. The index entry imports the
      // def module (defModule path), so widget code may also be present there —
      // per-surface isolation is about separate files/URIs, not code exclusion.
      expect(widgetHtml).toContain('order-widget-card')
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('shared mode: exactly one HTML output', async () => {
    const outdir = await tempOutdir()
    try {
      const { outputs } = await buildMcpApp(buildDef, {
        outdir,
        mode: 'shared',
        defModule: fileURLToPath(new URL('./fixtures/build-def.tsx', import.meta.url))
      })
      expect(outputs.length).toBe(1)
      expect(outputs[0]!.endsWith('index.html')).toBe(true)
      const html = await readFile(outputs[0]!, 'utf8')
      assertSelfContained(html)
      expect(html).toContain(MCP_UI_MANIFEST_PLACEHOLDER)
      expect(html).toContain(MCP_UI_SURFACE_PLACEHOLDER)
      expect(html).toContain('order-widget-card')
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('components without defModule throw before building, naming the surface + defModule', async () => {
    const outdir = await tempOutdir()
    try {
      const err = await buildMcpApp(fixtureDef(), { outdir }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(Error)
      expect(String((err as Error).message)).toContain('widgets[0].component')
      expect(String((err as Error).message)).toContain('defModule')
      // Nothing was written: no partial output from the rejected build.
      const { readdir } = await import('node:fs/promises')
      expect(await readdir(outdir)).toEqual([])
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('defModule: multi-file widget component (with its own imports) bundles per-surface', async () => {
    const outdir = await tempOutdir()
    try {
      const { outputs } = await buildMcpApp(buildDef, {
        outdir,
        defModule: fileURLToPath(new URL('./fixtures/build-def.tsx', import.meta.url))
      })
      expect(outputs.length).toBe(2)
      const widgetOut = outputs.find((p) => p.endsWith('orders.track.html'))!
      const html = await readFile(widgetOut, 'utf8')
      assertSelfContained(html)
      expect(html).toContain('order-widget-card')
      // defModule path passes the full def as config: theme + route travel.
      const indexOut = outputs.find((p) => p.endsWith('index.html'))!
      const indexHtml = await readFile(indexOut, 'utf8')
      expect(indexHtml).toContain('#123456')
      expect(indexHtml).toContain('/settings')
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('widget named "index" or equal to app name throws a typed collision error naming the widget', async () => {
    for (const bad of ['index', 'admin']) {
      const def = createMcpApp({
        name: 'admin',
        include: ['users.*'],
        widgets: [widget(bad, FixtureWidget)]
      })
      const err = await buildMcpApp(def, { outdir: await tempOutdir() }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(Error)
      expect(String((err as Error).message)).toContain(bad)
      expect(String((err as Error).message)).toContain('collid')
    }
  })

  it('duplicate widget names throw a collision error naming the widget', async () => {
    const def = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      widgets: [widget('card', FixtureWidget), widget('card', FixtureWidget)]
    })
    const err = await buildMcpApp(def, { outdir: await tempOutdir() }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect(String((err as Error).message)).toContain('card')
    expect(String((err as Error).message)).toContain('collid')
  })

  it('title with < & > is escaped in output HTML shell', async () => {
    const outdir = await tempOutdir()
    try {
      const def = createMcpApp({
        name: 'admin',
        title: 'a<b>&c>d',
        include: ['users.*']
      })
      const result = await buildMcpApp(def, { outdir })
      expect('warnings' in result).toBe(false)
      const { outputs } = result
      const html = await readFile(outputs[0]!, 'utf8')
      expect(html).toContain('<title>a&lt;b&gt;&amp;c&gt;d</title>')
      expect(html).not.toContain('<title>a<b>')
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('entrySource passes config on every path (defModule + shared)', () => {
    const config = fixtureDef()
    const defModule = '/abs/def.tsx'
    for (const surface of [null, 'index', 'orders.track'] as const) {
      const src = entrySource(surface, config, { defModule })
      expect(src).toContain('const __config = (__def as any)?.config ?? __def')
      expect(src).toContain('config: __config')
      expect(src).toContain('mountMcpUiSurface')
      // Widgets are read from the resolved config, so a builder-shaped def
      // ({ config }) module works — __def itself has no .widgets.
      expect(src).toContain('__config.widgets')
      expect(src).not.toContain('__def.widgets')
    }
    // Without defModule, component-bearing configs throw instead of embedding.
    expect(() => entrySource('index', config, {})).toThrow(/defModule/)
    expect(() => entrySource('orders.track', config, {})).toThrow(/defModule/)
    // Component-less configs still build from the serialized subset (theme + route path).
    const componentLess = {
      ...createMcpApp({ name: 'admin', include: ['users.*'], theme: { primary: '#123456' } }),
      routes: [{ path: '/settings' } as never]
    }
    const src = entrySource('index', componentLess, {})
    expect(src).toContain('"primary":"#123456"')
    expect(src).toContain('"/settings"')
    expect(src).not.toContain('toString()')
  })

  it('component check is scoped: stray functions outside component slots do not require defModule', () => {
    const config = {
      ...createMcpApp({ name: 'admin', include: ['users.*'] }),
      theme: { primary: '#111111', onTap: () => undefined } as never
    }
    const src = entrySource('index', config, {})
    expect(src).toContain('mountMcpUiSurface')
    // But a client `can` (dropped by serialization) still requires defModule.
    const withCan = createMcpApp({
      name: 'admin',
      include: ['users.*'],
      entities: [{ key: 'users', can: () => true }]
    })
    expect(() => entrySource('index', withCan, {})).toThrow(/entities\[0\]\.can/)
  })
})
