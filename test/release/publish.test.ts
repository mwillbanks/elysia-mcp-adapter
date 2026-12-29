import { expect, test } from 'bun:test'
import {
  publish,
  isNewer,
  newerCanary,
  verify,
  finalize,
  type Registry,
  type Manifest
} from '../../scripts/release/publish.js'

const sha = 'a'.repeat(40)
const manifest: Manifest = {
  channel: 'canary',
  sha,
  runId: '42',
  packages: (['core', 'ui'] as const).map((pkg) => ({
    package: pkg,
    name: pkg,
    archive: pkg + '.tgz',
    version: '0.0.0-canary-' + sha + '-42',
    tag: 'canary',
    integrity: pkg + '-digest'
  }))
}

const identity = (item: Manifest['packages'][number]) => item.name + '@' + item.version
const coreIdentity = identity(manifest.packages[0]!)
const uiIdentity = identity(manifest.packages[1]!)

function fixture() {
  const uploaded: string[] = []
  const evidence = new Map<string, { integrity: string; provenance: boolean }>()
  const tags = new Map<string, string>()
  let stale = false
  const registry: Registry = {
    read: async (item) => evidence.get(identity(item)),
    newer: async () => stale,
    tagged: async (item, tag) => tags.get(item.name + ':' + tag),
    record: async (receipt) => {
      uploaded.push('receipt:' + receipt.packages.map((p) => p.submitted).join(','))
    },
    upload: async (item, tag) => {
      uploaded.push(item.name + ':' + tag)
      evidence.set(identity(item), { integrity: item.integrity, provenance: true })
      tags.set(item.name + ':' + tag, item.version)
    }
  }
  return {
    registry,
    uploaded,
    evidence,
    tags,
    supersede: () => {
      stale = true
    }
  }
}

test('record before core and resume partial acceptance without job outputs', async () => {
  const { registry, uploaded } = fixture()
  const upload = registry.upload
  registry.upload = async (item, tag) => {
    await upload(item, tag)
    throw new Error('lost output')
  }
  await expect(publish(manifest, registry)).rejects.toThrow('lost output')
  registry.upload = upload
  await publish(manifest, registry)
  await publish(manifest, registry)
  expect(uploaded).toEqual([
    'receipt:canary,canary',
    'core:canary',
    'receipt:canary,canary',
    'ui:canary',
    'receipt:canary,canary'
  ])
  await verify(manifest, registry)
})

test('delayed registry visibility and wrong tags cannot finalize', async () => {
  const { registry, evidence, tags } = fixture()
  await publish(manifest, registry)
  const core = evidence.get(coreIdentity)!
  evidence.delete(coreIdentity)
  await expect(verify(manifest, registry)).rejects.toThrow('visible')
  await expect(publish(manifest, registry)).rejects.toThrow('visible')
  evidence.set(coreIdentity, core)
  await verify(manifest, registry)
  tags.clear()
  await expect(verify(manifest, registry)).rejects.toThrow('tag')
})

test('reject any immutable mismatch or failed provenance before uploading', async () => {
  const { registry, uploaded, evidence } = fixture()
  evidence.set(uiIdentity, { integrity: 'other', provenance: true })
  await expect(publish(manifest, registry)).rejects.toThrow('integrity')
  evidence.set(uiIdentity, { integrity: 'ui-digest', provenance: false })
  await expect(publish(manifest, registry)).rejects.toThrow('provenance')
  expect(uploaded).toEqual([])
})

test('older canaries and stable releases never move primary tags', async () => {
  for (const channel of ['canary', 'stable'] as const) {
    const { registry, uploaded, supersede } = fixture()
    supersede()
    const plan = {
      ...manifest,
      channel,
      packages: manifest.packages.map((p) => ({
        ...p,
        tag: channel === 'stable' ? 'latest' : 'canary'
      }))
    }
    await publish(plan, registry)
    const suffix = channel === 'canary' ? '-42' : ''
    expect(uploaded.slice(1)).toEqual([
      'core:superseded-' + sha + suffix,
      'ui:superseded-' + sha + suffix
    ])
    await verify(plan, registry)
  }
})

test('a newer core alone prevents either older canary from promoting', async () => {
  const { registry, uploaded } = fixture()
  registry.newer = async (item) => item.package === 'core'
  await publish(manifest, registry)
  expect(uploaded.slice(1)).toEqual([
    'core:superseded-' + sha + '-42',
    'ui:superseded-' + sha + '-42'
  ])
})

test('never overwrite an existing tag or reviewed release', async () => {
  const notes = { package: 'core' as const, version: '1.0.0', tag: 'v1.0.0', notes: 'Reviewed' }
  const created: string[] = []
  const github = {
    target: async () => sha,
    release: async () => 'Reviewed',
    tag: async () => {
      created.push('tag')
    },
    create: async () => {
      created.push('release')
    }
  }
  await finalize(sha, notes, github)
  await expect(finalize(sha, notes, { ...github, target: async () => 'other' })).rejects.toThrow(
    'tag'
  )
  await expect(finalize(sha, notes, { ...github, release: async () => 'other' })).rejects.toThrow(
    'notes'
  )
  expect(created).toEqual([])
  await finalize(sha, notes, { ...github, release: async () => undefined })
  expect(created).toEqual(['release'])
})

test('compare main ancestry instead of lexical snapshot versions and fail closed on divergent sources', async () => {
  const item = manifest.packages[0]!
  const other = 'b'.repeat(40)
  const version = item.version.replace(sha, other)
  const compare = (base: string, tag = version) => isNewer(item, tag, sha, '42', async () => base)
  expect(await compare(sha)).toBeTrue()
  expect(await compare(other)).toBeFalse()
  await expect(compare('c'.repeat(40))).rejects.toThrow('Divergent')
  await expect(compare(sha, 'garbage')).rejects.toThrow('Unknown')
  expect(await compare(sha, item.version.replace(/42$/, '100'))).toBeTrue()
  expect(
    await isNewer(
      { ...item, tag: 'latest', version: '0.9.0' },
      '0.10.0',
      sha,
      '42',
      async () => sha
    )
  ).toBeTrue()
})

test('matching bytes without a corresponding tag cannot release the missing UI', async () => {
  const { registry, evidence, uploaded } = fixture()
  evidence.set(coreIdentity, { integrity: 'core-digest', provenance: true })
  await expect(publish(manifest, registry)).rejects.toThrow('existing registry tag')
  expect(uploaded).toEqual([])
})

test('stable merges do not supersede the last ordinary revision or split a resumed pair', async () => {
  const versions: Record<string, string[]> = {
    A: ['0.7.1', '0.1.0'],
    B: ['0.8.0', '0.1.0'],
    C: ['0.8.0', '0.1.1'],
    D: ['0.8.0', '0.1.1']
  }
  const read = async (sha: string) => versions[sha]!
  expect(await newerCanary(['A', 'B', 'C', 'D'], read)).toBeTrue()
  const { registry, evidence, tags, uploaded } = fixture()
  registry.behindMain = () => newerCanary(['A', 'B', 'C'], read)
  await publish(manifest, registry)
  expect(uploaded).toEqual(['receipt:canary,canary', 'core:canary', 'ui:canary'])
  evidence.delete(uiIdentity)
  tags.delete('ui:canary')
  await publish(manifest, registry)
  expect(uploaded.slice(-2)).toEqual(['receipt:canary,canary', 'ui:canary'])
})

test('displaced core has no new submission and only missing UI uploads without promotion', async () => {
  for (const channel of ['canary', 'stable'] as const) {
    const { registry, uploaded, tags } = fixture()
    const primary = channel === 'canary' ? 'canary' : 'latest'
    const newer = channel === 'canary' ? '0.0.0-canary-' + 'b'.repeat(40) + '-43' : '1.0.1'
    const plan = {
      ...manifest,
      channel,
      packages: manifest.packages.map((item) => ({
        ...item,
        tag: primary,
        version: channel === 'canary' ? item.version : '1.0.0'
      }))
    }
    const upload = registry.upload
    registry.upload = async (item, tag) => {
      if (item.package === 'ui') throw new Error('interrupted')
      await upload(item, tag)
    }
    await expect(publish(plan, registry)).rejects.toThrow('interrupted')
    tags.set('core:' + primary, newer)
    tags.set('ui:' + primary, newer)
    registry.upload = upload
    registry.newer = async (item) => tags.get(item.name + ':' + primary) === newer
    const alternate = 'superseded-' + sha + (channel === 'canary' ? '-42' : '')
    let saved: Parameters<Registry['record']>[0] | undefined
    registry.record = async (receipt) => {
      saved = receipt
    }
    await publish(plan, registry)
    expect(saved!.packages[0]).toMatchObject({ existing: true, submitted: null })
    expect(uploaded).toEqual([
      'receipt:' + primary + ',' + primary,
      'core:' + primary,
      'ui:' + alternate
    ])
    expect(tags.get('ui:' + primary)).toBe(newer)
    await verify(plan, registry, saved)
    tags.delete('core:' + primary)
    await expect(verify(plan, registry, saved)).rejects.toThrow('tag')
  }
})

test('registry evidence for another version cannot verify or suppress an upload', async () => {
  const { registry, evidence, uploaded, tags } = fixture()
  for (const item of manifest.packages) {
    evidence.set(identity({ ...item, version: 'other' }), {
      integrity: item.integrity,
      provenance: true
    })
  }
  await expect(verify(manifest, registry)).rejects.toThrow('visible')
  await publish(manifest, registry)
  expect(uploaded).toEqual(['receipt:canary,canary', 'core:canary', 'ui:canary'])
  tags.clear()
  await expect(verify(manifest, registry)).rejects.toThrow('tag')
})

test('reject conflicting superseded tags before recording or uploading either package', async () => {
  for (const channel of ['canary', 'stable'] as const) {
    for (const collision of ['core', 'ui']) {
      const { registry, uploaded, tags } = fixture()
      const plan = {
        ...manifest,
        channel,
        packages: manifest.packages.map((item) => ({
          ...item,
          tag: channel === 'stable' ? 'latest' : 'canary'
        }))
      }
      registry.newer = async (item) => item.package === 'core'
      const alternate = 'superseded-' + sha + (channel === 'canary' ? '-42' : '')
      tags.set(collision + ':' + alternate, 'other-version')
      await expect(publish(plan, registry)).rejects.toThrow('Conflicting superseded registry tag')
      expect(uploaded).toEqual([])
      expect(tags.get(collision + ':' + alternate)).toBe('other-version')
    }
  }
})

test('matching superseded submissions resume idempotently while delayed evidence fails closed', async () => {
  for (const channel of ['canary', 'stable'] as const) {
    const { registry, uploaded, evidence, supersede } = fixture()
    supersede()
    const plan = {
      ...manifest,
      channel,
      packages: manifest.packages.map((item) => ({
        ...item,
        tag: channel === 'stable' ? 'latest' : 'canary'
      }))
    }
    await publish(plan, registry)
    const accepted = uploaded.slice()
    await publish(plan, registry)
    expect(uploaded.slice(0, -1)).toEqual(accepted)
    evidence.delete(coreIdentity)
    await expect(publish(plan, registry)).rejects.toThrow('not yet visible')
    expect(uploaded.slice(0, -1)).toEqual(accepted)
  }
})
