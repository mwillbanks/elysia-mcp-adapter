// fallow-ignore-file unused-file -- imported by generated per-surface entries (build/index.ts) via absolute path, not statically
import { createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import type { McpUiManifest } from './manifest/types.js'

export interface InjectedUi {
  manifest: McpUiManifest | null
  surface: string | null
}

function readJsonScript<T>(selector: string): T | null {
  try {
    const el = document.querySelector(`script[${selector}]`)
    const text = el?.textContent?.trim()
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

/** Reads the scripts registerMcpApp injects in place of the build placeholders.
 * Tolerant of missing/unreplaced placeholders so built HTML also runs in dev. */
export function readInjectedUi(): InjectedUi {
  return {
    manifest: readJsonScript<McpUiManifest>('data-mcp-ui-manifest'),
    surface: readJsonScript<string>('data-mcp-ui-surface')
  }
}

export interface MountMcpUiSurfaceOptions {
  /** Surface id baked in per-surface; shared bundles omit it and read the injected one. */
  surface?: string
  component?: ComponentType<any>
  components?: Record<string, ComponentType<any>>
}

function resolveWidget(
  options: MountMcpUiSurfaceOptions,
  surface: string | null
): ComponentType<any> | undefined {
  if (surface && options.components?.[surface]) return options.components[surface]
  return options.component
}

function rootElement(): HTMLElement {
  const existing = document.getElementById('root')
  if (existing) return existing
  const el = Object.assign(document.createElement('div'), { id: 'root' })
  document.body.appendChild(el)
  return el
}

function appName(manifest: McpUiManifest | null): string {
  if (!manifest) return 'MCP UI'
  return manifest.app.title ?? manifest.app.name ?? 'MCP UI'
}

/** Minimal shell mount (Task 9 extends with widget context). Renders the
 * surface's widget component, else a placeholder shell naming the app. */
export function mountMcpUiSurface(options: MountMcpUiSurfaceOptions = {}): void {
  const { manifest, surface: injected } = readInjectedUi()
  const surface = options.surface ?? injected
  const Widget = resolveWidget(options, surface)
  const shell = createElement('main', { 'data-mcp-ui-shell': surface ?? '' }, appName(manifest))
  createRoot(rootElement()).render(Widget ? createElement(Widget) : shell)
}
