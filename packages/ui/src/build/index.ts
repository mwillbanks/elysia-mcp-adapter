import tailwind from 'bun-plugin-tailwind'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { McpAppConfig } from '../config.js'
import { MCP_UI_MANIFEST_PLACEHOLDER, MCP_UI_SURFACE_PLACEHOLDER } from '../server/register.js'
import { resolveAppConfig, type McpAppDefinition } from '../server/inspect.js'

export { MCP_UI_MANIFEST_PLACEHOLDER, MCP_UI_SURFACE_PLACEHOLDER }

export interface BuildMcpAppOptions {
  /** Output directory. Default `./dist/mcp-ui` (relative to cwd). */
  outdir?: string
  /** `per-surface` (default): one self-contained HTML per app/widget surface.
   * `shared`: one HTML; the server injects the surface id at read time. */
  mode?: 'per-surface' | 'shared'
  /**
   * Absolute path to a module exporting the def (default export, or named `def`).
   * Required whenever the config carries any component or function (widgets,
   * custom routes, field/view/registry component overrides, client `can`):
   * generated browser entries import components from this module, so
   * multi-file components keep their own imports. Without it, only a
   * component-less config (pure generated CRUD + theme/routing) builds, from
   * the serialized config subset; anything else throws before building.
   */
  defModule?: string
}

export interface BuildMcpAppResult {
  outputs: string[]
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

/** Throw before building when any widget would overwrite the app surface file/URI or a sibling widget. */
function assertNoSurfaceCollision(config: McpAppConfig): void {
  const seen = new Set<string>()
  for (const w of config.widgets) {
    if (w.name === 'index' || w.name === config.name || seen.has(w.name))
      throw new McpUiBuildCollisionError(w.name)
    seen.add(w.name)
  }
}

/** Collect function paths from component-bearing slots only (components, client `can`). */
function collectComponentFunctionPaths(
  value: unknown,
  path: string,
  out: string[],
  seen: WeakSet<object>
): void {
  if (typeof value === 'function') {
    if (path) out.push(path)
    return
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return
  seen.add(value)
  if (Array.isArray(value)) {
    value.forEach((item, i) => collectComponentFunctionPaths(item, `${path}[${i}]`, out, seen))
    return
  }
  for (const [key, item] of Object.entries(value)) {
    collectComponentFunctionPaths(item, path ? `${path}.${key}` : key, out, seen)
  }
}

function componentFunctionPaths(config: McpAppConfig): string[] {
  const out: string[] = []
  const seen = new WeakSet<object>()
  config.widgets.forEach((w, i) =>
    collectComponentFunctionPaths(w.component, `widgets[${i}].component`, out, seen)
  )
  config.routes.forEach((r, i) =>
    collectComponentFunctionPaths(r.component, `routes[${i}].component`, out, seen)
  )
  config.entities.forEach((e, i) => {
    collectComponentFunctionPaths(e.can, `entities[${i}].can`, out, seen)
    for (const [name, field] of Object.entries(e.fields ?? {})) {
      collectComponentFunctionPaths(
        field?.component,
        `entities[${i}].fields.${name}.component`,
        out,
        seen
      )
    }
    // Registry override subtrees are component slots by definition.
    collectComponentFunctionPaths(e.components, `entities[${i}].components`, out, seen)
  })
  collectComponentFunctionPaths(config.registry, 'registry', out, seen)
  return out
}

/**
 * Throw when the config carries components/functions but no `defModule` was
 * given: there is no safe way to embed component source (imports/closures
 * break at runtime), so building without one is an error, not a warning.
 * Scoped to component-bearing slots (plus client `can`, which would be
 * silently dropped by serialization) — stray functions elsewhere in config
 * do not force a defModule.
 */
export function assertComponentBuildable(config: McpAppConfig, options: BuildMcpAppOptions): void {
  if (options.defModule) return
  const affected = componentFunctionPaths(config)
  if (affected.length > 0) {
    throw new Error(
      `buildMcpApp: component(s)/function(s) ${affected.join(', ')} require defModule (a module exporting the def) so entries can import them; pass defModule — embedding component source is not supported`
    )
  }
}

const clientAppPath = (): string => fileURLToPath(new URL('../client-app.tsx', import.meta.url))
const stylesPath = (): string => fileURLToPath(new URL('../theme/theme.css', import.meta.url))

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
 * Serializable config subset embedded in generated entries when no
 * `defModule` is used (component-less configs only — `assertComponentBuildable`
 * throws otherwise): everything AppShell/WidgetShell read that survives JSON —
 * name/title, theme (incl. dark), routing, transport, entity declarations,
 * route paths. Functions and `component` refs never occur here by construction.
 */
function serializeConfigForEntry(config: McpAppConfig): McpAppConfig {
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
  // Generated entries always pull the package stylesheet so built surfaces
  // render styled out of the box; hosts with their own pipeline can delete
  // this import from a hand-rolled entry (see entrySource docs).
  const imports = [
    `import { mountMcpUiSurface } from ${JSON.stringify(clientAppPath())}`,
    `import ${JSON.stringify(stylesPath())}`
  ]
  let mount: string
  if (opts.defModule) {
    imports.push(`import __defImport from ${JSON.stringify(opts.defModule)}`)
    imports.push(
      `const __def = (__defImport as any)?.default ?? (__defImport as any)?.def ?? __defImport`
    )
    imports.push(`const __config = (__def as any)?.config ?? __def`)
    if (surface === null) {
      imports.push(
        `const __components = Object.fromEntries(__config.widgets.map((w: any) => [w.name, w.component]))`
      )
      mount = 'mountMcpUiSurface({ components: __components, config: __config })'
    } else {
      imports.push(
        `const __widget = __config.widgets.find((w: any) => w.name === ${JSON.stringify(surface)})?.component`
      )
      mount = `mountMcpUiSurface({ surface: ${JSON.stringify(surface)}, component: __widget, config: __config })`
    }
  } else {
    assertComponentBuildable(config, opts)
    imports.push(`const __config = ${JSON.stringify(serializeConfigForEntry(config))}`)
    if (surface === null || surface === 'index') {
      mount = `mountMcpUiSurface({ surface: 'index', config: __config })`
    } else {
      // Unreachable for real widgets (they carry components, rejected above);
      // kept as a hard error instead of embedding component source.
      throw new Error(
        `buildMcpApp: widget surface "${surface}" requires defModule (components cannot be embedded without it)`
      )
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
  assertComponentBuildable(config, options)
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
  return { outputs }
}
