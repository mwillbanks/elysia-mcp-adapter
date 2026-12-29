import parseChangeset from '@changesets/parse'
import { parseReleaseSummary } from './markdown.js'

const releasePackages = new Set([
  '@mwillbanks/elysia-mcp-adapter',
  '@mwillbanks/elysia-mcp-adapter-ui'
])

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim())
  return result.stdout.toString()
}

function validateRelease(name: string, type: string): void {
  if (!releasePackages.has(name)) throw new Error('Unknown release package: ' + name)
  if (type === 'none') throw new Error('Use an empty changeset instead of bump type none')
}

function validateChangeset(path: string, content: string): void {
  try {
    if (!/^---[ \t]*\r?\n/.test(content)) throw new Error('Expected Changesets frontmatter')
    const { releases, summary } = parseChangeset(content)
    for (const { name, type } of releases) validateRelease(name, type)
    if (releases.length > 0) {
      if (!summary) throw new Error('Add a release notes summary')
      parseReleaseSummary(summary)
    } else if (summary.trim()) throw new Error('Leave empty changeset bodies blank')
  } catch (error) {
    throw new Error(path + ': ' + (error instanceof Error ? error.message : String(error)))
  }
}

export function isChangeset(path: string): boolean {
  return (
    /^\.changeset\/[^./][^/]*\.md$/.test(path) &&
    !/^\.changeset\/README\.md$/i.test(path) &&
    !/^\.changeset\/(?:AGENTS|CLAUDE|GEMINI)\.md$/.test(path)
  )
}

export async function readChanges(
  base: string,
  head: string,
  cwd = process.cwd()
): Promise<string[]> {
  const commit = (ref: string) =>
    git(cwd, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim()
  const headCommit = commit(head)
  if (git(cwd, 'ls-tree', headCommit, '--', '.changeset/pre', '.changeset/pre.json')) {
    throw new Error(
      'Unsupported .changeset/pre or .changeset/pre.json; use stable top-level changesets.'
    )
  }
  const mergeBase = git(cwd, 'merge-base', commit(base), headCommit).trim()
  const diff = git(
    cwd,
    'diff',
    '--find-renames=100%',
    '--diff-filter=A',
    '--name-only',
    '-z',
    mergeBase,
    headCommit,
    '--',
    '.changeset/'
  )
  const paths = diff.split('\0').filter(isChangeset)
  if (paths.length > 1)
    throw new Error('Add one changeset for the complete PR, not individual fixes')
  if (paths.length) {
    const changedPending = git(
      cwd,
      'diff',
      '--no-renames',
      '--diff-filter=MDT',
      '--name-only',
      '-z',
      mergeBase,
      headCommit,
      '--',
      '.changeset/'
    )
      .split('\0')
      .filter(isChangeset)
    if (changedPending.length)
      throw new Error('Add a new changeset without replacing or modifying pending changesets')
  }
  for (const path of paths) {
    const entries = git(cwd, '--literal-pathspecs', 'ls-tree', headCommit, '--', path)
    if (!/^100(644|755) blob /.test(entries)) throw new Error(path + ': expected a regular file')
    const content = git(cwd, 'show', headCommit + ':' + path)
    validateChangeset(path, content)
  }
  return paths
}

if (import.meta.main) {
  const [base, head] = Bun.argv.slice(2)
  try {
    if (!base || !head) throw new Error('Usage: changes.ts <target ref> <head ref>')
    if ((await readChanges(base, head)).length === 0) {
      throw new Error('Add a new changeset. Run bun run release:add --empty for non-release work.')
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
