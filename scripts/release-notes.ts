import { readFileSync } from 'node:fs'
import { unlink, writeFile } from 'node:fs/promises'
import { formatNotes, renderMarkdown } from './release/markdown.js'
import { releaseTitle } from './release/title.js'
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

function page(entry: Candidate, date: string) {
  const title = releaseTitle(slug(entry))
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

function navigation(index: string, pages: unknown): string[] {
  const links = [...index.matchAll(/^- \[.+?\]\(\/docs\/releases\/([^)]+)\)/gm)].map(
    (match) => match[1]!
  )
  if (
    !Array.isArray(pages) ||
    new Set(pages).size !== pages.length ||
    !Bun.deepEquals(pages, ['index', ...links], true)
  )
    throw new Error('Release index and navigation differ or contain duplicate entries')
  return links
}

export async function addPages(
  dir: string,
  entries: Candidate[],
  date: string,
  formatMeta = (folder: string) => runBun(['fmt', 'meta.json'], folder)
) {
  if (!entries.length) return
  const folder = join(dir, docs)
  const indexPath = join(folder, 'index.mdx')
  const metaPath = join(folder, 'meta.json')
  const index = read(folder, 'index.mdx')
  const originalMeta = read(folder, 'meta.json')
  const meta = JSON.parse(originalMeta)
  const links = navigation(index, meta.pages)
  if (!links.length) throw new Error('Invalid release navigation')
  if (entries.some((entry) => links.includes(slug(entry))))
    throw new Error('Release navigation already exists')
  const files = entries.map((entry) => ({
    path: join(folder, slug(entry) + '.mdx'),
    content: page({ ...entry, notes: formatNotes(renderMarkdown(entry.notes)) }, date)
  }))
  if (new Set(files.map(({ path }) => path)).size !== files.length)
    throw new Error('Duplicate release page')
  for (const { path } of files) {
    if (await Bun.file(path).exists()) throw new Error('Release page already exists: ' + path)
  }
  const created: string[] = []
  try {
    for (const { path, content } of files) {
      await writeFile(path, content, { flag: 'wx' })
      created.push(path)
    }
    await writeFile(indexPath, index.replace(/^- \[/m, entries.map(link).join('\n') + '\n- ['))
    meta.pages.splice(1, 0, ...entries.map(slug))
    await writeFile(metaPath, JSON.stringify(meta))
    await formatMeta(folder)
  } catch (error) {
    await Promise.all([
      writeFile(indexPath, index),
      writeFile(metaPath, originalMeta),
      ...created.map((path) => unlink(path))
    ])
    throw error
  }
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

function verifyHistory(actual: string, index: string, entry: Candidate, date: string) {
  const historic =
    'Published ' +
    dateFormat.format(new Date(date)) +
    '.\n\n' +
    entry.notes.replace(/^### /gm, '## ')
  if (
    !index.includes(link(entry)) ||
    actual.replace(/^---\n[\s\S]*?\n---\n/, '').trim() !== historic
  )
    throw new Error('Historical release page mismatch: ' + slug(entry))
  return entry
}

function matchesOverview(notes: string, overview: string) {
  const matches = (text: string) => notes === text || notes.startsWith(text + '\n\n')
  // Avoid starting the formatter for pages that already match the changelog.
  return matches(overview) || matches(formatNotes(overview))
}

function verifyPage(folder: string, index: string, entry: Candidate, date: string) {
  const { package: pkg, version: release } = entry
  const key = slug(entry)
  const actual = read(folder, key + '.mdx')
  if (pkg === 'core' && Bun.semver.order(release, '0.7.1') <= 0)
    return verifyHistory(actual, index, entry, date)
  const prefix = 'Published ' + dateFormat.format(new Date(date)) + '.\n\n'
  const content = actual.replace(/^---\n[\s\S]*?\n---\n\n/, '')
  if (!content.startsWith(prefix)) throw new Error('Generated release page mismatch: ' + key)
  const expanded = { ...entry, notes: content.slice(prefix.length).trimEnd() }
  const overview = renderMarkdown(entry.notes)
  if (
    !matchesOverview(expanded.notes, overview) ||
    actual !== page(expanded, date) ||
    !index.split('\n').includes(link(entry))
  )
    throw new Error('Generated release page mismatch: ' + key)
  return expanded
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
  const links = navigation(index, pages)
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
      const expanded = verifyPage(folder, index, entry, date)
      keys.push(key)
      notes.push(expanded)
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
