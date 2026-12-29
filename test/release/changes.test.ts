import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readChanges } from '../../scripts/release/changes.js'
import { releaseWorkspacePaths, withReleaseWorkspace } from '../../scripts/release/workspace.js'

const cli = fileURLToPath(import.meta.resolve('@changesets/cli/bin.js'))
const root = join(import.meta.dirname, '../..')
const core = '@mwillbanks/elysia-mcp-adapter'
const ui = core + '-ui'
const pending = '.changeset/pending.md'
const added = '.changeset/added.md'
const change = (name: string, type = 'patch') =>
  '---\n"' + name + '": ' + type + '\n---\n\nRelease note.\n'
let fixtures: string

beforeAll(async () => {
  fixtures = await mkdtemp(join(tmpdir(), 'elysia-changesets-'))
})

afterAll(async () => {
  await rm(fixtures, { recursive: true, force: true })
})

function run(cwd: string, ...cmd: string[]): string {
  const result = Bun.spawnSync(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  if (result.exitCode !== 0) throw new Error(result.stderr.toString() + result.stdout.toString())
  return result.stdout.toString().trim()
}

function commit(cwd: string): string {
  run(cwd, 'git', 'add', '.')
  run(
    cwd,
    'git',
    '-c',
    'commit.gpgsign=false',
    '-c',
    'user.name=Release Test',
    '-c',
    'user.email=release@example.com',
    'commit',
    '--no-verify',
    '--allow-empty',
    '-m',
    'Fixture'
  )
  return run(cwd, 'git', 'rev-parse', 'HEAD')
}

async function repo() {
  const cwd = await mkdtemp(join(fixtures, 'repo-'))
  await mkdir(join(cwd, '.changeset'))
  run(cwd, 'git', 'init', '-b', 'main')
  return cwd
}

describe('changeset branch diff', () => {
  test.each([
    ['core only', change(core)],
    ['UI only', change(ui)],
    ['both packages', change(core).replace('\n---\n', '\n"' + ui + '": minor\n---\n')],
    ['explicit empty', '---\n---\n']
  ])('accepts %s', async (_, content) => {
    const cwd = await repo()
    await writeFile(join(cwd, pending), change(core))
    const base = commit(cwd)
    await writeFile(join(cwd, added), content)
    const head = commit(cwd)
    run(cwd, 'git', 'switch', '-c', 'target', base)
    await writeFile(join(cwd, added), change(ui, 'minor'))
    const target = commit(cwd)
    await expect(readChanges(target, head, cwd)).resolves.toEqual([added])
  })

  test.each([
    ['malformed', 'not a changeset', 'frontmatter'],
    ['invalid release type', change(core, 'breaking'), 'Could not parse'],
    ['unknown package', change('private-example'), 'Unknown release package'],
    ['missing notes', change(core).replace('Release note.', ''), 'release notes summary'],
    ['nonblank empty note', '---\n---\n\nRelease note.\n', 'empty changeset bodies blank']
  ])('rejects %s', async (_, content, diagnostic) => {
    const cwd = await repo()
    const base = commit(cwd)
    await writeFile(join(cwd, added), content)
    await expect(readChanges(base, commit(cwd), cwd)).rejects.toThrow(diagnostic)
  })

  test('rejects multiple new changesets for a single PR', async () => {
    const cwd = await repo()
    const base = commit(cwd)
    await writeFile(join(cwd, pending), change(core))
    await writeFile(join(cwd, added), change(ui))
    await expect(readChanges(base, commit(cwd), cwd)).rejects.toThrow('one changeset')
  })

  test.each(['modify', 'delete'])(
    'rejects a new entry that also changes pending notes through %s',
    async (operation) => {
      const cwd = await repo()
      await writeFile(join(cwd, pending), change(core))
      const base = commit(cwd)
      if (operation === 'delete') await rm(join(cwd, pending))
      else await writeFile(join(cwd, pending), change(core, 'minor'))
      await writeFile(join(cwd, added), change(ui))
      await expect(readChanges(base, commit(cwd), cwd)).rejects.toThrow('without replacing')
    }
  )

  test.each(['agents.md', 'claude.md', 'gemini.md'])(
    'validates lowercase %s as a changeset',
    async (name) => {
      const cwd = await repo()
      const base = commit(cwd)
      const path = '.changeset/' + name
      await writeFile(join(cwd, path), change(core))
      await expect(readChanges(base, commit(cwd), cwd)).resolves.toEqual([path])
    }
  )

  test.each(['pre', 'pre.json'])(
    'rejects %s even when the branch adds a valid changeset',
    async (path) => {
      const cwd = await repo()
      const base = commit(cwd)
      if (path === 'pre') {
        await mkdir(join(cwd, '.changeset/pre'))
        await writeFile(join(cwd, '.changeset/pre/pending.md'), change(core))
      } else {
        await writeFile(join(cwd, '.changeset/pre.json'), '{"mode":"pre","tag":"beta"}')
      }
      await writeFile(join(cwd, added), change(ui))
      await expect(readChanges(base, commit(cwd), cwd)).rejects.toThrow(
        'Unsupported .changeset/pre'
      )
    }
  )

  test.each(['pre', 'pre.json'])(
    'rejects on-disk %s before direct release workspace preparation',
    async (path) => {
      const cwd = await repo()
      if (path === 'pre') await mkdir(join(cwd, '.changeset/pre'))
      else await writeFile(join(cwd, '.changeset/pre.json'), '{"mode":"pre","tag":"beta"}')
      let entered = false
      await expect(
        withReleaseWorkspace(cwd, async () => {
          entered = true
        })
      ).rejects.toThrow('Unsupported .changeset/pre')
      expect(entered).toBeFalse()
    }
  )

  test('does not count edits to pending files or changeset documentation', async () => {
    const cwd = await repo()
    await writeFile(join(cwd, pending), change(core))
    const base = commit(cwd)
    await writeFile(join(cwd, pending), change(ui))
    for (const name of ['readme.md', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) {
      await writeFile(join(cwd, '.changeset', name), 'Changeset documentation')
    }
    await expect(readChanges(base, commit(cwd), cwd)).resolves.toEqual([])
  })
})

describe('Changesets workspace versioning', () => {
  test.each([
    ['core only', [core]],
    ['UI only', [ui]],
    ['both packages', [core, ui]]
  ])('versions %s through the CLI', async (_, targets) => {
    const cwd = await repo()
    const manifests = [
      'package.json',
      ...new Bun.Glob('{packages,examples}/*/package.json').scanSync(root)
    ]
    const before = new Map<string, string>()
    for (const path of manifests) {
      const contents = await readFile(join(root, path), 'utf8')
      before.set(path, contents)
      await mkdir(join(cwd, path, '..'), { recursive: true })
      await writeFile(join(cwd, path), contents)
    }
    const config = JSON.parse(await readFile(join(root, '.changeset/config.json'), 'utf8'))
    await writeFile(
      join(cwd, '.changeset/config.json'),
      JSON.stringify({ ...config, changelog: false })
    )
    const base = commit(cwd)
    run(
      cwd,
      process.execPath,
      join(root, 'scripts/release/add.ts'),
      '--patch',
      targets.join(','),
      '--message',
      'Release note.'
    )
    expect(await readChanges(base, commit(cwd), cwd)).toHaveLength(1)
    await withReleaseWorkspace(cwd, async (workspace) => {
      run(workspace, process.execPath, cli, 'version')
      for (const [source, target] of Object.entries(releaseWorkspacePaths)) {
        const manifest = await Bun.file(join(cwd, source, 'package.json')).json()
        const expectedVersion = targets.includes(manifest.name)
          ? manifest.version.replace(/\d+$/, (patch: string) => String(Number(patch) + 1))
          : manifest.version
        const { version } = await Bun.file(join(workspace, target, 'package.json')).json()
        expect(version).toBe(expectedVersion)
      }
    })
    for (const [path, contents] of before) {
      expect(await readFile(join(cwd, path), 'utf8')).toBe(contents)
    }
  })
})
