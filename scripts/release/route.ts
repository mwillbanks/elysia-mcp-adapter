import { appendFile } from 'node:fs/promises'
import { runBun } from '../run-bun.js'
import { prepareStable, type Candidate } from './stable.js'

const branch = 'changeset-release/main'
const bot = 'github-actions[bot]'
const commit = /^[0-9a-f]{40}$/
const historical = /^elysia-mcp-adapter-v\d+\.\d+\.\d+$/

type Version = {
  author: string
  branch: string
  sameRepository: boolean
  base: string
  merge: string
  parent: string
  matchesPlan: boolean
}

export type ReleaseEvent = {
  event: 'push' | 'workflow_dispatch'
  sha: string
  parent: string
  onMain: boolean
  channel?: string
  source?: string
  runId?: string
  tag?: string
  version?: Version
  legacy?: { name: string; version: string; tag_name: string; draft: boolean; prerelease: boolean }
}

function historicalRelease(tag: string, legacy: ReleaseEvent['legacy']): 'legacy' {
  if (
    historical.test(tag) &&
    legacy?.name === '@mwillbanks/elysia-mcp-adapter' &&
    tag === 'elysia-mcp-adapter-v' + legacy.version &&
    legacy.tag_name === tag &&
    legacy.draft === false &&
    legacy.prerelease === false
  )
    return 'legacy'
  throw new Error('Expected matching historical published adapter release')
}

function recovery(event: ReleaseEvent) {
  const { channel, source, runId, tag } = event
  if (!channel || channel === 'validate') {
    if (source || runId) throw new Error('Choose a recovery channel')
    return tag ? historicalRelease(tag, event.legacy) : 'validate'
  }
  if (runId && !/^[1-9]\d*$/.test(runId)) throw new Error('Invalid run ID')
  return recoverChannel(event)
}

function recoverChannel({ sha, version, channel, source, runId, tag }: ReleaseEvent) {
  if (tag || source !== sha) throw new Error('Invalid recovery selectors')
  if (channel === 'canary' && runId && !version) return 'canary'
  if (channel !== 'stable' || !version) throw new Error('Recovery does not match release evidence')
  return 'stable'
}

export function route(event: ReleaseEvent): 'validate' | 'canary' | 'stable' | 'legacy' {
  const { sha, parent, version } = event
  if (!event.onMain || !commit.test(sha) || !commit.test(parent))
    throw new Error('Expected immutable main revision')
  if (event.event === 'workflow_dispatch') {
    const selected = recovery(event)
    if (selected !== 'stable') return selected
  }
  if (!version) return 'canary'
  if (
    version.author !== bot ||
    version.branch !== branch ||
    !version.sameRepository ||
    version.base !== 'main' ||
    version.merge !== sha ||
    version.parent !== parent ||
    !version.matchesPlan
  )
    throw new Error('Unverified release merge')
  return 'stable'
}

const git = (...args: string[]) => runBun(args, process.cwd(), 'git')
const repository = process.env.GITHUB_REPOSITORY
const api = async (path: string) =>
  JSON.parse(await runBun(['api', 'repos/' + repository + '/' + path], process.cwd(), 'gh'))

type Pull = {
  user: { login: string }
  head: { ref: string; repo: { full_name: string } | null; sha: string }
  base: { ref: string }
  merge_commit_sha: string
  merged_at: string | null
}

async function verifyPull(pull: Pull, event: ReleaseEvent, open: boolean) {
  const { sha, parent } = event
  const head = await api('git/commits/' + pull.head.sha)
  const version = {
    author: pull.user.login,
    branch: pull.head.ref,
    sameRepository: pull.head.repo?.full_name === repository,
    base: pull.base.ref,
    merge: open ? pull.head.sha : pull.merge_commit_sha,
    parent: head.parents.length === 1 ? head.parents[0].sha : '',
    matchesPlan: false
  }
  // Replay only trusted main files. Compare the complete tree, including removed changesets.
  await git('switch', '--detach', parent)
  const plan = await prepareStable(process.cwd())
  await git('add', '-A')
  const generated = await git('write-tree')
  version.matchesPlan =
    plan.length > 0 &&
    generated === head.tree.sha &&
    generated === (await git('rev-parse', sha + '^{tree}'))
  return { version, plan }
}

function selectors(open: boolean) {
  const {
    GITHUB_SHA,
    GITHUB_EVENT_NAME,
    SOURCE_SHA: source,
    CHANNEL: channel,
    RUN_ID: runId,
    RELEASE_TAG: tag
  } = process.env
  if (
    !GITHUB_SHA ||
    (GITHUB_EVENT_NAME !== 'push' && GITHUB_EVENT_NAME !== 'workflow_dispatch' && !open)
  )
    throw new Error('Unsupported event')
  if ((source && !commit.test(source)) || (tag && !historical.test(tag)))
    throw new Error('Invalid revision')
  return { GITHUB_SHA, GITHUB_EVENT_NAME, source, channel, runId, tag }
}

async function readEvent(open: boolean) {
  const { GITHUB_SHA, GITHUB_EVENT_NAME, source, channel, runId, tag } = selectors(open)
  const sha = tag ? await git('rev-parse', 'refs/tags/' + tag + '^{commit}') : source || GITHUB_SHA
  if (!commit.test(sha)) throw new Error('Invalid source SHA')
  const parent = open ? await git('rev-parse', 'origin/main') : await git('rev-parse', sha + '^1')
  await git('merge-base', '--is-ancestor', open ? parent : sha, 'origin/main')
  const event: ReleaseEvent = {
    event: open || GITHUB_EVENT_NAME === 'push' ? 'push' : 'workflow_dispatch',
    sha,
    parent,
    onMain: true,
    source,
    channel,
    runId,
    tag
  }
  return event
}

async function releaseEvidence(event: ReleaseEvent, open: boolean) {
  const { sha, tag, source } = event

  if (tag) {
    const { name, version } = JSON.parse(await git('show', sha + ':package.json'))
    const { tag_name, draft, prerelease } = await api('releases/tags/' + tag)
    event.legacy = { name, version, tag_name, draft, prerelease }
    return []
  }
  if (!open && event.event !== 'push' && !source) return []
  return findVersion(event, open)
}

async function findVersion(event: ReleaseEvent, open: boolean): Promise<Candidate[]> {
  const { sha, parent } = event
  const pulls: Pull[] = await api('commits/' + sha + '/pulls?per_page=100')
  const matches = pulls.filter(
    (p) =>
      p.head.ref === branch &&
      (open ? !p.merged_at && p.head.sha === sha : p.merged_at && p.merge_commit_sha === sha)
  )
  if (matches.length > 1 || pulls.length === 100) throw new Error('Ambiguous release evidence')
  if (matches[0]) {
    const result = await verifyPull(matches[0], event, open)
    event.version = result.version
    return result.plan
  }
  for (const file of ['package.json', 'packages/ui/package.json']) {
    const version = async (ref: string) => JSON.parse(await git('show', ref + ':' + file)).version
    if ((await version(sha)) !== (await version(parent)))
      throw new Error('Unverified package version change')
  }
  return []
}

async function scanBase(event: ReleaseEvent, open: boolean) {
  if (open || event.event !== 'push') return event.parent
  const before = process.env.PUSH_BEFORE
  if (!before || !commit.test(before) || before === event.sha) throw new Error('Invalid push base')
  await git('merge-base', '--is-ancestor', before, event.sha)
  return before
}

async function verifyOriginalRun({ runId, sha }: ReleaseEvent) {
  if (!runId) return
  const run = await api('actions/runs/' + runId)
  if (
    String(run.id) !== runId ||
    run.path !== '.github/workflows/release.yml' ||
    run.event !== 'push' ||
    run.repository?.full_name !== repository ||
    run.head_branch !== 'main' ||
    run.head_sha !== sha
  )
    throw new Error('Original run does not match this main release')
}

async function resolve(open: boolean) {
  const event = await readEvent(open)
  const { sha, tag, runId } = event
  const base = await scanBase(event, open)
  const plan = await releaseEvidence(event, open)
  const selected = route(event)
  if (open && selected !== 'stable') throw new Error('Expected generated pull request')
  await verifyOriginalRun(event)
  const outputs = {
    channel: selected,
    sha,
    base,
    'run-id': runId || process.env.GITHUB_RUN_ID,
    packages: plan.map((item) => item.package).join(',') || (tag ? 'core' : 'core,ui'),
    plan: JSON.stringify(plan),
    'release-tag': tag || ''
  }
  await appendFile(
    process.env.GITHUB_OUTPUT!,
    Object.entries(outputs)
      .map(([key, value]) => key + '=' + value + '\n')
      .join('')
  )
}

if (import.meta.main) await resolve(Bun.argv[2] === 'verify-pr')
