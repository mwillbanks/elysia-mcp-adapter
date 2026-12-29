import { afterEach, expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addPages, checkNotes } from '../../scripts/release-notes.js'
import { prepareStable } from '../../scripts/release/stable.js'

const core = '@mwillbanks/elysia-mcp-adapter'
const docs = 'website/content/docs/releases'
const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

// Integration fixture: verify Changesets sees the real introducing commit in its scratch workspace.
async function fixture(changes: string) {
  const dir = await mkdtemp(join(tmpdir(), 'stable-test-'))
  dirs.push(dir)
  await Bun.write(join(dir, docs, 'meta.json'), JSON.stringify({ pages: ['index', '0.7.1'] }))
  await Bun.write(join(dir, docs, 'index.mdx'), '- [0.7.1](/docs/releases/0.7.1) — History.\n')
  await Bun.write(join(dir, docs, '0.7.1.mdx'), 'Published December 21, 2026.\n\n- History.\n')
  await Bun.write(
    join(dir, 'CHANGELOG.md'),
    '# Changelog\n\n## [0.7.1] - 2026-12-21\n\n- History.\n'
  )
  await Bun.write(join(dir, 'packages/ui/CHANGELOG.md'), '# UI\n')
  await Bun.write(
    join(dir, 'package.json'),
    JSON.stringify({ name: core, version: '0.7.1', workspaces: ['packages/fixture'] })
  )
  await Bun.write(
    join(dir, 'packages/fixture/package.json'),
    JSON.stringify({ name: 'fixture', private: true, version: '1.0.0' })
  )
  await Bun.write(
    join(dir, 'packages/ui/package.json'),
    JSON.stringify({ name: core + '-ui', version: '0.1.0', peerDependencies: { [core]: '^0.7.1' } })
  )
  await Bun.write(
    join(dir, '.changeset/config.json'),
    JSON.stringify({ changelog: './fixture.cjs', baseBranch: 'main', commit: false })
  )
  await Bun.write(
    join(dir, '.changeset/fixture.cjs'),
    `
    module.exports = {
      getReleaseLine: async ({summary,commit}) => '- ' + (commit?.slice(0,7) ?? 'auto') + ' Thanks @fixture! ' + summary,
      getDependencyReleaseLine: async () => ''
    }
  `
  )
  if (changes)
    await Bun.write(
      join(dir, '.changeset/note.md'),
      '---\n' + changes + '\n---\n\nRender <Widget> and {safe}.\n'
    )
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(['git', ...args], {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-12-29T00:00:00Z',
        GIT_COMMITTER_DATE: '2026-12-29T00:00:00Z'
      }
    })
    if (result.exitCode) throw new Error(result.stderr.toString())
    return result.stdout.toString().trim()
  }
  git('init', '-b', 'main')
  const commit = (message: string) => {
    git('add', '-A')
    git(
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--allow-empty',
      '--no-verify',
      '-m',
      message
    )
    return git('rev-parse', 'HEAD')
  }
  const sha = commit('Add note')
  return { dir, git, commit, sha: sha.slice(0, 7) }
}

const patch = '"' + core + '": patch'
const minor = '"' + core + '": minor'
const ui = '"' + core + '-ui": minor'
test.each([
  ['', []],
  [' ', []],
  [patch, ['v0.7.2']],
  [ui, ['ui-v0.2.0']],
  [minor, ['v0.8.0', 'ui-v0.1.1']],
  [minor + '\n' + ui, ['v0.8.0', 'ui-v0.2.0']]
] as const)('prepares stable changes %s', async (changes, tags) => {
  const { dir, sha } = await fixture(changes)
  const checks: string[] = []
  const candidates = await prepareStable(dir, async (_, versions) => {
    checks.push(...versions)
  })
  expect(candidates.map((c) => c.tag)).toEqual([...tags])
  expect(checks).toEqual(
    changes.includes(minor) ? ['0.8.0', '0.7.1'] : changes === ui ? ['0.7.1'] : []
  )
  if (!tags.length) return
  expect(candidates[0]?.notes).toContain(sha + ' Thanks @fixture!')
  expect(checkNotes(dir)).toContainEqual(candidates[0]!)
  const manifest = await Bun.file(join(dir, 'packages/ui/package.json')).json()
  expect(manifest.peerDependencies[core]).toBe(
    changes.includes(minor) ? '^0.7.1 || ^0.8.0' : '^0.7.1'
  )
  const index = await Bun.file(join(dir, docs, 'index.mdx')).text()
  expect(index).toContain('[0.7.1](/docs/releases/0.7.1)')
  const page = join(dir, docs, tags[0]!.replace('v', '') + '.mdx')
  const content = await Bun.file(page).text()
  expect(content).toContain('Published December 29, 2026.')
  expect(content).toContain('&lt;Widget&gt; and &#123;safe&#125;')
  await Bun.write(page, content + 'edit')
  expect(() => checkNotes(dir)).toThrow('page')
})

test('UI-only preparation builds local declarations but checks the published core', async () => {
  const { dir } = await fixture(ui)
  const file = Bun.file(join(dir, 'package.json'))
  await Bun.write(
    file,
    JSON.stringify({ ...(await file.json()), scripts: { build: 'bun build.ts' } })
  )
  await Bun.write(join(dir, 'build.ts'), "await Bun.write('dist/index.d.ts', 'export {}')")
  await Bun.write(
    join(dir, 'scripts/check-packed-ui-consumer.ts'),
    `if (!(await Bun.file('dist/index.d.ts').exists())) throw new Error('Missing local core declarations')
    await Bun.write('checked.json', JSON.stringify(Bun.argv.slice(2)))`
  )
  await prepareStable(dir)
  expect(await Bun.file(join(dir, 'checked.json')).json()).toEqual(['--core', '0.7.1'])
})

test('failed peer qualification leaves original versions and pending changes intact', async () => {
  const { dir } = await fixture(minor)
  await expect(
    prepareStable(dir, async () => {
      throw new Error('incompatible UI')
    })
  ).rejects.toThrow('incompatible UI')
  expect((await Bun.file(join(dir, 'package.json')).json()).version).toBe('0.7.1')
  expect(await Bun.file(join(dir, '.changeset/note.md')).exists()).toBe(true)
})

test('replays from identical inputs', async () => {
  const first = await fixture(minor)
  const second = await fixture(minor)
  const qualify = async () => {}
  expect(await prepareStable(first.dir, qualify)).toEqual(await prepareStable(second.dir, qualify))
  for (const path of [
    'bun.lock',
    'CHANGELOG.md',
    'packages/ui/CHANGELOG.md',
    docs + '/index.mdx',
    docs + '/meta.json'
  ]) {
    expect(await Bun.file(join(first.dir, path)).text()).toBe(
      await Bun.file(join(second.dir, path)).text()
    )
  }
})

test('preserves quoted text and code while escaping MDX prose', async () => {
  const { dir } = await fixture('')
  const notes = [
    '### Patch Changes',
    '',
    '- `<inline>{value}` and <Widget>',
    '',
    '  > A {quoted} expression.',
    '',
    '  ```tsx',
    '  const view = <Widget value={1} />',
    '  ### not a heading',
    '  ```',
    '',
    '  ~~~json',
    '  {"x":true}',
    '  ~~~',
    '',
    '  Render {value}.'
  ].join('\n')
  await addPages(dir, [{ package: 'core', version: '0.7.2', tag: 'v0.7.2', notes }], '2026-12-29')
  const content = await Bun.file(join(dir, docs, '0.7.2.mdx')).text()
  expect(content).toContain(
    notes
      .replace('### Patch', '## Patch')
      .replaceAll('~~~', '```')
      .replace('{"x":true}', '{ "x": true }')
      .replace('and <Widget>', 'and &lt;Widget&gt;')
      .replace('{quoted}', '&#123;quoted&#125;')
      .replace('Render {value}', 'Render &#123;value&#125;')
  )
})

test('checks formatted summaries with and without expanded notes', async () => {
  const { dir } = await fixture(minor)
  for (const [name, bump, extra] of [
    ['note', minor, ''],
    ['ui', ui, '\n\n## Details\n\nMore information.']
  ]) {
    await Bun.write(
      join(dir, '.changeset', name + '.md'),
      '---\n' + bump + '\n---\n\nFix *rendering* in __widgets__.' + extra + '\n'
    )
  }
  const candidates = await prepareStable(dir, async () => {})
  expect(candidates).toHaveLength(2)
  for (const candidate of candidates) {
    expect(candidate.notes).toContain('Fix _rendering_ in **widgets**.')
    expect(checkNotes(dir)).toContainEqual(candidate)
  }
  const page = join(dir, docs, 'ui-0.2.0.mdx')
  await Bun.write(page, (await Bun.file(page).text()).replace('widgets', 'unrelated'))
  expect(() => checkNotes(dir)).toThrow('page mismatch')
})

test('resolves references per changeset before separating summaries from details', async () => {
  const { dir } = await fixture(patch)
  for (const name of ['note', 'second']) {
    await Bun.write(
      join(dir, '.changeset', name + '.md'),
      '---\n' +
        patch +
        '\n---\n\n[API][api] is supported.\n\n## Details\n\n' +
        'Read [API][].\n\n[api]: https://example.com/' +
        name +
        '\n'
    )
  }
  const [candidate] = await prepareStable(dir, async () => {})
  const changelog = await Bun.file(join(dir, 'CHANGELOG.md')).text()
  for (const name of ['note', 'second']) {
    const link = '[API](https://example.com/' + name + ')'
    expect(changelog).toContain(link + ' is supported.')
    expect(candidate!.notes).toContain('Read ' + link + '.')
  }
  expect(changelog).not.toContain('Read ')
  expect(checkNotes(dir)).toContainEqual(candidate!)
})

test('keeps changelogs concise and expands only the affected package notes', async () => {
  const { dir } = await fixture(minor + '\n' + ui)
  const note = join(dir, '.changeset/note.md')
  await Bun.write(
    note,
    '---\n' +
      minor +
      '\n---\n\nShip a feature in NEXT_RELEASE.\n\n## Details\n\n' +
      '## Migration\n\nKeep NEXT_RELEASE_TAG unchanged. Available since NEXT_RELEASE.\n\n' +
      '| Option | Value |\n| --- | --- |\n| mode | safe |\n\n' +
      '`'.repeat(3) +
      'ts\n## not a release boundary\nconst value = { safe: true }\n' +
      '`'.repeat(3) +
      '\n'
  )
  await Bun.write(join(dir, '.changeset/ui.md'), '---\n' + ui + '\n---\n\nShip UI support.\n')
  const candidates = await prepareStable(dir, async () => {})
  const coreNotes = candidates.find((entry) => entry.package === 'core')!.notes
  const uiNotes = candidates.find((entry) => entry.package === 'ui')!.notes
  const changelog = await Bun.file(join(dir, 'CHANGELOG.md')).text()
  expect(changelog).toContain('Ship a feature in 0.8.0.')
  expect(changelog).not.toContain('## Migration')
  expect(coreNotes).toContain('## Migration')
  expect(coreNotes).toContain('Available since 0.8.0.')
  expect(coreNotes).toContain('NEXT_RELEASE_TAG')
  expect(coreNotes).toContain('## not a release boundary')
  expect(uiNotes).not.toContain('## Migration')
  expect(checkNotes(dir)).toContainEqual(candidates.find((entry) => entry.package === 'core')!)
  expect(checkNotes(dir)).toContainEqual(candidates.find((entry) => entry.package === 'ui')!)
})

test('accumulated identical summaries retain each package and changeset details', async () => {
  const { dir } = await fixture(minor)
  const summary = 'Improve compatibility.'
  for (const [name, releases, details] of [
    ['note', minor, 'First adapter change.'],
    ['adapter', patch, 'Second adapter change.'],
    ['ui', ui, 'Independent UI change.']
  ]) {
    await Bun.write(
      join(dir, '.changeset', name + '.md'),
      '---\n' + releases + '\n---\n\n' + summary + '\n\n## Details\n\n' + details + '\n'
    )
  }
  const candidates = await prepareStable(dir, async () => {})
  const adapter = candidates.find((entry) => entry.package === 'core')!
  const interfaceNotes = candidates.find((entry) => entry.package === 'ui')!
  expect(adapter.notes).toContain(summary)
  expect(adapter.notes).toContain('First adapter change.')
  expect(adapter.notes).toContain('Second adapter change.')
  expect(adapter.notes).not.toContain('Independent UI change.')
  expect(interfaceNotes.notes).toContain(summary)
  expect(interfaceNotes.notes).toContain('Independent UI change.')
  expect(interfaceNotes.notes).not.toContain('First adapter change.')
  expect(interfaceNotes.notes).not.toContain('Second adapter change.')
  expect(checkNotes(dir)).toContainEqual(adapter)
  expect(checkNotes(dir)).toContainEqual(interfaceNotes)
})

test.each(['index-only', 'meta-only', 'both', 'duplicate-history'])(
  'rejects %s navigation before writing either paired page',
  async (mode) => {
    const { dir } = await fixture('')
    const indexPath = join(dir, docs, 'index.mdx')
    const metaPath = join(dir, docs, 'meta.json')
    const index = await Bun.file(indexPath).text()
    const meta = await Bun.file(metaPath).json()
    const key = mode === 'duplicate-history' ? '0.7.1' : 'ui-0.2.0'
    if (mode !== 'meta-only')
      await Bun.write(
        indexPath,
        index + '- [Another label](/docs/releases/' + key + ') — Preserved description.\n'
      )
    if (mode !== 'index-only') {
      meta.pages.push(key)
      await Bun.write(metaPath, JSON.stringify(meta))
    }
    const original = await Promise.all([indexPath, metaPath].map((path) => Bun.file(path).text()))
    const historyPath = join(dir, docs, '0.7.1.mdx')
    const history = await Bun.file(historyPath).text()
    let formatted = false
    const entries = [
      { package: 'core' as const, version: '0.8.0', tag: 'v0.8.0', notes: '- Core.' },
      { package: 'ui' as const, version: '0.2.0', tag: 'ui-v0.2.0', notes: '- UI.' }
    ]
    await expect(
      addPages(dir, entries, '2026-12-29', async () => {
        formatted = true
        return ''
      })
    ).rejects.toThrow('navigation')
    expect(formatted).toBe(false)
    expect(await Promise.all([indexPath, metaPath].map((path) => Bun.file(path).text()))).toEqual(
      original
    )
    expect(await Bun.file(historyPath).text()).toBe(history)
    expect(await Bun.file(join(dir, docs, '0.8.0.mdx')).exists()).toBe(false)
    expect(await Bun.file(join(dir, docs, 'ui-0.2.0.mdx')).exists()).toBe(false)
    expect(() => checkNotes(dir)).toThrow()
  }
)

test('paired pages preflight duplicates and roll back late failures before retry', async () => {
  const { dir } = await fixture('')
  const entries = [
    { package: 'core' as const, version: '0.8.0', tag: 'v0.8.0', notes: '- Core.' },
    { package: 'ui' as const, version: '0.2.0', tag: 'ui-v0.2.0', notes: '- UI.' }
  ]
  const paths = ['index.mdx', 'meta.json'].map((name) => join(dir, docs, name))
  const original = await Promise.all(paths.map((path) => Bun.file(path).text()))
  const uiPage = join(dir, docs, 'ui-0.2.0.mdx')
  await Bun.write(uiPage, 'Existing page.')
  await expect(addPages(dir, entries, '2026-12-29')).rejects.toThrow('already exists')
  expect(await Bun.file(join(dir, docs, '0.8.0.mdx')).exists()).toBe(false)
  await rm(uiPage)
  await expect(
    addPages(dir, entries, '2026-12-29', async () => {
      throw new Error('formatter failed')
    })
  ).rejects.toThrow('formatter failed')
  expect(await Promise.all(paths.map((path) => Bun.file(path).text()))).toEqual(original)
  expect(await Bun.file(join(dir, docs, '0.8.0.mdx')).exists()).toBe(false)
  expect(await Bun.file(uiPage).exists()).toBe(false)
  await addPages(dir, entries, '2026-12-29')
  expect(await Bun.file(uiPage).text()).toContain('title: Elysia MCP Adapter UI 0.2.0')
})

// Exercise the real route CLI, Git trees and Changesets generation. Stub only GitHub's API.
test('routes a generated bot PR and its squash merge with separate scan and replay bases', async () => {
  const { dir, git, commit } = await fixture(patch)
  const before = git('rev-parse', 'HEAD')
  const parent = commit('Update main')
  git('update-ref', 'refs/remotes/origin/main', parent)
  await prepareStable(dir)
  const head = commit('Bot candidate')
  const tree = git('rev-parse', 'HEAD^{tree}')
  const repository = 'owner/adapter'
  const bin = join(dir, '.git')
  const gh = join(bin, 'gh')
  await Bun.write(
    gh,
    `#!/bin/sh
case "$2" in
  repos/owner/adapter/commits/*/pulls*) echo "$PULLS" ;;
  repos/owner/adapter/git/commits/${head}) echo "$HEAD_DATA" ;;
  repos/owner/adapter/actions/runs/42) echo "$ORIGINAL" ;;
  *) exit 1 ;;
esac
`
  )
  await chmod(gh, 0o755)
  const pull = {
    head: { ref: 'changeset-release/main', sha: head, repo: { full_name: repository } },
    base: { ref: 'main' },
    user: { login: 'github-actions[bot]' }
  }
  const run = (env: Record<string, string>, ...args: string[]) => {
    const output = join(bin, 'github-output')
    writeFileSync(output, '')
    const result = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, '../../scripts/release/route.ts'), ...args],
      {
        cwd: dir,
        env: {
          ...process.env,
          PATH: bin + ':' + process.env.PATH,
          GITHUB_REPOSITORY: repository,
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_SHA: head,
          GITHUB_OUTPUT: output,
          GITHUB_RUN_ID: '43',
          SOURCE_SHA: head,
          RUN_ID: '',
          CHANNEL: '',
          RELEASE_TAG: '',
          PUSH_BEFORE: '',
          PULLS: JSON.stringify([pull]),
          HEAD_DATA: JSON.stringify({ parents: [{ sha: parent }], tree: { sha: tree } }),
          ...env
        }
      }
    )
    return result.exitCode ? result.stderr.toString() : readFileSync(output, 'utf8')
  }
  expect(run({}, 'verify-pr')).toContain('channel=stable')
  const merge = commit('Squash candidate')
  git('update-ref', 'refs/remotes/origin/main', merge)
  const merged = {
    GITHUB_SHA: merge,
    SOURCE_SHA: '',
    PUSH_BEFORE: before,
    GITHUB_EVENT_NAME: 'push',
    PULLS: JSON.stringify([{ ...pull, merged_at: '2026-12-29T00:00:00Z', merge_commit_sha: merge }])
  }
  expect(run({ ...merged, PUSH_BEFORE: merge })).toContain('Invalid push base')
  const output = run(merged)
  expect(output).toContain('channel=stable')
  expect(output).toContain('base=' + before)
  expect(output).toContain('sha=' + merge)
  expect(output).toContain('packages=core\n')
  commit('Save replay')
  expect(
    run({
      ...merged,
      HEAD_DATA: JSON.stringify({ parents: [{ sha: before }], tree: { sha: tree } })
    })
  ).toContain('Unverified release merge')
  commit('Save stale replay')
  expect(
    run({
      ...merged,
      HEAD_DATA: JSON.stringify({ parents: [{ sha: parent }], tree: { sha: before } })
    })
  ).toContain('Unverified release merge')
  const original = {
    id: 42,
    path: '.github/workflows/release.yml',
    event: 'push',
    repository: { full_name: repository },
    head_branch: 'main',
    head_sha: parent
  }
  const recover = (fields: object) =>
    run({
      SOURCE_SHA: parent,
      PULLS: '[]',
      CHANNEL: 'canary',
      RUN_ID: '42',
      ORIGINAL: JSON.stringify({ ...original, ...fields })
    })
  expect(recover({})).toContain('run-id=42')
  for (const fields of [
    { id: 43 },
    { path: '.github/workflows/ci.yml' },
    { event: 'pull_request' },
    { repository: { full_name: 'fork/adapter' } },
    { head_branch: 'next' },
    { head_sha: merge }
  ]) {
    expect(recover(fields)).toContain('Original run does not match')
  }
})
