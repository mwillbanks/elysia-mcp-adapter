import { join } from 'node:path'
import { runBun } from '../run-bun.js'
import { inventory, verifyArtifacts } from './snapshot.js'
import type { Candidate } from './stable.js'

export type Manifest = Awaited<ReturnType<typeof verifyArtifacts>>
type Item = Manifest['packages'][number]
type Submission = Item & { submitted: string | null; existing: boolean }
type Receipt = Omit<Manifest, 'packages'> & { packages: Submission[] }
export type Registry = {
  read(item: Item): Promise<{ integrity: string; provenance: boolean } | undefined>
  newer(item: Item): Promise<boolean>
  behindMain?(item: Item): Promise<boolean>
  tagged(item: Item, tag: string): Promise<string | undefined>
  record(receipt: Receipt): Promise<void>
  upload(item: Item, tag: string): Promise<void>
}

async function matching(item: Item, registry: Registry) {
  const found = await registry.read(item)
  if (!found) return false
  if (found.integrity !== item.integrity)
    throw new Error('Registry integrity mismatch: ' + item.name)
  if (!found.provenance) throw new Error('Missing or invalid provenance: ' + item.name)
  return true
}

async function submissionTag(item: Item, registry: Registry, alternate: string) {
  const alternateVersion = await registry.tagged(item, alternate)
  if (alternateVersion && alternateVersion !== item.version)
    throw new Error('Conflicting superseded registry tag: ' + item.name)
  return alternateVersion === item.version ? alternate : item.tag
}

async function submission(item: Item, registry: Registry, alternate: string) {
  const existing = await matching(item, registry)
  const submitted = await submissionTag(item, registry, alternate)
  const tagged = (await registry.tagged(item, submitted)) === item.version
  if (!existing && tagged) throw new Error('Tagged version not yet visible: ' + item.name)
  const advanced = await registry.newer(item)
  if (existing && !tagged) {
    if (!advanced) throw new Error('Unexpected existing registry tag: ' + item.name)
    // Registry evidence proves acceptance and displacement, but not the original submission tag.
    return { item, submitted: null, existing, stale: true }
  }
  const stale = advanced || (await registry.behindMain?.(item))
  return { item, submitted, existing, stale }
}

async function prepare(manifest: Manifest, registry: Registry) {
  const alternate =
    'superseded-' + manifest.sha + (manifest.channel === 'canary' ? '-' + manifest.runId : '')
  const states = await Promise.all(
    manifest.packages.map((item) => submission(item, registry, alternate))
  )
  // A newer canary may have published only core before interruption.
  const superseded = manifest.channel === 'canary' && states.some((s) => s.stale)
  const packages = states.map(({ item, submitted, existing, stale }) => ({
    ...item,
    submitted: !existing && (stale || superseded) ? alternate : submitted,
    existing
  }))
  return { ...manifest, packages }
}

export async function publish(manifest: Manifest, registry: Registry): Promise<void> {
  const receipt = await prepare(manifest, registry)
  await registry.record(receipt)
  for (const item of receipt.packages) {
    if (item.existing) continue
    if (!item.submitted) throw new Error('Missing submission tag')
    await registry.upload(item, item.submitted)
  }
}

export async function verify(manifest: Manifest, registry: Registry, receipt?: Receipt) {
  for (const [index, item] of manifest.packages.entries()) {
    if (!(await matching(item, registry))) throw new Error('Not visible in registry: ' + item.name)
    const recorded = receipt?.packages[index]
    if (recorded?.submitted === null) {
      if (recorded.existing && (await registry.newer(item))) continue
      throw new Error('Cannot confirm displaced registry tag: ' + item.name)
    }
    const tag = recorded?.submitted ?? item.tag
    if ((await registry.tagged(item, tag)) === item.version) continue
    if (tag === item.tag && (await registry.newer(item))) continue
    throw new Error('Unexpected registry tag: ' + item.name)
  }
}

type Github = {
  target(tag: string): Promise<string | undefined>
  release(tag: string): Promise<string | undefined>
  tag(tag: string, sha: string): Promise<void>
  create(candidate: Candidate): Promise<void>
}

export async function finalize(sha: string, candidate: Candidate, github: Github) {
  const target = await github.target(candidate.tag)
  if (target && target !== sha) throw new Error('Existing tag points to another commit')
  const notes = await github.release(candidate.tag)
  if (notes !== undefined) {
    if (!target || notes.trim() !== candidate.notes.trim())
      throw new Error('Existing release notes mismatch')
    return
  }
  if (!target) await github.tag(candidate.tag, sha)
  await github.create(candidate)
}

const env = process.env
const repository = 'https://github.com/' + env.GITHUB_REPOSITORY
const npm = 'https://registry.npmjs.org/'
const provenanceType = 'https://slsa.dev/provenance/v1'
const packagePath = (item: Item) => item.name.replace('/', '%2f')

async function get(url: string, github = false) {
  const response = await fetch(url, {
    headers: github ? { Authorization: 'Bearer ' + env.GH_TOKEN } : { 'Cache-Control': 'no-cache' }
  })
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error('Lookup failed: ' + url + ' ' + response.status)
  return response.json()
}

async function provenance(item: Item) {
  const data = await get(npm + '-/npm/v1/attestations/' + packagePath(item) + '@' + item.version)
  const attestation = data?.attestations.find(
    (a: { predicateType: string }) => a.predicateType === provenanceType
  )
  if (!attestation) return false
  const statement = JSON.parse(
    Buffer.from(attestation.bundle.dsseEnvelope.payload, 'base64').toString()
  )
  const subject = statement.subject[0]
  const build = statement.predicate.buildDefinition
  return (
    statement.predicateType === provenanceType &&
    subject.name === 'pkg:npm/' + item.name.replace('@', '%40') + '@' + item.version &&
    subject.digest.sha512 === Buffer.from(item.integrity.slice(7), 'base64').toString('hex') &&
    trustedBuild(build)
  )
}

function trustedBuild(build: {
  externalParameters: { workflow: { ref: string; repository: string; path: string } }
  internalParameters: { github: { event_name: string } }
  resolvedDependencies: { digest: { gitCommit: string } }[]
}) {
  const workflow = build.externalParameters.workflow
  const event = build.internalParameters.github.event_name
  // A dispatch attests the trusted workflow revision. Its receipt binds the recovered source.
  return (
    workflow.repository === repository &&
    workflow.path === '.github/workflows/release.yml' &&
    workflow.ref === 'refs/heads/main' &&
    (event === 'workflow_dispatch' ||
      (event === 'push' && build.resolvedDependencies[0]?.digest.gitCommit === env.SOURCE_SHA))
  )
}

const git = (...args: string[]) => runBun(args, process.cwd(), 'git')
async function distTags(item: Item) {
  const tags = await get(npm + '-/package/' + packagePath(item) + '/dist-tags')
  if (!tags || !tags.latest) throw new Error('Missing registry baseline for ' + item.name)
  return tags as Record<string, string>
}

export async function isNewer(
  item: Item,
  current: string | undefined,
  sourceSha: string,
  runId: string,
  mergeBase: (source: string) => Promise<string>
) {
  if (!current || current === item.version) return false
  if (item.tag === 'latest') return Bun.semver.order(current, item.version) > 0
  const match = /^0\.0\.0-canary-([a-f0-9]{40})-(\d+)$/.exec(current)
  if (!match) throw new Error('Unknown current canary source')
  const source = match[1]!
  if (source === sourceSha) return BigInt(match[2]!) > BigInt(runId)
  const base = await mergeBase(source)
  if (base !== source && base !== sourceSha) throw new Error('Divergent canary sources')
  return base === sourceSha
}

const api = (path: string) =>
  get('https://api.github.com/repos/' + env.GITHUB_REPOSITORY + '/' + path, true)
const gh = (...args: string[]) => runBun(args, process.cwd(), 'gh')
const github: Github = {
  target: async (tag) => (await api('git/ref/tags/' + tag))?.object.sha,
  release: async (tag) => {
    const release = await api('releases/tags/' + tag)
    if (!release) return undefined
    if (release.draft || release.prerelease) throw new Error('Unexpected GitHub release state')
    return release.body ?? ''
  },
  tag: async (tag, sha) => {
    await gh(
      'api',
      'repos/' + env.GITHUB_REPOSITORY + '/git/refs',
      '-f',
      'ref=refs/tags/' + tag,
      '-f',
      'sha=' + sha
    )
  },
  create: async (candidate) => {
    await gh(
      'release',
      'create',
      candidate.tag,
      '--verify-tag',
      '--latest=false',
      '--title',
      candidate.tag,
      '--notes',
      candidate.notes
    )
  }
}

// A version merge replaces that push's canary. Only ordinary first-parent
// revisions can advance the rolling channel while registry reads lag.
export async function newerCanary(history: string[], versions: (sha: string) => Promise<string[]>) {
  for (let i = history.length - 1; i > 0; i--) {
    const [head, parent] = await Promise.all([versions(history[i]!), versions(history[i - 1]!)])
    if (Bun.deepEquals(head, parent, true)) return true
  }
  return false
}

async function behindCanary() {
  const source = env.SOURCE_SHA!
  const later = await git('rev-list', '--first-parent', '--reverse', source + '..origin/main')
  const history = [source, ...later.split('\n').filter(Boolean)]
  return newerCanary(history, (sha) =>
    Promise.all(
      ['package.json', 'packages/ui/package.json'].map(
        async (path) => JSON.parse(await git('show', sha + ':' + path)).version
      )
    )
  )
}

function registry(dir: string, receipt: string): Registry {
  let canary: Promise<boolean> | undefined
  const snapshots = new Map<string, Record<string, string>>()
  async function tagged(item: Item, tag: string) {
    const tags = snapshots.get(item.name) ?? (await distTags(item))
    snapshots.set(item.name, tags)
    return tags[tag]
  }
  return {
    read: async (item) => {
      const metadata = await get(npm + packagePath(item) + '/' + item.version)
      if (!metadata) return undefined
      if (metadata.name !== item.name || metadata.version !== item.version)
        throw new Error('Registry identity mismatch')
      return { integrity: metadata.dist.integrity, provenance: await provenance(item) }
    },
    tagged,
    newer: async (item) =>
      isNewer(item, await tagged(item, item.tag), env.SOURCE_SHA!, env.RUN_ID!, (source) =>
        git('merge-base', source, env.SOURCE_SHA!)
      ),
    behindMain: async (item) => {
      // The previous publisher can have released the lock before npm updates its caches.
      if (item.tag === 'canary') return (canary ??= behindCanary())
      const path = item.package === 'core' ? 'package.json' : 'packages/ui/package.json'
      const head = JSON.parse(await git('show', 'origin/main:' + path))
      return Bun.semver.order(head.version, item.version) > 0
    },
    record: async (plan) => {
      if (!Bun.deepEquals(plan, await Bun.file(receipt).json(), true))
        throw new Error('Submission plan changed')
    },
    upload: async (item, tag) => {
      await runBun(
        [
          'publish',
          join(dir, item.archive),
          '--registry',
          npm,
          '--access',
          'public',
          '--provenance',
          '--ignore-scripts',
          '--tag',
          tag
        ],
        dir,
        'npm'
      )
    }
  }
}

async function complete(manifest: Manifest, client: Registry, receipt: string) {
  const recorded: Receipt = await Bun.file(receipt).json()
  const packages = recorded.packages.map(
    ({ submitted: _submitted, existing: _existing, ...item }) => item
  )
  if (!Bun.deepEquals({ ...recorded, packages }, manifest, true))
    throw new Error('Unexpected receipt')
  await verify(manifest, client, recorded)
  if (env.CHANNEL === 'stable') {
    const plan: Candidate[] = JSON.parse(env.PLAN!)
    for (const [index, item] of manifest.packages.entries()) {
      const candidate = plan[index]
      if (!candidate || candidate.package !== item.package || candidate.version !== item.version)
        throw new Error('Unexpected stable plan')
      await finalize(manifest.sha, candidate, github)
    }
  }
}

async function main() {
  const [stage, dir, receipt] = Bun.argv.slice(2)
  if (!dir || !receipt) throw new Error('Missing publication paths')
  const channel = env.CHANNEL === 'canary' ? 'canary' : 'stable'
  const request = {
    sha: env.SOURCE_SHA!,
    runId: env.RUN_ID!,
    channel,
    packages: env.PACKAGES!
  } as const
  await git('merge-base', '--is-ancestor', request.sha, 'origin/main')
  if ((await git('-C', 'source', 'rev-parse', 'HEAD')) !== request.sha)
    throw new Error('Wrong checkout')
  if (stage === 'legacy') {
    const plan = await inventory(dir, request, 'source')
    await Bun.write(join(dir, 'manifest.json'), JSON.stringify(plan))
    return
  }
  const manifest = await verifyArtifacts(dir, request, 'source')
  const client = registry(dir, receipt)
  if (stage === 'plan') {
    await Bun.write(receipt, JSON.stringify(await prepare(manifest, client)))
  } else if (stage === 'submit') {
    await publish(manifest, client)
  } else if (stage === 'verify') {
    await complete(manifest, client, receipt)
  } else throw new Error('Unknown publication stage')
}

if (import.meta.main) await main()
