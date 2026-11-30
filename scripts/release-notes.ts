import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const docs = 'website/content/docs/releases'
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')
const { name, version } = JSON.parse(read('package.json')) as { name: string; version: string }
const manifest = JSON.parse(read('.release-please-manifest.json')) as Record<string, string>

if (manifest['.'] !== version) {
  throw new Error('Package and Release Please versions must match')
}

const changelog = read('CHANGELOG.md')
const sections = changelog.split(/^## /m).slice(1)
if (sections.shift()?.trimEnd().split('\n')[0] !== '[Unreleased]') {
  throw new Error('Start CHANGELOG.md with an Unreleased section')
}

const index = read(docs + '/index.mdx')
const { pages } = JSON.parse(read(docs + '/meta.json')) as { pages: string[] }
const notes = new Map<string, { date: string; body: string }>()
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

for (const section of sections) {
  const [heading, ...lines] = section.trimEnd().split('\n')
  const match = /^\[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/.exec(heading ?? '')
  if (!match) throw new Error('Invalid release heading in CHANGELOG.md: ' + heading)
  const [, release, date] = match
  if (release === undefined || date === undefined || notes.has(release)) {
    throw new Error('Duplicate or invalid release heading in CHANGELOG.md: ' + heading)
  }

  const day = new Date(date)
  const body = lines.join('\n').trim()
  if (
    Number.isNaN(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date ||
    !/^- \S/m.test(body)
  ) {
    throw new Error('Add a valid date and reviewed notes for ' + release)
  }

  if (!index.includes('[' + release + '](/docs/releases/' + release + ')')) {
    throw new Error('Link to ' + release + ' from the release notes index')
  }

  const page = read(docs + '/' + release + '.mdx')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .trim()
  const expectedPage =
    'Published ' + dateFormat.format(day) + '.\n\n' + body.replace(/^### /gm, '## ')
  if (page !== expectedPage)
    throw new Error('Match the release notes page to CHANGELOG.md for ' + release)
  notes.set(release, { date, body })
}

const current = notes.get(version)
if (notes.keys().next().value !== version || !current) {
  throw new Error('Add reviewed notes for ' + version + ' directly after Unreleased')
}
if (pages.join('\n') !== ['index', ...notes.keys()].join('\n')) {
  throw new Error('List the release notes pages in changelog order in meta.json')
}

const [command, tag] = process.argv.slice(2)
if (command === 'render') {
  const expected = name.replace(/^@[^/]+\//, '') + '-v' + version
  if (tag !== expected) throw new Error('Release tag must match ' + expected)
  console.log('## ' + version + ' - ' + current.date + '\n\n' + current.body)
} else if (command !== 'check' || tag !== undefined) {
  throw new Error('Usage: release-notes.ts check | render <tag>')
}
