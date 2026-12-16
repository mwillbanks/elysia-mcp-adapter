import tailwind from 'bun-plugin-tailwind'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { McpAppConfig } from '../config.js'
import { MCP_UI_MANIFEST_PLACEHOLDER, MCP_UI_SURFACE_PLACEHOLDER } from '../server/register.js'
import { resolveAppConfig, type McpAppDefinition } from '../server/inspect.js'

export { MCP_UI_MANIFEST_PLACEHOLDER, MCP_UI_SURFACE_PLACEHOLDER }
export const mcpUiManifestPlaceholder = MCP_UI_MANIFEST_PLACEHOLDER
export const mcpUiSurfacePlaceholder = MCP_UI_SURFACE_PLACEHOLDER

export interface BuildMcpAppOptions {
  /** Output directory. Default `./dist/mcp-ui` (relative to cwd). */
  outdir?: string
  /** `per-surface` (default): one self-contained HTML per app/widget surface.
   * `shared`: one HTML; the server injects the surface id at read time. */
  mode?: 'per-surface' | 'shared'
  /**
   * Absolute path to a module exporting the def (default export, or named `def`).
   * This is the primary path for widgets with imports: the generated browser
   * entries import widget components from it, so multi-file components keep
   * their own imports. Without it, component function source is embedded via
   * `toString()` — only self-contained components survive that (any import or
   * closed-over binding breaks at runtime), so `buildMcpApp` warns loudly
   * naming every affected surface.
   */
  defModule?: string
}

export interface BuildMcpAppResult {
  outputs: string[]
  /** Non-fatal build warnings (also emitted via `console.warn`). */
  warnings: string[]
}

/** A widget surface name collides with the app surface (`index`/app name) and would overwrite it. */
export class McpUiBuildCollisionError extends Error {
  readonly widget: string
  constructor(widget: string) {
    super(
      `buildMcpApp: widget "${widget}" collides with the app surface ("index" / app name) and would overwrite it — rename the widget`
    )
    this.name = new.target.name
    this.widget = widget
  }
}

/** Throw before building when any widget would overwrite the app surface file/URI. */
export function assertNoSurfaceCollision(config: McpAppConfig): void {
  for (const w of config.widgets) {
    if (w.name === 'index' || w.name === config.name) throw new McpUiBuildCollisionError(w.name)
  }
}

/**
 * Loud warnings for the silent-failure footguns: toString-embedded components
 * (widgets, custom routes, entity/registry component overrides — all break or
 * vanish without `defModule`) and per-widget `bundle` values that differ
 * from the global mode (currently reserved; the global mode governs).
 */
export function buildWarnings(config: McpAppConfig, options: BuildMcpAppOptions): string[] {
  const warnings: string[] = []
  if (!options.defModule) {
    const affected: string[] = config.widgets.map((w) => w.name)
    for (const route of config.routes ?? []) {
      if (route.component) affected.push(`route ${route.path}`)
    }
    for (const entity of config.entities ?? []) {
      for (const [field, override] of Object.entries(entity.fields ?? {})) {
        if (override?.component) affected.push(`${entity.key}.${field}`)
      }
      for (const [view, comp] of Object.entries(entity.components?.views ?? {})) {
        if (comp) affected.push(`${entity.key} view ${view}`)
      }
      for (const part of [
        'Shell',
        'Sidebar',
        'DataTable',
        'FormLayout',
        'DetailSection',
        'Dialog'
      ] as const) {
        if (entity.components?.[part]) affected.push(`${entity.key} ${part}`)
      }
    }
    for (const [view, comp] of Object.entries(config.registry?.views ?? {})) {
      if (comp) affected.push(`registry view ${view}`)
    }
    if (affected.length > 0) {
      warnings.push(
        `buildMcpApp: surface(s)/component(s) ${affected.join(', ')} rely on component.toString() embedding (or are dropped from the serialized config) without defModule; components with imports or closures will break at runtime — pass defModule (a module exporting the def) as the primary path`
      )
    }
  }
  const globalMode = options.mode ?? 'per-surface'
  for (const w of config.widgets) {
    if (w.bundle !== undefined && w.bundle !== globalMode) {
      warnings.push(
        `buildMcpApp: widget "${w.name}" bundle: '${w.bundle}' is reserved and ignored; global mode '${globalMode}' governs all surfaces`
      )
    }
  }
  return warnings
}

const clientAppPath = (): string => new URL('../client-app.tsx', import.meta.url).pathname

const escapeHtmlTitle = (title: string): string =>
  title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function htmlShell(config: McpAppConfig, title: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtmlTitle(title)}</title>
  </head>
  <body>
    <div id="root"></div>
    ${MCP_UI_MANIFEST_PLACEHOLDER}
    ${MCP_UI_SURFACE_PLACEHOLDER}
    <script type="module" src="./entry.tsx"></script>
  </body>
</html>
`
}

/**
 * Serializable config subset embedded in generated entries (toString path):
 * everything AppShell/WidgetShell read that survives JSON — name/title,
 * theme (incl. dark), routing, transport, entity declarations minus
 * functions, route paths, widget tool bindings. Functions and `component`
 * refs are dropped; components themselves travel via embedding/defModule.
 */
export function serializeConfigForEntry(config: McpAppConfig): McpAppConfig {
  return JSON.parse(
    JSON.stringify(config, (key, value) =>
      typeof value === 'function' || key === 'component' ? undefined : value
    )
  ) as McpAppConfig
}

/** Generated browser entry source for one surface. Exported for build tests. */
export function entrySource(
  surface: string | null,
  config: McpAppConfig,
  opts: BuildMcpAppOptions
): string {
  const imports = [`import { mountMcpUiSurface } from ${JSON.stringify(clientAppPath())}`]
  let mount: string
  if (opts.defModule) {
    imports.push(`import __defImport from ${JSON.stringify(opts.defModule)}`)
    imports.push(
      `const __def = (__defImport as any)?.default ?? (__defImport as any)?.def ?? __defImport`
    )
    imports.push(`const __config = (__def as any)?.config ?? __def`)
    if (surface === null) {
      imports.push(
        `const __components = Object.fromEntries(__def.widgets.map((w: any) => [w.name, w.component]))`
      )
      mount = 'mountMcpUiSurface({ components: __components, config: __config })'
    } else {
      imports.push(
        `const __widget = __def.widgets.find((w: any) => w.name === ${JSON.stringify(surface)})?.component`
      )
      mount = `mountMcpUiSurface({ surface: ${JSON.stringify(surface)}, component: __widget, config: __config })`
    }
  } else {
    imports.push(`const __config = ${JSON.stringify(serializeConfigForEntry(config))}`)
    if (surface === null) {
      const entries = config.widgets
        .map((w) => `  ${JSON.stringify(w.name)}: (${w.component.toString()}),`)
        .join('\n')
      imports.push(`const __components = {\n${entries}\n}`)
      mount = 'mountMcpUiSurface({ components: __components, config: __config })'
    } else if (surface === 'index') {
      mount = "mountMcpUiSurface({ surface: 'index', config: __config })"
    } else {
      const widgetDef = config.widgets.find((w) => w.name === surface)
      if (!widgetDef) throw new Error(`buildMcpApp: unknown widget surface ${surface}`)
      imports.push(`const __widget = (${widgetDef.component.toString()})`)
      mount = `mountMcpUiSurface({ surface: ${JSON.stringify(surface)}, component: __widget, config: __config })`
    }
  }
  return [...imports, mount, ''].join('\n')
}

async function buildSurface(
  config: McpAppConfig,
  surface: string | null,
  outdir: string,
  opts: BuildMcpAppOptions
): Promise<string> {
  const surfaceId = surface ?? 'index'
  if (/[/\\]/.test(surfaceId)) throw new Error(`buildMcpApp: invalid surface name ${surfaceId}`)
  const dir = await mkdtemp(join(tmpdir(), 'mcp-ui-build-'))
  try {
    await writeFile(join(dir, `${surfaceId}.html`), htmlShell(config, config.title ?? config.name))
    await writeFile(join(dir, 'entry.tsx'), entrySource(surface, config, opts))
    const result = await Bun.build({
      entrypoints: [join(dir, `${surfaceId}.html`)],
      outdir,
      target: 'browser',
      compile: true,
      minify: true,
      sourcemap: 'none',
      plugins: [tailwind]
    })
    if (!result.success) {
      throw new Error(
        result.logs.map(String).join('\n') || `buildMcpApp: build failed for ${surfaceId}`
      )
    }
    if (result.outputs.length !== 1 || !result.outputs[0]?.path.endsWith('.html')) {
      throw new Error(`buildMcpApp: surface "${surfaceId}" must produce exactly one HTML file`)
    }
    return resolve(result.outputs[0]!.path)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Build self-contained single-HTML surfaces for `registerMcpApp` via `Bun.build`
 * (mirroring examples/apps-react). Per-surface (default): `index.html` plus one
 * `<widget>.html` per widget — filenames minus `.html` are the perSurface keys
 * registerMcpApp expects. Shared: one `index.html` for all surfaces.
 */
export async function buildMcpApp(
  def: McpAppDefinition,
  options: BuildMcpAppOptions = {}
): Promise<BuildMcpAppResult> {
  const config = resolveAppConfig(def)
  assertNoSurfaceCollision(config)
  const warnings = buildWarnings(config, options)
  for (const warning of warnings) console.warn(`[mcp-ui] ${warning}`)
  const outdir = resolve(options.outdir ?? './dist/mcp-ui')
  await mkdir(outdir, { recursive: true })
  const outputs: string[] = []
  if (options.mode === 'shared') {
    outputs.push(await buildSurface(config, null, outdir, options))
  } else {
    outputs.push(await buildSurface(config, 'index', outdir, options))
    for (const w of config.widgets) {
      outputs.push(await buildSurface(config, w.name, outdir, options))
    }
  }
  return { outputs, warnings }
}
