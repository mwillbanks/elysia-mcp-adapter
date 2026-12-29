import gfm from 'remark-gfm'
import inlineLinks from 'remark-inline-links'
import markdown from 'remark-parse'
import stringify from 'remark-stringify'
import { unified } from 'unified'

const parser = unified()
  .use(markdown)
  .use(gfm)
  .use(inlineLinks)
  .use(stringify, { resourceLink: true })
type Node = {
  type: string
  value?: unknown
  depth?: number
  children?: readonly Node[]
  position?: { start: { offset?: number }; end: { offset?: number } }
}
const offsets = (node: Node) => [node.position!.start.offset!, node.position!.end.offset!] as const

function assertClosedFence(node: Node, source: string) {
  const [start, end] = offsets(node)
  const raw = source.slice(start, end)
  const opening = /^(`{3,}|~{3,})/.exec(raw)?.[1]
  if (!opening) return
  const closing = /\n[ \t>]*(`{3,}|~{3,})[ \t]*$/.exec(raw)?.[1]
  const value = typeof node.value === 'string' ? node.value : ''
  const lines = value ? value.split('\n').length : 0
  if (!closing?.startsWith(opening) || raw.split('\n').length < lines + 2)
    throw new Error('Unclosed release code fence')
}

function visit(node: Node, source: string, code: [number, number][]) {
  if (node.type === 'code' || node.type === 'inlineCode') {
    code.push([...offsets(node)])
    if (node.type === 'code') assertClosedFence(node, source)
  } else node.children?.forEach((child) => visit(child, source, code))
}

function isDetails(node: Node) {
  if (node.type !== 'heading' || node.depth !== 2) return false
  return (
    node.children?.length === 1 &&
    node.children[0]?.type === 'text' &&
    node.children[0].value === 'Details'
  )
}

function trimBlankLines(source: string) {
  return source.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')
}

function portableDetails(source: string) {
  let result = source
  for (const node of [...parser.parse(source).children].reverse()) {
    if (node.type !== 'code') continue
    const [start, end] = offsets(node)
    if (/^ {0,3}(`{3,}|~{3,})/.test(source.slice(start, end))) continue
    const longest = Math.max(2, ...[...node.value.matchAll(/`+/g)].map(([run]) => run.length))
    const fence = '`'.repeat(longest + 1)
    result = result.slice(0, start) + fence + '\n' + node.value + '\n' + fence + result.slice(end)
  }
  return result
}

function hasDefinition(node: Node): boolean {
  return node.type === 'definition' || !!node.children?.some(hasDefinition)
}

// Resolve references inside their own changeset before separating or combining notes.
function resolveReferences(root: ReturnType<typeof parser.parse>) {
  const resolved = parser.runSync(root) as typeof root
  const [first, ...rest] = resolved.children
  if (first?.type !== 'paragraph') throw new Error('Expected one release summary paragraph')
  const summary = parser
    .stringify({ type: 'root', children: [first] })
    .trim()
    .replace(/\s*\n\s*/g, ' ')
  const details = parser.stringify({ type: 'root', children: rest.slice(1) }).trimEnd()
  return { summary, details }
}

export function parseReleaseSummary(input: string) {
  const source = trimBlankLines(input.replaceAll('\r\n', '\n'))
  const root = parser.parse(source)
  renderMarkdown(source)
  const [first, marker, ...body] = root.children.filter((node) => node.type !== 'definition')
  if (first?.type !== 'paragraph') throw new Error('Expected one release summary paragraph')
  const summary = source.slice(0, offsets(first)[1]).replace(/\s*\n\s*/g, ' ')
  if (marker && (!isDetails(marker) || root.children.at(-1) === marker))
    throw new Error('Expected a single ## Details section after the summary')
  if (body.some(isDetails)) throw new Error('Duplicate ## Details section')
  if (hasDefinition(root)) return resolveReferences(root)
  if (!marker) return { summary, details: '' }
  return { summary, details: portableDetails(trimBlankLines(source.slice(offsets(marker)[1]))) }
}

export function stampRelease(input: string, version: string) {
  return input.replace(/\bNEXT_RELEASE\b/g, version)
}

export function formatNotes(source: string) {
  const result = Bun.spawnSync([process.execPath, 'fmt', '--stdin-filepath=release.mdx'], {
    stdin: Buffer.from(source),
    stdout: 'pipe',
    stderr: 'pipe'
  })
  if (result.exitCode) throw new Error('Cannot format release notes: ' + result.stderr.toString())
  return result.stdout.toString().trimEnd()
}

/** Preserve parsed Markdown code ranges; encode MDX syntax only in prose. */
export function renderMarkdown(source: string) {
  const root = parser.parse(source)
  const code: [number, number][] = []
  visit(root, source, code)
  const entities: Record<string, string> = {
    '<': '&lt;',
    '>': '&gt;',
    '{': '&#123;',
    '}': '&#125;'
  }
  return source.replace(
    /^#{1,3} |^([ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+|>[ \t]*)*>[ \t]*)|^(?:import|export)(?=\s)|[<>{}]/gm,
    (token, quote, offset) => {
      if (code.some(([start, end]) => start <= offset && offset < end)) return token
      if (token === 'import' || token === 'export')
        throw new Error('Release content must not contain executable MDX')
      return quote ?? (token.startsWith('#') ? '## ' : entities[token])
    }
  )
}
