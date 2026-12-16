import { describe, expect, it } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMcpApp, widget } from '../src/index.js'
import {
  buildMcpApp,
  entrySource,
  mcpUiManifestPlaceholder,
  mcpUiSurfacePlaceholder,
  serializeConfigForEntry
} from '../src/build/index.js'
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
  it('placeholder constants are the register.ts constants (R2)', () => {
    expect(mcpUiManifestPlaceholder).toBe(MCP_UI_MANIFEST_PLACEHOLDER)
    expect(mcpUiSurfacePlaceholder).toBe(MCP_UI_SURFACE_PLACEHOLDER)
  })

  it('per-surface (default): one self-contained HTML per surface with both placeholders', async () => {
    const outdir = await tempOutdir()
    try {
      const { outputs } = await buildMcpApp(fixtureDef(), { outdir })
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
      // Per-surface isolation: the widget bundle does not carry the app shell
      // placeholder copy of the other surface, and vice versa.
      expect(widgetHtml).toContain('fixture-widget-marker')
      expect(indexHtml).not.toContain('fixture-widget-marker')
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('shared mode: exactly one HTML output', async () => {
    const outdir = await tempOutdir()
    try {
      const { outputs } = await buildMcpApp(fixtureDef(), { outdir, mode: 'shared' })
      expect(outputs.length).toBe(1)
      expect(outputs[0]!.endsWith('index.html')).toBe(true)
      const html = await readFile(outputs[0]!, 'utf8')
      assertSelfContained(html)
      expect(html).toContain(MCP_UI_MANIFEST_PLACEHOLDER)
      expect(html).toContain(MCP_UI_SURFACE_PLACEHOLDER)
      expect(html).toContain('fixture-widget-marker')
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('warnings: toString-embedded widgets warn loudly naming the surface + defModule', async () => {
    const outdir = await tempOutdir()
    const original = console.warn
    const seen: string[] = []
    console.warn = (...args: unknown[]) => {
      seen.push(args.map(String).join(' '))
    }
    try {
      const { warnings } = await buildMcpApp(fixtureDef(), { outdir })
      expect(warnings.length).toBe(1)
      expect(warnings[0]).toContain('orders.track')
      expect(warnings[0]).toContain('defModule')
      expect(seen.join('\n')).toContain('orders.track')
    } finally {
      console.warn = original
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('warnings: per-widget bundle mismatching the global mode is reserved, not silent', async () => {
    const outdir = await tempOutdir()
    try {
      const def = createMcpApp({
        name: 'admin',
        include: ['users.*'],
        widgets: [widget('orders.track', FixtureWidget, { bundle: 'shared' })]
      })
      const { outputs, warnings } = await buildMcpApp(def, { outdir })
      expect(outputs.length).toBe(2)
      expect(warnings.some((w) => w.includes('orders.track') && w.includes('bundle'))).toBe(true)
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('defModule: multi-file widget component (with its own imports) bundles per-surface', async () => {
    const outdir = await tempOutdir()
    try {
      const { outputs } = await buildMcpApp(buildDef, {
        outdir,
        defModule: new URL('./fixtures/build-def.tsx', import.meta.url).pathname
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

  it('title with < & > is escaped in output HTML shell', async () => {
    const outdir = await tempOutdir()
    try {
      const def = createMcpApp({
        name: 'admin',
        title: 'a<b>&c>d',
        include: ['users.*']
      })
      const { outputs } = await buildMcpApp(def, { outdir })
      const html = await readFile(outputs[0]!, 'utf8')
      expect(html).toContain('<title>a&lt;b&gt;&amp;c&gt;d</title>')
      expect(html).not.toContain('<title>a<b>')
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }, 60_000)

  it('entrySource passes config on every path (defModule + toString + shared)', () => {
    const config = fixtureDef()
    const defModule = '/abs/def.tsx'
    for (const surface of [null, 'index', 'orders.track'] as const) {
      const src = entrySource(surface, config, { defModule })
      expect(src).toContain('const __config = (__def as any)?.config ?? __def')
      expect(src).toContain('config: __config')
      expect(src).toContain('mountMcpUiSurface')
    }
    for (const surface of [null, 'index', 'orders.track'] as const) {
      const src = entrySource(surface, config, {})
      expect(src).toContain('const __config = {')
      expect(src).toContain('config: __config')
    }
    // toString path embeds the serialized subset (functions/components dropped).
    const serialized = serializeConfigForEntry({
      ...config,
      theme: { primary: '#123456' },
      routes: [{ path: '/settings', component: () => null }]
    })
    expect(serialized.theme?.primary).toBe('#123456')
    expect(JSON.stringify(serialized.routes)).toBe('[{"path":"/settings"}]')
    expect(JSON.stringify(serialized.widgets)).toBe('[{"name":"orders.track"}]')
    const src = entrySource('index', serialized, {})
    expect(src).toContain('"primary":"#123456"')
    expect(src).toContain('"/settings"')
  })
})
