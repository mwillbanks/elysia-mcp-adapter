import { cp, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runBun } from '../run-bun.js'
import type { Candidate } from './stable.js'
import { withReleaseWorkspace } from './workspace.js'

const names = {
  core: '@mwillbanks/elysia-mcp-adapter',
  ui: '@mwillbanks/elysia-mcp-adapter-ui'
}
const packages = ['core', 'ui'] as const
type Package = (typeof packages)[number]
type Request = { sha: string; channel: 'canary' | 'stable'; runId: string; packages: string }
const root = resolve(import.meta.dir, '../..')
const manifest = (dir: string, pkg: Package) =>
  Bun.file(join(dir, pkg === 'core' ? '.' : 'packages/ui', 'package.json'))

function snapshotVersion(sha: string, runId: string) {
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^[1-9]\d*$/.test(runId))
    throw new Error('Invalid release identity')
  return '0.0.0-canary-' + sha + '-' + runId
}

export async function prepareSnapshots(
  dir: string,
  sha: string,
  runId: string
): Promise<Candidate[]> {
  const version = snapshotVersion(sha, runId)
  return withReleaseWorkspace(dir, async (work) => {
    const config = Bun.file(join(work, '.changeset/config.json'))
    await Bun.write(config, JSON.stringify({ ...(await config.json()), changelog: false }))
    // A patch floor adds omitted packages without overriding larger authored bumps.
    const entry = join(work, '.changeset/canary-' + sha + '-' + runId + '.md')
    if (await Bun.file(entry).exists()) throw new Error('Reserved snapshot changeset')
    await Bun.write(
      entry,
      '---\n"' + names.core + '": patch\n"' + names.ui + '": patch\n---\n\nSnapshot\n'
    )
    const cli = fileURLToPath(import.meta.resolve('@changesets/cli/bin.js'))
    await runBun(
      [cli, 'version', '--snapshot', version.slice(6), '--snapshot-prerelease-template', '{tag}'],
      work
    )
    for (const pkg of packages) {
      const data = await Bun.file(join(work, 'packages', pkg, 'package.json')).json()
      if (data.name !== names[pkg] || data.version !== version)
        throw new Error('Unexpected snapshot for ' + pkg)
    }
    return packages.map((pkg) => ({ package: pkg, version, tag: 'canary', notes: '' }))
  })
}

async function pack(dir: string, pkg: Package, output: string, snapshot?: string) {
  const target = manifest(dir, pkg)
  const data = await manifest(root, pkg).json()
  if (snapshot) {
    data.version = snapshot
    if (pkg === 'ui') data.peerDependencies[names.core] = snapshot
  }
  if (pkg === 'core') {
    for (const workspace of data.workspaces.packages) {
      const path = join(workspace, 'package.json')
      await Bun.write(join(dir, path), Bun.file(join(root, path)))
    }
  }
  const path = pkg === 'core' ? '.' : 'packages/ui'
  const source = join(root, path)
  const destination = join(dir, path)
  await Bun.write(target, JSON.stringify(data))
  // Stage only package inputs. Bun needs the original workspace catalog for UI.
  for (const file of new Set<string>([...data.files, 'LICENSE'])) {
    if (file === 'LICENSE' && !(await Bun.file(join(source, file)).exists())) continue
    await cp(join(source, file), join(destination, file), { recursive: true })
  }
  await runBun(['pm', 'pack', '--ignore-scripts', '--filename', output], destination)
}

async function inspect(dir: string, pkg: Package, request: Request, source: string) {
  const archive = pkg + '.tgz'
  const bytes = await Bun.file(join(dir, archive)).arrayBuffer()
  const metadata = (await new Bun.Archive(bytes).files()).get('package/package.json')
  if (!metadata) throw new Error('Missing packed manifest for ' + pkg)
  const data = await metadata.json()
  const expected = await manifest(source, pkg).json()
  const canary = request.channel === 'canary'
  const version = canary ? snapshotVersion(request.sha, request.runId) : expected.version
  if (data.name !== names[pkg] || data.version !== version)
    throw new Error('Unexpected packed identity for ' + pkg)
  if (pkg === 'ui') {
    const peer = canary ? version : expected.peerDependencies[names.core]
    if (data.peerDependencies[names.core] !== peer) throw new Error('Unexpected packed UI peer')
  }
  return {
    package: pkg,
    name: names[pkg],
    version: String(version),
    tag: canary ? 'canary' : 'latest',
    archive,
    integrity: 'sha512-' + new Bun.CryptoHasher('sha512').update(bytes).digest('base64')
  }
}

async function checkDirectory(dir: string, request: Request) {
  const allowed = new Set([
    'manifest.json',
    ...request.packages.split(',').map((pkg) => pkg + '.tgz')
  ])
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !allowed.has(entry.name))
      throw new Error('Unexpected artifact: ' + entry.name)
  }
}

export async function inventory(dir: string, request: Request, source = root) {
  const { sha, channel, runId } = request
  snapshotVersion(sha, runId)
  if (
    !['stable', 'canary'].includes(channel) ||
    !(
      request.packages === 'core,ui' ||
      (channel === 'stable' && ['core', 'ui'].includes(request.packages))
    )
  )
    throw new Error('Invalid release plan')
  await checkDirectory(dir, request)
  if (request.packages === 'ui') {
    const core = await manifest(source, 'core').json()
    const ui = await manifest(source, 'ui').json()
    if (!Bun.semver.satisfies(core.version, ui.peerDependencies[names.core]))
      throw new Error('Published core is incompatible with the stable UI peer')
  }
  const selected = packages.filter((pkg) => request.packages.split(',').includes(pkg))
  return {
    sha,
    channel,
    runId,
    packages: await Promise.all(selected.map((pkg) => inspect(dir, pkg, request, source)))
  }
}

export async function verifyArtifacts(dir: string, expected: Request, source = root) {
  const verified = await inventory(dir, expected, source)
  const actual = await Bun.file(join(dir, 'manifest.json')).json()
  if (!Bun.deepEquals(actual, verified, true))
    throw new Error('Release manifest or digest mismatch')
  return verified
}

async function qualify(output: string, request: Request) {
  const { sha, runId, channel } = request
  if ((await runBun(['rev-parse', 'HEAD'], root, 'git')) !== sha)
    throw new Error('Unexpected source revision')
  const snapshots = channel === 'canary' ? await prepareSnapshots(root, sha, runId) : []
  const work = await mkdtemp(join(tmpdir(), 'qualify-'))
  try {
    await mkdir(output)
    const destination = (pkg: Package) =>
      join(request.packages.split(',').includes(pkg) ? output : work, pkg + '.tgz')
    for (const [i, pkg] of packages.entries())
      await pack(work, pkg, destination(pkg), snapshots[i]?.version)
    const plan = await inventory(output, request)
    await runBun(['scripts/check-packed-consumer.ts', '--core', destination('core')], root)
    const core =
      request.packages === 'ui'
        ? (await manifest(root, 'core').json()).version
        : destination('core')
    await runBun(
      ['scripts/check-packed-ui-consumer.ts', '--core', core, '--ui', destination('ui')],
      root
    )
    await Bun.write(join(output, 'manifest.json'), JSON.stringify(plan, null, 2) + '\n')
    await verifyArtifacts(output, request)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [output, sha, channel, runId, selected] = Bun.argv.slice(2)
  if (!output || !sha || !runId || !selected || (channel !== 'canary' && channel !== 'stable'))
    throw new Error('Usage: snapshot.ts <output> <sha> <canary|stable> <run-id> <packages>')
  await qualify(resolve(output), { sha, channel, runId, packages: selected })
}
