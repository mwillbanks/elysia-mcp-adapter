import { GlobalWindow } from 'happy-dom'

const win = new GlobalWindow()
const g = globalThis as unknown as Record<string, unknown>
const keys = [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'HTMLDivElement',
  'Element',
  'Node',
  'Text',
  'Comment',
  'DocumentFragment',
  'MutationObserver',
  'Event',
  'CustomEvent',
  'KeyboardEvent',
  'MouseEvent',
  'FocusEvent',
  'InputEvent',
  'DOMParser',
  'XMLSerializer',
  'SVGElement'
] as const
for (const key of keys) g[key] = (win as unknown as Record<string, unknown>)[key]
g.getComputedStyle = win.getComputedStyle.bind(win)
g.requestAnimationFrame = win.requestAnimationFrame.bind(win)
g.cancelAnimationFrame = win.cancelAnimationFrame.bind(win)
g.IS_REACT_ACT_ENVIRONMENT = true
