import parseChangeset from '@changesets/parse'
import { isChangeset } from './changes.js'
import { readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { addPages, checkNotes } from '../release-notes.js'
import { runBun } from '../run-bun.js'
import { withReleaseWorkspace } from './workspace.js'
import { parseReleaseSummary, renderMarkdown, stampRelease } from './markdown.js'

export type Candidate = { package: 'core' | 'ui'; version: string; tag: string; notes: string }
const cli = fileURLToPath(import.meta.resolve('@changesets/cli/bin.js'))
const core = '@mwillbanks/elysia-mcp-adapter'
const ui = 'packages/ui'
const manifest = (dir: string, path = '') => Bun.file(join(dir, path, 'package.json'))
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'

async function plan(dir: string) {
  return withReleaseWorkspace(dir, async (work) => {
    // Discover authored bumps first. An incompatible peer must not trigger Changesets' automatic major.
    const config = Bun.file(join(work, '.changeset/config.json'))
    await Bun.write(config, json({ ...(await config.json()), changelog: false }))
    const file = manifest(work, ui)
    const data = await file.json()
    delete data.peerDependencies[core]
    await Bun.write(file, json(data))
    await runBun([cli, 'version', '--allow-no-changes'], work)
    return {
      core: (await manifest(work, 'packages/core').json()).version as string,
      ui: (await file.json()).version as string
    }
  })
}

async function qualify(dir: string, versions: string[]) {
  // --core skips packing local core, but UI prepack still needs its declarations.
  if (versions.length === 1) await runBun(['run', 'build'], dir)
  const args = versions.length === 2 ? ['--also-core', versions[1]!] : ['--core', versions[0]!]
  await runBun(['scripts/check-packed-ui-consumer.ts', ...args], dir)
}

function summarySource(source: string, summary: string) {
  const header = /^---[ \t]*\r?\n[\s\S]*?\r?\n---/.exec(source)?.[0]
  if (!header) throw new Error('Missing changeset frontmatter')
  return header + '\n\n' + summary + '\n'
}

async function releaseDetails(work: string) {
  const details = new Map<string, string[]>()
  const summaries = new Set<string>()
  const directory = join(work, '.changeset')
  for (const name of (await readdir(directory)).sort()) {
    if (!isChangeset('.changeset/' + name)) continue
    const path = join(directory, name)
    const source = await Bun.file(path).text()
    const change = parseChangeset(source)
    if (!change.releases.length) continue
    const note = parseReleaseSummary(change.summary)
    if (summaries.has(note.summary)) throw new Error('Duplicate release summary')
    summaries.add(note.summary)
    for (const { name } of change.releases) {
      if (note.details) details.set(name, [...(details.get(name) ?? []), note.details])
    }
    await Bun.write(path, summarySource(source, note.summary))
  }
  return details
}

function generatedNotes(generated: string, version: string) {
  const heading = '## ' + version + '\n'
  if (!generated.includes(heading)) throw new Error('Missing Changesets notes for ' + version)
  const notes = generated.split(heading)[1]!.split(/^## /m)[0]!.trim()
  return stampRelease(
    notes
      .split('\n### ')
      .map((group) => {
        const [title, ...entries] = group.split(/\n+- /)
        return [title, ...entries.map((entry) => entry.trimEnd()).sort()].join('\n\n- ')
      })
      .join('\n### '),
    version
  )
}

async function candidateFiles(
  dir: string,
  work: string,
  peer: string,
  date: string,
  details: Map<string, string[]>
) {
  const candidates: Candidate[] = []
  const files = new Map<string, string>()
  for (const pkg of ['core', 'ui'] as const) {
    const target = pkg === 'core' ? dir : join(dir, ui)
    const original = await manifest(target).json()
    const source = join(work, 'packages', pkg)
    const { version } = await manifest(source).json()
    if (version === original.version) continue
    if (pkg === 'ui') original.peerDependencies[core] = peer
    files.set(join(target, 'package.json'), json({ ...original, version }))
    const generated = await Bun.file(join(source, 'CHANGELOG.md')).text()
    const notes = generatedNotes(generated, version)
    const previous = await Bun.file(join(target, 'CHANGELOG.md')).text()
    const offset = previous.search(/^## /m)
    const intro = offset < 0 ? previous : previous.slice(0, offset)
    const history = offset < 0 ? '' : '\n' + previous.slice(offset)
    files.set(
      join(target, 'CHANGELOG.md'),
      intro.trimEnd() + '\n\n## [' + version + '] - ' + date + '\n\n' + notes + '\n' + history
    )
    candidates.push({
      package: pkg,
      version,
      tag: (pkg === 'core' ? 'v' : 'ui-v') + version,
      notes: renderMarkdown(
        stampRelease([notes, ...(details.get(original.name) ?? [])].join('\n\n').trim(), version)
      )
    })
  }

  return { candidates, files }
}

async function stageManifests(files: Map<string, string>) {
  const saved = new Map<string, string>()
  for (const [path, content] of files) {
    if (!path.endsWith('package.json')) continue
    saved.set(path, await Bun.file(path).text())
    await Bun.write(path, content)
  }

  return saved
}

async function consumeChangesets(dir: string, work: string) {
  for (const file of await readdir(join(dir, '.changeset'), { withFileTypes: true })) {
    if (!file.isFile()) continue
    const entry = file.name
    if (entry.endsWith('.md') && !(await Bun.file(join(work, '.changeset', entry)).exists()))
      await unlink(join(dir, '.changeset', entry))
  }
}

async function addPeerPatch(work: string, version: string, range: string) {
  const path = join(work, '.changeset/adapter-peer-expansion.md')
  if (await Bun.file(path).exists()) throw new Error('Reserved peer changeset already exists')
  await Bun.write(
    path,
    '---\n"' +
      core +
      '-ui": patch\n---\n\nSupport adapter ' +
      version +
      ' while retaining ' +
      range +
      '.\n'
  )
}

/** Use a clean, disposable checkout. Discard it on any error; never reuse partially generated files. */
export async function prepareStable(dir: string, checkPeers = qualify): Promise<Candidate[]> {
  const current = await manifest(dir).json()
  const currentUi = await manifest(dir, ui).json()
  const proposed = await plan(dir)
  const coreChanged = proposed.core !== current.version
  const uiChanged = proposed.ui !== currentUi.version
  if (!coreChanged && !uiChanged) return []
  const range: string = currentUi.peerDependencies[core]
  const extend = !Bun.semver.satisfies(proposed.core, range)
  const peer = extend ? range + ' || ^' + proposed.core : range
  const gitDir = await runBun(['rev-parse', '--absolute-git-dir'], dir, 'git')
  const timestamp = await runBun(['log', '-1', '--format=%ct', 'HEAD'], dir, 'git')
  const date = new Date(Number(timestamp) * 1000).toISOString().slice(0, 10)
  return withReleaseWorkspace(dir, async (work) => {
    // Changesets looks up each changeset's introducing commit from the workspace root.
    await Bun.write(join(work, '.git'), 'gitdir: ' + gitDir + '\n')
    const scratch = manifest(work, ui)
    const metadata = await scratch.json()
    metadata.peerDependencies[core] = peer
    await Bun.write(scratch, json(metadata))
    if (extend && !uiChanged) {
      await addPeerPatch(work, proposed.core, range)
    }
    const details = await releaseDetails(work)
    await runBun([cli, 'version'], work)
    const { candidates, files } = await candidateFiles(dir, work, peer, date, details)
    const saved = await stageManifests(files)
    try {
      if (extend) await checkPeers(dir, [proposed.core, current.version])
      else if (!coreChanged) await checkPeers(dir, [current.version])
      await runBun(['install', '--lockfile-only', '--ignore-scripts'], dir)
    } catch (error) {
      for (const [path, content] of saved) await Bun.write(path, content)
      throw error
    }
    for (const [path, content] of files) if (!saved.has(path)) await Bun.write(path, content)
    await addPages(dir, candidates, date)
    const verified = checkNotes(dir)
    await consumeChangesets(dir, work)
    return candidates.map((candidate) => verified.find((entry) => entry.tag === candidate.tag)!)
  })
}

if (import.meta.main) console.log(JSON.stringify(await prepareStable(Bun.argv[2] ?? process.cwd())))
