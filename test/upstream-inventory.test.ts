import { resolveMcpAppsProtocolVersion } from '../src/extensions/apps/constants.js'
import { normalizeOptions } from '../src/options.js'
import { describe, expect, test } from 'bun:test'
import {
  MCP_EXTENSION_LATEST_REVIEWED,
  MCP_EXTENSION_SUPPORT,
  type McpLatestExtensionRecord,
  resolveLatestReviewedVersion
} from '../src/extensions/manifest.js'
import originalTasksDraft from './fixtures/tasks-draft-2c1425d.json' with { type: 'json' }
import supersededTasksDraft from './fixtures/tasks-draft-5246bc3.json' with { type: 'json' }

const expectedLatestKeys = [
  'coreTypeScriptSchema',
  'coreDraftTypeScriptSchema',
  'coreSchema',
  'coreTools',
  'coreMrtr',
  'coreAuthorization',
  'coreDraftSchema',
  'coreBasic',
  'coreVersioning',
  'coreStreamableHttp',
  'coreCancellation',
  'coreProgress',
  'coreSubscriptions',
  'coreDiscover',
  'coreResources',
  'corePrompts',
  'coreCompletion',
  'corePagination',
  'coreCaching',
  'coreLogging',
  'coreRoots',
  'coreSampling',
  'coreElicitation',
  'tasksStable',
  'tasksDraft',
  'authEnterprise',
  'authClientCredentials',
  'appsStable',
  'appsDraft',
  'skillsStable',
  'agentSkillsFormat',
  'serverCard',
  'serverCardFinalSep',
  'serverCardDiscovery',
  'interceptors',
  'variants',
  'variantsRepository',
  'toolAnnotations',
  'events',
  'triggersEvents',
  'standardWebhooks',
  'ianaIpv4SpecialRegistry',
  'ianaIpv6SpecialRegistry',
  'actionMetadata',
  'dataLabels',
  'primitiveAnnotations',
  'trustAnnotations',
  'fileUploads',
  'filesystems'
] as const

const expectedDigests: Record<string, string> = {
  coreTypeScriptSchema: '862681b71ee6323250ee47741796e6c7503c1649bfdaa303748fb39323028464',
  coreDraftTypeScriptSchema: 'f39b6b00de6ab5d9144a8235979caebec761f8baa2ca29f76238a73b1643638f',
  coreSchema: '2e3a8972df2154523045cd33e388f8856b3505cbcd7d38d048f3cd3cf6c5d937',
  coreTools: 'ca28866c854b8551366bfd0a13c28f6c4e12b5ecde7eb08e019f4b6e2a3fb19d',
  coreMrtr: '21f75d07cab088bd283cbca0d815dd4ff09a89f8b417189007b0acbecb8b2721',
  coreAuthorization: '65ebc52e39d22886327e69fe3a4c2d3e310e61c5b57627bcaf443353f50f026e',
  coreDraftSchema: 'e6c5d79d018b40b14750ec9936fc20b6f3ce6305d4ee9be4e53b30d33f0d1e72',
  coreBasic: 'e1f3123004ee075a4fc835277ea1ba24442eb953ee89977ff6e4273c517ba0c2',
  coreVersioning: 'c243faf00ae732e5ebd1506262bc228d9d39921302d5ee353104ce3c7bce2c7b',
  coreStreamableHttp: '7e3219370e5921c0ad4e4ccc4c1d2f3648ad6820516491a5bd4f0471940824c9',
  coreCancellation: '396030784a4af9b734a1c8d4faed13b31077e4a3a1f03c9c1f2048ec52794ba4',
  coreProgress: '3279f42c61caf3f7716cea9266cbb1ece6b69f3ece2e065038494704745a76e4',
  coreSubscriptions: '8333cbc3280cad293e96b4a20c3200face8e185ebf58f1c4a51c35bb96654abd',
  coreDiscover: '3fe1f5b5f1528014216b1e49cc3363b3c689c36bcb80a6957ddca6a04cea409c',
  coreResources: '0267e4bae94e8416a6dcac5104eefca547f5d32fe1963a828326efdcf66bdcb0',
  corePrompts: '7a09296d3483ccd717128cc1aa1ad55f100bea0850dfeae3341b5975e99e9160',
  coreCompletion: '30cc7cb389a0d47457b6120a61f5df4e406746b043db2cd728acbc5ebb2ac63a',
  corePagination: '8c108cc71958c47315aaea3e9ba766ea1ed1d784790a6f30f375ef64d4f5e6fd',
  coreCaching: '7fe6ef085068e64340cb2874c83c31a535992bcbe5d307a54c99cb7755dfa39b',
  coreLogging: '4e77ec3257e07ad69bfd6ed902771f14d6498b60fe6c9c325b8ff4bfc35647a6',
  coreRoots: '016aea34d76ccce86a82509dbf2699833bb8547bde5b3f4a8eb086dfd26a9ba2',
  coreSampling: 'cada5cb7051a368165ccd25f107c11eb64552567327fe631b7991e6e668f24ec',
  coreElicitation: '8d06a9999ecf4df190bae80a69727410008a2ab80c7a4f2694b981ce167cdf32',
  tasksStable: '6e1814a57d2adc9082f40c5b61a76f07c27de85c98ee30dd1ea9cf3f0bc885e2',
  tasksDraft: 'a4dbc90dcefdec69481cbbd24c19ad6a9747f482a3e4f41109d243b7a64ff8fa',
  authEnterprise: '4e603853161fa8bf0e49c07497437fc36c5078a2c40c9c87cb7ff244d09349ce',
  authClientCredentials: '5690dfd64fe3fc8bfedb1e0aa86bbfb56a893b90b0386a3df1f4f2f6a541d277',
  appsStable: 'ee452a7d1b9b7fb900acfeb4d6932d3963375b0f3f37d196a4b93eb80312af0e',
  appsDraft: '4baa134d22ecb1cfca7bf07db8c35a68c65e69c3e156ef80d22142547b56fa46',
  skillsStable: '6e33a33762783a02dc4c13c889dda5b8d7c525649012cf77da12d80c04ce6851',
  agentSkillsFormat: 'b9079c0c10b7930e8c6a20ff2bc10cda2a3343c55185120e3f1116a1a529b220',
  serverCard: '8d17e2236f975a55d06ec2e6ff38f888fe656d51550e0ee4714ead8c3f610128',
  serverCardFinalSep: 'b7691eee6daa21f0b556e48f83b73f9cc8e61e9ea2da17c1aaf3aa169b348461',
  serverCardDiscovery: 'e402dc9cf1247766fbc6988418ba5fdd558dbda9c84e9e007277cbb78b159f18',
  interceptors: '0f37696aaa74f269aa5cdb1e1048fa243d9d5c1cf5c400490d92606817af74c2',
  variants: 'acb459c128b2b26af772f878919c40d7a7a0c23d364c594c08cf01e733b95d15',
  variantsRepository: 'dca88077d719d5c8d55fa128234a05d013f9bff3775005bdf2478d2752f57af6',
  toolAnnotations: '1592fd481e4ba269f6b7e901e46a85d474f451fab862dec31ec89d068590d483',
  events: '74017734d41291fefc02a074bae4c345e97e532650bc969a4bf414f02348e608',
  triggersEvents: '4a3f75a1db48d99f7baa38f4a0129ec5876dcf81935f5ab7bf43715016491f59',
  standardWebhooks: '4b48a873bf19e2cc3235321afb88bde51647f6e0c08d367c4f134182cf18fef7',
  ianaIpv4SpecialRegistry: 'eb6a86019369dfaa928ce6122a9ffa64a60478654ea3122efd146892695d955b',
  ianaIpv6SpecialRegistry: 'bf56772aef97fbf9b4a27c98b8511f2bb1ba96da4b9ccc12ab203a2496faba66',
  actionMetadata: '985a052969d9b8f67b98e46bb564b62960de47c1e43fdf8f8b9eb157bf50532f',
  dataLabels: '86f5c9e0ae15222550288a5287e580757105dea2c8bce8d7496304454d209939',
  primitiveAnnotations: 'ddc851dd49eb19ae64ba3c5b2542a7afd1f27ff7c7b0998151e21d33a7be8efb',
  trustAnnotations: 'fd32d02b751aaf8594a551cc75e5f19b8ecb314e2d3c7b9127beee6f27c2859d',
  fileUploads: '254f2a92a34177622712a593a2565c22914dddbe1c26f4b4143449080c720752',
  filesystems: 'f8165d12be4d89729711d13d91ae49f8490e4d7e8cc66c61b1722dde68ee0813'
}

function assertContractIdentity(record: McpLatestExtensionRecord): void {
  if (record.maturity === 'undefined') {
    expect(record).not.toHaveProperty('identifier')
    expect(record).not.toHaveProperty('protocolEra')
    return
  }
  expect(record.identifier?.length ?? 0).toBeGreaterThan(0)
  expect(record.protocolEra?.length ?? 0).toBeGreaterThan(0)
}

function assertSourceIntegrity(key: string, record: McpLatestExtensionRecord): void {
  if (record.availability !== 'reviewed') {
    expect(record.source).toBeUndefined()
    expect(record.reason).toMatch(/authoritative MCP specification/u)
    return
  }
  expect(record.source).toBeDefined()
  const source = record.source
  if (!source) throw new Error(`Reviewed source is missing for ${key}`)
  expect(source.url ?? source.repository).toMatch(/^https:\/\//u)
  if (source.repository) expect(source.revision).toMatch(/^[0-9a-z._-]+$/iu)
  expect(source.path.length).toBeGreaterThan(0)
  expect(source.sha256).toMatch(/^[0-9a-f]{64}$/u)
  const expectedDigest = expectedDigests[key]
  if (!expectedDigest) throw new Error(`Expected digest is missing for ${key}`)
  expect(source.sha256).toBe(expectedDigest)
}

describe('upstream extension inventory', () => {
  test('preserves the established support aliases and immutable pins', () => {
    expect(MCP_EXTENSION_SUPPORT.protocol.current).toBe('2026-07-28')
    expect(MCP_EXTENSION_SUPPORT.protocol.versions['2026-07-28'].source.revision).toBe(
      '0b22bfed6e94c0c7751046d2e845fac954cac8a7'
    )
    expect(MCP_EXTENSION_SUPPORT.apps.versions['2026-01-26'].source.packageVersion).toBe('1.7.5')
    expect(
      MCP_EXTENSION_SUPPORT.serverCard.versions['526201bbc80231daa40ffcdecfc9da4e54e5dc93'].status
    ).toBe('stable')
  })

  test('advances the current selector and preserves approved Skills revisions', () => {
    const { skills, interceptors } = MCP_EXTENSION_SUPPORT
    const normalized = normalizeOptions({
      extensions: { skills: { version: 'current' }, interceptors: { version: 'current' } }
    })
    expect(normalized.extensions.skills?.version).toBe(skills.current)
    expect(normalized.extensions.interceptors?.version).toBe(interceptors.current)
    expect(
      normalizeOptions({
        extensions: { skills: { version: '167da6c0d42c247a8f8470228a10ca711e3f6c45' } }
      }).extensions.skills?.version
    ).toBe('167da6c0d42c247a8f8470228a10ca711e3f6c45')
    expect(MCP_EXTENSION_SUPPORT.tasks.draft).toBe('draft-b3d28ac')
  })

  test('retains obsolete Interceptors pins outside the active support map', () => {
    const { current, versions, historicalDrafts } = MCP_EXTENSION_SUPPORT.interceptors
    expect(Object.keys(versions)).toEqual([current])
    for (const version of Object.keys(historicalDrafts)) {
      expect(() =>
        normalizeOptions({
          extensions: { interceptors: { version: version as typeof current } }
        })
      ).toThrow(/was superseded.*Use "current"/u)
    }
  })

  test('retains superseded Tasks wire pins outside the active support map', () => {
    const { versions, historicalDrafts } = MCP_EXTENSION_SUPPORT.tasks
    expect(Object.keys(versions)).toEqual(['2026-07-28', 'draft-b3d28ac'])
    expect(originalTasksDraft.upstreamCommit).toBe(historicalDrafts.draft.source.revision)
    expect(originalTasksDraft.sourceSha256).toBe(historicalDrafts.draft.source.sha256)
    expect(supersededTasksDraft.upstreamCommit).toBe(
      historicalDrafts['draft-5246bc3'].source.revision
    )
    expect(supersededTasksDraft.sourceSha256).toBe(historicalDrafts['draft-5246bc3'].source.sha256)
  })

  test('does not advertise experiment APIs without a shipped implementation', () => {
    expect(MCP_EXTENSION_LATEST_REVIEWED.filesystems.maturity).toBe('undefined')
    expect(MCP_EXTENSION_LATEST_REVIEWED.filesystems).not.toHaveProperty('identifier')
    expect(MCP_EXTENSION_LATEST_REVIEWED.fileUploads).toMatchObject({
      maturity: 'draft',
      identifier: 'io.modelcontextprotocol/files'
    })
    expect(MCP_EXTENSION_SUPPORT).not.toHaveProperty('filesystems')
    expect(MCP_EXTENSION_SUPPORT).not.toHaveProperty('fileUploads')
  })

  test('covers every reviewed extension and records immutable source integrity', () => {
    expect(Object.keys(MCP_EXTENSION_LATEST_REVIEWED).sort()).toEqual(
      [...expectedLatestKeys].sort()
    )
    expect(Object.keys(expectedDigests).sort()).toEqual([...expectedLatestKeys].sort())

    for (const [key, record] of Object.entries(MCP_EXTENSION_LATEST_REVIEWED)) {
      assertContractIdentity(record)
      assertSourceIntegrity(key, record)
    }
  })

  test.each(['constructor', '__proto__', 'toString'])(
    'rejects inherited selectors %s',
    (selector) => {
      expect(() => resolveMcpAppsProtocolVersion(selector)).toThrow('Unsupported MCP Apps')
      expect(() =>
        resolveLatestReviewedVersion(
          'extension',
          selector,
          'coreSchema',
          MCP_EXTENSION_LATEST_REVIEWED
        )
      ).toThrow('Unsupported extension')
    }
  )

  test('resolves latest-reviewed aliases without changing support aliases', () => {
    expect(
      resolveLatestReviewedVersion(
        'extension',
        undefined,
        'coreSchema',
        MCP_EXTENSION_LATEST_REVIEWED
      )
    ).toBe('coreSchema')
    expect(
      resolveLatestReviewedVersion(
        'extension',
        'skillsStable',
        'coreSchema',
        MCP_EXTENSION_LATEST_REVIEWED
      )
    ).toBe('skillsStable')
    expect(() =>
      resolveLatestReviewedVersion(
        'extension',
        'missing',
        'coreSchema',
        MCP_EXTENSION_LATEST_REVIEWED
      )
    ).toThrow('Unsupported extension specification version')
  })

  test('records current upstream review state without inventing extension contracts', () => {
    expect(MCP_EXTENSION_LATEST_REVIEWED.coreSchema.source.revision).toBe(
      '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c'
    )
    expect(MCP_EXTENSION_LATEST_REVIEWED.tasksStable.source.revision).toBe(
      '09781e83a0ff0367b7df591ceb21ad9562d0e229'
    )
    expect(MCP_EXTENSION_LATEST_REVIEWED.filesystems).toMatchObject({
      maturity: 'undefined',
      availability: 'reviewed'
    })
    expect(MCP_EXTENSION_LATEST_REVIEWED.filesystems).not.toHaveProperty('identifier')
    expect(MCP_EXTENSION_LATEST_REVIEWED.filesystems).not.toHaveProperty('protocolEra')
  })
})
