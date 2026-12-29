import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Candidate } from './release/stable.js'
import { runBun } from './run-bun.js'

const docs = 'website/content/docs/releases'
const read = (dir: string, path: string) => readFileSync(join(dir, path), 'utf8')
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })
const slug = (entry: Candidate) => (entry.package === 'ui' ? 'ui-' : '') + entry.version
const link = (entry: Candidate) =>
  '- [' +
  (entry.package === 'ui' ? 'UI ' : '') +
  entry.version +
  '](/docs/releases/' +
  slug(entry) +
  ')'

const entities: Record<string, string> = {
  '### ': '## ',
  '<': '&lt;',
  '>': '&gt;',
  '{': '&#123;',
  '}': '&#125;'
}

function renderMarkdown(notes: string) {
  let fence = ''
  return notes
    .split('\n')
    .map((line) => {
      const text = line.replace(/^[ \t]*(?:> *)*/, '')
      if (fence) {
        if (
          text.startsWith(fence) &&
          text
            .trimEnd()
            .split('')
            .every((char) => char === fence[0])
        )
          fence = ''
        return line
      }
      fence = /^(`{3,}|~{3,})/.exec(text)?.[0] ?? ''
      if (fence) return line
      // Match paired backtick runs before escaping prose. Leave Markdown quote prefixes intact.
      return line.replace(
        /^([ \t]*(?:> *)+)|(`+)(?!`)[^\n]*?(?<!`)\2(?!`)|^### |[<>{}]/g,
        (token, quote) => quote ?? entities[token] ?? token
      )
    })
    .join('\n')
}

function page(entry: Candidate, date: string) {
  const title = 'Elysia MCP Adapter ' + (entry.package === 'ui' ? 'UI ' : '') + entry.version
  const published = 'Published ' + dateFormat.format(new Date(date)) + '.\n\n'
  const safe = renderMarkdown(entry.notes)
  return (
    '---\ntitle: ' +
    title +
    '\ndescription: Release notes for ' +
    title +
    '.\n---\n\n' +
    published +
    safe +
    '\n'
  )
}

export async function addPages(dir: string, entries: Candidate[], date: string) {
  const folder = join(dir, docs)
  const index = read(folder, 'index.mdx')
  const meta = JSON.parse(read(folder, 'meta.json'))
  for (const entry of entries) {
    const path = join(folder, slug(entry) + '.mdx')
    if (await Bun.file(path).exists()) throw new Error('Release page already exists: ' + path)
    await Bun.write(path, page(entry, date))
  }
  await Bun.write(
    join(folder, 'index.mdx'),
    index.replace(/^- \[/m, entries.map(link).join('\n') + '\n- [')
  )
  meta.pages.splice(1, 0, ...entries.map(slug))
  await Bun.write(join(folder, 'meta.json'), JSON.stringify(meta))
  await runBun(['fmt', 'meta.json'], folder)
}

function sectionNotes(pkg: Candidate['package'], section: string) {
  const [heading, ...lines] = section.trimEnd().split('\n')
  const match = /^\[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/.exec(heading ?? '')
  if (!match?.[1] || !match[2]) throw new Error('Invalid release heading: ' + heading)
  const [, release, date] = match
  const body = lines.join('\n').trim()
  if (new Date(date).toISOString().slice(0, 10) !== date || !/^[-*] \S/m.test(body))
    throw new Error('Invalid release notes for ' + release)
  const entry = {
    package: pkg,
    version: release,
    tag: (pkg === 'core' ? 'v' : 'ui-v') + release,
    notes: body
  }

  return { entry, date }
}

function verifyPage(folder: string, index: string, entry: Candidate, date: string) {
  const { package: pkg, version: release, notes: body } = entry
  const key = slug(entry)
  const actual = read(folder, key + '.mdx')
  if (pkg === 'core' && Bun.semver.order(release, '0.7.1') <= 0) {
    const historic =
      'Published ' + dateFormat.format(new Date(date)) + '.\n\n' + body.replace(/^### /gm, '## ')
    if (
      !index.includes(link(entry)) ||
      actual.replace(/^---\n[\s\S]*?\n---\n/, '').trim() !== historic
    )
      throw new Error('Historical release page mismatch: ' + key)
  } else if (actual !== page(entry, date) || !index.split('\n').includes(link(entry)))
    throw new Error('Generated release page mismatch: ' + key)
}

function verifyOrder(
  pkg: Candidate['package'],
  version: string,
  keys: string[],
  links: (string | undefined)[]
) {
  const expected = pkg === 'core' ? version : 'ui-' + version
  if (keys[0] !== expected && !(pkg === 'ui' && version === '0.1.0' && !keys.length))
    throw new Error('Missing release notes for ' + expected)
  if (
    keys.join('\n') !== links.filter((key) => key?.startsWith('ui-') === (pkg === 'ui')).join('\n')
  )
    throw new Error('Incorrect release order for ' + pkg)
}

export function checkNotes(dir: string): Candidate[] {
  const folder = join(dir, docs)
  const index = read(folder, 'index.mdx')
  const { pages } = JSON.parse(read(folder, 'meta.json')) as { pages: string[] }
  const links = [...index.matchAll(/^- \[.+?\]\(\/docs\/releases\/([^)]+)\)/gm)].map((m) => m[1])
  if (pages.join('\n') !== ['index', ...links].join('\n'))
    throw new Error('Release index and navigation differ')
  const notes: Candidate[] = []
  for (const pkg of ['core', 'ui'] as const) {
    const path = pkg === 'core' ? dir : join(dir, 'packages/ui')
    const { version } = JSON.parse(read(path, 'package.json'))
    const sections = read(path, 'CHANGELOG.md').split(/^## /m).slice(1)
    const keys: string[] = []
    for (const section of sections) {
      const { entry, date } = sectionNotes(pkg, section)
      const key = slug(entry)
      if (keys.includes(key)) throw new Error('Duplicate release ' + key)
      verifyPage(folder, index, entry, date)
      keys.push(key)
      notes.push(entry)
    }
    verifyOrder(pkg, version, keys, links)
  }
  return notes
}

if (import.meta.main) {
  const [command, tag] = Bun.argv.slice(2)
  const notes = checkNotes(join(import.meta.dirname, '..'))
  if (command === 'render') {
    const entry = notes.find((note) => note.tag === tag)
    if (!entry) throw new Error('Unknown release tag: ' + tag)
    console.log(entry.notes)
  } else if (command !== 'check' || tag !== undefined)
    throw new Error('Usage: release-notes.ts check | render <tag>')
}
