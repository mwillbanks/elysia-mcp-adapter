import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareSnapshots, verifyArtifacts } from '../../scripts/release/snapshot.js'

const sha = 'a'.repeat(40)
const core = '@mwillbanks/elysia-mcp-adapter'

for (const changes of [[], [''], [core], [core + '-ui'], [core, core + '-ui']]) {
  test('paired snapshots preserve pending changes: ' + JSON.stringify(changes), async () => {
    const dir = await mkdtemp(join(tmpdir(), 'snapshot-'))
    try {
      for (const file of ['package.json', 'packages/ui/package.json', '.changeset/config.json']) {
        await Bun.write(join(dir, file), Bun.file(file))
      }
      const pending = changes.map((name) =>
        name ? '---\n"' + name + '": minor\n---\n\nStable notes\n' : '---\n---\n'
      )
      for (const [i, content] of pending.entries())
        await Bun.write(join(dir, '.changeset/' + i + '.md'), content)
      const candidates = await prepareSnapshots(dir, sha, '17')
      expect(candidates.map((item) => item.package)).toEqual(['core', 'ui'])
      for (const candidate of candidates) {
        expect(candidate.version).toBe('0.0.0-canary-' + sha + '-17')
        expect(candidate.tag).toBe('canary')
        expect(candidate.notes).toBe('')
      }
      if (!changes.length) {
        expect(await prepareSnapshots(dir, sha, '17')).toEqual(candidates)
        expect(await prepareSnapshots(dir, 'b'.repeat(40), '17')).not.toEqual(candidates)
        expect(await prepareSnapshots(dir, sha, '18')).not.toEqual(candidates)
      }
      for (const [i, content] of pending.entries())
        expect(await Bun.file(join(dir, '.changeset/' + i + '.md')).text()).toBe(content)
      for (const file of ['package.json', 'packages/ui/package.json', '.changeset/config.json'])
        expect(await Bun.file(join(dir, file)).text()).toBe(await Bun.file(file).text())
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}

test('verify source, archive digest, package identity and exact snapshot peer before promotion', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snapshot-manifest-'))
  const request = { sha, runId: '17', channel: 'canary', packages: 'core,ui' } as const
  const version = '0.0.0-canary-' + sha + '-17'
  const manifest = join(dir, 'manifest.json')
  async function write(pkg: 'core' | 'ui', name: string, peer = version) {
    const archive = pkg + '.tgz'
    const bytes = await new Bun.Archive(
      {
        'package/package.json': JSON.stringify({
          name,
          version,
          peerDependencies: { [core]: peer }
        })
      },
      { compress: 'gzip' }
    ).bytes()
    await Bun.write(join(dir, archive), bytes)
    const integrity = 'sha512-' + new Bun.CryptoHasher('sha512').update(bytes).digest('base64')
    return { package: pkg, name, version, tag: 'canary', archive, integrity }
  }
  try {
    const packages = [await write('core', core), await write('ui', core + '-ui')]
    await Bun.write(manifest, JSON.stringify({ ...request, packages }))
    expect((await verifyArtifacts(dir, request)).packages).toEqual(packages)
    await expect(verifyArtifacts(dir, { ...request, packages: 'ui' })).rejects.toThrow(
      'Invalid release plan'
    )
    await expect(verifyArtifacts(dir, { ...request, runId: '18' })).rejects.toThrow('identity')
    await write('core', core, 'different bytes')
    await expect(verifyArtifacts(dir, request)).rejects.toThrow('digest mismatch')
    await write('ui', core + '-ui', '^0.7.1')
    await expect(verifyArtifacts(dir, request)).rejects.toThrow('UI peer')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('UI-only stable rejects stale archives and published core outside the reviewed peer', async () => {
  const source = await mkdtemp(join(tmpdir(), 'stable-source-'))
  const dir = join(source, 'artifacts')
  const request = { sha, runId: '17', channel: 'stable', packages: 'ui' } as const
  const ui = { name: core + '-ui', version: '0.1.0', peerDependencies: { [core]: '^0.7.1' } }
  try {
    await Bun.write(join(source, 'packages/ui/package.json'), JSON.stringify(ui))
    const bytes = await new Bun.Archive(
      { 'package/package.json': JSON.stringify(ui) },
      { compress: 'gzip' }
    ).bytes()
    await Bun.write(join(dir, 'ui.tgz'), bytes)
    const integrity = 'sha512-' + new Bun.CryptoHasher('sha512').update(bytes).digest('base64')
    const packages = [
      {
        package: 'ui',
        name: ui.name,
        version: ui.version,
        tag: 'latest',
        archive: 'ui.tgz',
        integrity
      }
    ]
    await Bun.write(join(dir, 'manifest.json'), JSON.stringify({ ...request, packages }))
    const file = join(source, 'package.json')
    await Bun.write(file, JSON.stringify({ name: core, version: '0.8.0' }))
    await expect(verifyArtifacts(dir, request, source)).rejects.toThrow('incompatible')
    await Bun.write(file, JSON.stringify({ name: core, version: '0.7.2' }))
    expect((await verifyArtifacts(dir, request, source)).packages).toHaveLength(1)
    await Bun.write(join(dir, 'core.tgz'), bytes)
    await expect(verifyArtifacts(dir, request, source)).rejects.toThrow('Unexpected artifact')
  } finally {
    await rm(source, { recursive: true, force: true })
  }
})
