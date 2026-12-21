import {
  MCP_EXTENSION_LATEST_REVIEWED,
  MCP_EXTENSION_SUPPORT,
  type McpExtensionSource
} from './manifest.js'

const upstream = 'https://github.com/modelcontextprotocol/modelcontextprotocol'
const pull = (number: number): string => `${upstream}/pull/${number}`

export const MCP_SPECIFICATION_GOVERNANCE_SOURCES = {
  structuredAuthorizationDenials: {
    source: {
      repository: 'https://github.com/monmohan/modelcontextprotocol',
      revision: 'c74b0c9321e89a904780d1024d895232fbb03820',
      path: 'seps/2643-structured-authorization-denials.md',
      sha256: '24a1f8bd3424490f16456fcfc1130a2631b6a2d941781ddabaccc2cb12aed20f',
      trackHead: false
    }
  },
  structuredAuthorizationDenialsLatest: {
    source: {
      repository: 'https://github.com/monmohan/modelcontextprotocol',
      revision: 'df8d661c27fe0f2ce88eb7b281d3c63d8cc67ff4',
      path: 'seps/2643-structured-authorization-denials.md',
      sha256: 'c27bb98e4ac17016f0f4f124b7a6e6b926302bfa4cc1486ea87643cee43780b4',
      trackHead: false
    }
  },
  actionableDenials: {
    source: {
      repository: 'https://github.com/monmohan/ext-auth',
      revision: 'a98ec7c42bc09cd9f5f61a0e57ef5728a53a501e',
      path: 'specification/experimental/actionable-denials.mdx',
      sha256: 'ce6949152743a3acd66bcfd99696c41a76a6c43f8dc34dedf66f496e15a47a92',
      trackHead: false
    }
  },
  tasksCorePromotion: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '4f821b66727060a090ae0c3e28871f2bff556274',
      path: 'seps/3570-tasks-core-promotion.md',
      sha256: 'a80e22441b573f1bd278f85f184275d8654084e24522cc1f6894c27a1dd4ef4b',
      trackHead: false
    }
  },
  sdkExtensionPoints: {
    source: {
      repository: 'https://github.com/sambhav/modelcontextprotocol',
      revision: 'bd7195475ead6e603c3a9e7bda4409e4125c55e5',
      path: 'seps/3371-sdk-extension-points.md',
      sha256: '53fb2ee78e31d451bd528e18473a4cb8a209f0c84e6c8dd54102f59bc3c07a21',
      trackHead: false
    }
  },
  serverCardExtensions: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-server-card',
      revision: '28db12c9b4a379489d46e49bf1bd4a991f05c9b7',
      path: 'schema.json',
      sha256: '8d17e2236f975a55d06ec2e6ff38f888fe656d51550e0ee4714ead8c3f610128',
      trackHead: false
    }
  },
  coreDraft: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'schema/draft/schema.json',
      sha256: 'e6c5d79d018b40b14750ec9936fc20b6f3ce6305d4ee9be4e53b30d33f0d1e72'
    }
  },
  coreSchema: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'schema/2026-07-28/schema.json',
      sha256: '2e3a8972df2154523045cd33e388f8856b3505cbcd7d38d048f3cd3cf6c5d937'
    }
  },
  coreTools: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/server/tools.mdx',
      sha256: 'ca28866c854b8551366bfd0a13c28f6c4e12b5ecde7eb08e019f4b6e2a3fb19d'
    }
  },
  deprecations: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/deprecated.mdx',
      sha256: '6ec5fc903d1be37e5ab0afda2acd7765aaf2909b90a2dca405e1aaea8936225b'
    }
  },
  eventsSep: {
    source: {
      repository: 'https://github.com/pja-ant/modelcontextprotocol',
      revision: '6a4bf07c96abad167976c1156c6daa63ced40535',
      path: 'seps/3415-events-extension.md',
      sha256: 'b7c9652743d0989acf166009d8bf9be290107474d51762323a9216b7f255f8ae',
      trackHead: false
    }
  },
  eventsRepository: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-events',
      revision: '537c03d0815f422ce2b347651185164d53abbd32',
      path: 'README.md',
      sha256: '02ca3ecf57ef8f537eef00385119d4843766c821d8f103c3de42a0c7311e0482'
    }
  },
  fileUploadsRepository: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-file-uploads',
      revision: 'de5d3fb0e82cbc6ed3c5f2644704f6d81897106b',
      path: 'README.md',
      sha256: 'be9e068dfab5eec631e3126e29f40d3e4741c6c50efd18619c99fa6bcf934bf4'
    }
  },
  fileUploadsDraft: MCP_EXTENSION_LATEST_REVIEWED.fileUploads,
  interceptorsDraft: {
    source: {
      repository: 'https://github.com/Degiorgio/modelcontextprotocol',
      revision: '74634eac71f64e5e5dbca65c2f427bf01ffd50c9',
      path: 'seps/2624-interceptors-for-model-context-protocol.md',
      sha256: 'e24a5b97c9eeee2b58b1196f130242f8f150de31dcaab00123dc207e2fa935fe',
      trackHead: false
    }
  },
  language: {
    source: {
      repository: 'https://github.com/SamMorrowDrums/modelcontextprotocol',
      revision: '4acafbea1468d2553f861e7d507f57b14fbced19',
      path: 'seps/2792-i18n-language-negotiation.md',
      sha256: '7086baf8a6c1dde9fdc2aa1d34b98e9bdc6286e2fca038ffaf03a78c3b82fc1f',
      trackHead: false
    }
  },
  toolResultVariants: {
    source: {
      repository: 'https://github.com/krubenok/modelcontextprotocol',
      revision: 'e63642f043f2d621d1d11c19f07b1d581518aad0',
      path: 'seps/3279-negotiated-tool-result-variants.md',
      sha256: 'bc25f7f0534997fb1842a59f269aea4c16ace78b0e17f2f7e6ae122cbcc3857a',
      trackHead: false
    }
  },
  apps: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-apps',
      revision: '19256f52cad5517ba8272581ed2e11d6a81273d5',
      path: 'specification/2026-01-26/apps.mdx',
      sha256: 'ee452a7d1b9b7fb900acfeb4d6932d3963375b0f3f37d196a4b93eb80312af0e',
      packageName: '@modelcontextprotocol/ext-apps',
      packageVersion: '2.2.0'
    }
  },
  appsDraft: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-apps',
      revision: '28501ce9f6db6f3adf170915ebdbb2dac6915da3',
      path: 'specification/draft/apps.mdx',
      sha256: '4baa134d22ecb1cfca7bf07db8c35a68c65e69c3e156ef80d22142547b56fa46'
    }
  },
  tasks: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-tasks',
      revision: '09781e83a0ff0367b7df591ceb21ad9562d0e229',
      path: 'specification/2026-07-28/tasks.md',
      sha256: '6e1814a57d2adc9082f40c5b61a76f07c27de85c98ee30dd1ea9cf3f0bc885e2',
      packageName: '@modelcontextprotocol/ext-tasks',
      packageVersion: '0.2.3'
    }
  },
  tasksDraft: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-tasks',
      revision: '09781e83a0ff0367b7df591ceb21ad9562d0e229',
      path: 'specification/draft/tasks.md',
      sha256: 'a4dbc90dcefdec69481cbbd24c19ad6a9747f482a3e4f41109d243b7a64ff8fa'
    }
  },
  skills: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-skills',
      revision: '649f7aee87d631ac4d1fdd3b12eef0c6264fdb3a',
      path: 'specification/beta/skills.mdx',
      sha256: '6e33a33762783a02dc4c13c889dda5b8d7c525649012cf77da12d80c04ce6851'
    }
  },
  clientCredentials: MCP_EXTENSION_LATEST_REVIEWED.authClientCredentials,
  enterpriseAuth: MCP_EXTENSION_LATEST_REVIEWED.authEnterprise,
  clientCredentialsDraftHistorical: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-auth',
      revision: 'fb374c7db2b34f18ca9183882e0beecdf661892b',
      path: 'specification/draft/oauth-client-credentials.mdx',
      sha256: '5db1ffb20f0f33ddbebd6e9747be20c1be3a395a1bd1faad3719334c35a70d3f',
      trackHead: false
    }
  },
  interceptorsRepo: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-interceptors',
      revision: '07c89a24879eb2231e2afb72942643ebc8dfe485',
      path: 'docs/sep.md',
      sha256: '0f37696aaa74f269aa5cdb1e1048fa243d9d5c1cf5c400490d92606817af74c2'
    }
  },
  filesystems: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-filesystems',
      revision: '386ba00c1dc25e6f94753a237e430b16381ac086',
      path: 'README.md',
      sha256: 'f8165d12be4d89729711d13d91ae49f8490e4d7e8cc66c61b1722dde68ee0813'
    }
  },
  catalog: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/extensions/overview.mdx',
      sha256: 'fcdd01b41e79f5f8da36006fe59424e622e295f96e160276996c9a02efd549f0'
    }
  },
  governance: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/working-interest-groups.mdx',
      sha256: 'e392c574cec8a21a5ec9a27b69aabf4b1a3d65c6bc35c1f7aca79bec28c707bb'
    }
  },
  policy: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/feature-lifecycle.mdx',
      sha256: '615dc50f1d20493ca4753f643860c809e4530df80a3681b70a5b26ecd9e20a2c'
    }
  },
  eventsCharter: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '43e2083f8df5ee10b3d07ead4b63a358d4b84200',
      path: 'docs/community/working-groups/tasks-events.mdx',
      sha256: 'e34cef2ed28a0f298a7dc28cf707d408db4f502b4afe8c185f76f5fb241973a4'
    }
  },
  interceptorsCharter: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/working-groups/interceptors.mdx',
      sha256: '82efd5164f6416b2f953c29eb0c54a21d811d21e5a5203eb402bce30806fdda8'
    }
  },
  annotationsCharter: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '43e2083f8df5ee10b3d07ead4b63a358d4b84200',
      path: 'docs/community/interest-groups/tool-annotations.mdx',
      sha256: '4001c37c98460f0d186acf0488bf377e46b02cdab5f4304693e956bd8ad2c5fa'
    }
  },
  uploadsCharter: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/working-groups/file-uploads.mdx',
      sha256: 'c0c0b9ce35cd6965768ba77d4411293bed3fc5eb65a2625b60582193cb38459d'
    }
  },
  filesystemsCharter: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/working-groups/filesystems.mdx',
      sha256: '52b39e09cfb325a7ba7b21da7ffd37e9658c2bf551559ae4d4db4e2313072362'
    }
  },
  appsCharter: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/working-groups/apps.mdx',
      sha256: '849b557a8f87b90f2cda2f8d534087275a3fb457abccd197264662b56e33d1b0'
    }
  },
  tasksSep: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'seps/2663-tasks-extension.md',
      sha256: '2bd75e527a0796ffbc07ed34c47307a43c78de1e3001eada52e601051c09a385'
    }
  },
  skillsSep: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'seps/2640-skills-extension.md',
      sha256: 'e7e038c46951a78ff54eeb3a2562f5463f2ec35d395259f2922881834fd8c67a'
    }
  },
  serverCardSep: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'seps/2127-mcp-server-cards.md',
      sha256: 'b7691eee6daa21f0b556e48f83b73f9cc8e61e9ea2da17c1aaf3aa169b348461'
    }
  },
  extensionLifecycle: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'seps/3392-extension-lifecycle.md',
      sha256: '9027d2270317df8303396d677cbe49d777e8c75590a9808f1f3c620d00b2f4fc'
    }
  },
  annotationsDisposition: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
      revision: '427b71649ba06333fc8e1b09ea70d30aa097f603',
      path: 'docs/sep-disposition.md',
      sha256: 'a2380c5929316d08bd846516617dbb69da3205d7a458d137b8824708b79f8153'
    }
  },
  oldEvents: MCP_EXTENSION_LATEST_REVIEWED.triggersEvents,
  coreMaintainers: {
    source: {
      repository: upstream,
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/governance.mdx',
      sha256: '0352227e82a9ab288f58b4509ae67dfddf6940b3b29c713badefbbe1f2e7ac97'
    }
  },
  authorizationDraft: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/draft/basic/authorization/index.mdx',
      sha256: '460198871bb9293331b964c5aa0a54af482b0d695cd6b260f5e77fcf783acbb5',
      trackHead: false
    }
  },
  authCharter: {
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/community/interest-groups/auth.mdx',
      sha256: '103b0d1739ef8ac94ce9e57a850876b127c7c75046223bf6c2980f2f3754b6d5'
    }
  },
  dpop: {
    source: {
      repository: 'https://github.com/PieterKas/modelcontextprotocol',
      revision: '2489116e1bf604005e12fc3df1283abefada7a84',
      path: 'seps/1932-dpop-extension.md',
      sha256: 'f4848780e1c44a33c825c6d47c61a61c7b520e46108e83e0dd5824db63aaf4b7',
      trackHead: false
    }
  },
  wif: {
    source: {
      repository: 'https://github.com/PieterKas/modelcontextprotocol',
      revision: 'dc82998fa3143c74fefc8d0e9455fd60fe3a7a98',
      path: 'seps/1933-workload-identity-federation.md',
      sha256: '90f0ad5fd97cd7b3ed0c9375e01dd6fea836610b865f320d387acd09645a68b7',
      trackHead: false
    }
  }
} as const

const sources = MCP_SPECIFICATION_GOVERNANCE_SOURCES
const reviewed = MCP_EXTENSION_LATEST_REVIEWED

interface GroupAuthority {
  charter: { source: McpExtensionSource }
  ownership?: { source: McpExtensionSource } | { url: string }
}

interface McpSpecificationRecord {
  stage: 'stable' | 'beta' | 'draft' | 'experimental' | 'proposal'
  approval: 'released' | 'accepted' | 'unapproved'
  scope: 'server' | 'external' | 'undefined'
  disposition: 'implemented' | 'planned' | 'inventory' | 'deprecated'
  source?: McpExtensionSource
  proposal?: string
  group?: GroupAuthority
  reason?: string
}

const eventsGroup = { charter: sources.eventsCharter, ownership: sources.eventsRepository }
const interceptorGroup = {
  charter: sources.interceptorsCharter,
  ownership: sources.interceptorsRepo
}
const annotationsGroup = {
  charter: sources.annotationsCharter,
  ownership: sources.annotationsDisposition
}
const authGroup = {
  charter: sources.authCharter,
  ownership: { url: `${upstream}/discussions/2117` }
}

/** Approval describes the recorded wire revision; disposition describes the adapter. */
export const MCP_SPECIFICATION_INVENTORY = {
  core: {
    stage: 'stable',
    approval: 'released',
    scope: 'server',
    disposition: 'implemented',
    source: sources.coreSchema.source
  },
  coreDraft: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'inventory',
    source: sources.coreDraft.source,
    reason:
      'The draft adds future core work; the released 2026-07-28 contract remains the runtime baseline.'
  },
  apps: {
    stage: 'stable',
    approval: 'released',
    scope: 'server',
    disposition: 'implemented',
    source: sources.apps.source
  },
  appsDraft: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: sources.appsDraft.source,
    group: { charter: sources.appsCharter, ownership: sources.appsDraft },
    reason:
      'The existing server wire profile covers the draft. The changes concern host framing and view SDK interoperability.'
  },
  tasks: {
    stage: 'beta',
    approval: 'accepted',
    scope: 'server',
    disposition: 'implemented',
    source: sources.tasks.source,
    proposal: pull(2663)
  },
  tasksDraft: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: MCP_EXTENSION_SUPPORT.tasks.versions[MCP_EXTENSION_SUPPORT.tasks.draft].source,
    group: { charter: sources.eventsCharter, ownership: sources.tasksDraft }
  },
  skills: {
    stage: 'beta',
    approval: 'accepted',
    scope: 'server',
    disposition: 'implemented',
    source: MCP_EXTENSION_SUPPORT.skills.versions[MCP_EXTENSION_SUPPORT.skills.current].source,
    proposal: pull(2640)
  },
  skillsHistorical: {
    stage: 'beta',
    approval: 'accepted',
    scope: 'server',
    disposition: 'implemented',
    source:
      MCP_EXTENSION_SUPPORT.skills.versions['167da6c0d42c247a8f8470228a10ca711e3f6c45'].source,
    proposal: pull(2640)
  },
  serverCard: {
    stage: 'beta',
    approval: 'accepted',
    scope: 'server',
    disposition: 'implemented',
    source: reviewed.serverCard.source,
    proposal: pull(2127)
  },
  serverCardExtensions: {
    stage: 'beta',
    approval: 'accepted',
    scope: 'server',
    disposition: 'implemented',
    source: sources.serverCardExtensions.source,
    proposal: 'https://github.com/modelcontextprotocol/ext-server-card/pull/55',
    group: {
      charter: sources.eventsCharter,
      ownership: { url: 'https://github.com/modelcontextprotocol/ext-server-card/pull/55' }
    },
    reason:
      'Merged PR 55 publishes extensionsInfo; the former extensions draft field requires migration.'
  },
  authorizationDraft: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: sources.authorizationDraft.source,
    group: { charter: sources.coreMaintainers, ownership: sources.authorizationDraft },
    reason:
      'The MCP Core Maintainers publish the core authorization draft in the official specification.'
  },
  clientCredentials: {
    stage: 'stable',
    approval: 'released',
    scope: 'server',
    disposition: 'implemented',
    source: sources.clientCredentials.source
  },
  clientCredentialsDraftHistorical: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'inventory',
    source: sources.clientCredentialsDraftHistorical.source,
    reason: 'The approved 2026-07-28 revision supersedes the former draft selector.'
  },
  enterpriseAuth: {
    stage: 'stable',
    approval: 'released',
    scope: 'server',
    disposition: 'implemented',
    source: sources.enterpriseAuth.source
  },
  events: {
    stage: 'beta',
    approval: 'accepted',
    scope: 'server',
    disposition: 'implemented',
    source: reviewed.events.source,
    proposal: pull(3415),
    group: eventsGroup
  },
  interceptors: {
    stage: 'experimental',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: sources.interceptorsRepo.source,
    proposal: pull(2624),
    group: interceptorGroup
  },
  actionMetadata: {
    stage: 'experimental',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: reviewed.actionMetadata.source,
    group: annotationsGroup
  },
  dataLabels: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: reviewed.dataLabels.source,
    group: annotationsGroup
  },
  primitiveAnnotations: {
    stage: 'proposal',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: reviewed.primitiveAnnotations.source,
    group: annotationsGroup
  },
  trustAnnotations: {
    stage: 'experimental',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'deprecated',
    source: reviewed.trustAnnotations.source,
    group: annotationsGroup
  },
  language: {
    stage: 'draft',
    approval: 'accepted',
    scope: 'server',
    disposition: 'implemented',
    source: sources.language.source,
    proposal: pull(2792)
  },
  dpop: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: sources.dpop.source,
    proposal: pull(1932),
    group: authGroup
  },
  structuredAuthorizationDenials: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: sources.structuredAuthorizationDenials.source,
    proposal: pull(2643),
    group: { charter: sources.authCharter, ownership: sources.structuredAuthorizationDenials }
  },
  workloadIdentity: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'external',
    disposition: 'inventory',
    source: sources.wif.source,
    proposal: pull(1933),
    group: authGroup,
    reason: 'The profile adds responsibilities for clients and OAuth authorization servers.'
  },
  websocket: {
    stage: 'proposal',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'inventory',
    proposal: pull(1287),
    reason: 'The proposal closed unmerged and no proposal-specific group ownership was found.'
  },
  serverVariants: {
    stage: 'experimental',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'deprecated',
    source: reviewed.variants.source,
    proposal: pull(2053),
    reason: 'The proposal closed unmerged and the prototype describes it as unaccepted.'
  },
  toolResultVariants: {
    stage: 'proposal',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'inventory',
    source: sources.toolResultVariants.source,
    proposal: pull(3279),
    reason: 'This is a separate proposal seeking a sponsor.'
  },
  fileUploads: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'implemented',
    source: sources.fileUploadsDraft.source,
    group: { charter: sources.uploadsCharter, ownership: sources.fileUploadsRepository },
    reason:
      'Modern-only opt-in; applications own staging, continuation storage, targets, finalization, and cleanup.'
  },
  actionableDenials: {
    stage: 'proposal',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'inventory',
    source: sources.actionableDenials.source,
    proposal: 'https://github.com/modelcontextprotocol/ext-auth/pull/43',
    reason:
      'The successor changes the identifier and adds resource/prompt error envelopes. Proposal-specific implementation authority is not established. Existing tool denials retain their immutable pin.'
  },
  tasksCorePromotion: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'server',
    disposition: 'inventory',
    source: sources.tasksCorePromotion.source,
    proposal: pull(3570),
    group: { charter: sources.eventsCharter, ownership: { url: pull(3570) } },
    reason:
      'Tasks Working Group future core promotion targets a later protocol release. Retain the released Tasks extension.'
  },
  sdkExtensionPoints: {
    stage: 'draft',
    approval: 'unapproved',
    scope: 'external',
    disposition: 'inventory',
    source: sources.sdkExtensionPoints.source,
    proposal: pull(3371),
    reason:
      'Proposed SDK extension hooks concern SDK architecture and do not add a server wire contract.'
  },
  filesystems: {
    stage: 'experimental',
    approval: 'unapproved',
    scope: 'undefined',
    disposition: 'inventory',
    group: { charter: sources.filesystemsCharter },
    reason: 'The group has not published an implementable wire contract.'
  }
} as const satisfies Record<string, McpSpecificationRecord>

export function isMcpServerSpecificationEligible(record: McpSpecificationRecord): boolean {
  if (record.scope !== 'server' || !record.source?.revision) return false
  return record.approval !== 'unapproved' || hasIndependentOwnershipEvidence(record.group)
}

function hasIndependentOwnershipEvidence(group: GroupAuthority | undefined): boolean {
  if (!group?.ownership) return false
  if ('url' in group.ownership) return true
  const charter = group.charter.source
  const evidence = group.ownership.source
  return evidence.repository !== charter.repository || evidence.path !== charter.path
}

const deprecatedCore = 'https://modelcontextprotocol.io/specification/2026-07-28/deprecated'
const earliestCoreRemoval = '2027-07-28'

export const MCP_SPECIFICATION_PROPOSAL_HEADS = [
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 2792,
    pin: sources.language.source,
    accepted: true
  },
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 3415,
    pin: sources.eventsSep.source,
    state: 'closed',
    accepted: true
  },
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 2624,
    pin: sources.interceptorsDraft.source,
    accepted: false
  },
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 1932,
    pin: sources.dpop.source,
    accepted: false
  },
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 2643,
    pin: sources.structuredAuthorizationDenialsLatest.source,
    accepted: false
  },
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 1933,
    pin: sources.wif.source,
    accepted: false
  },
  {
    repository: 'modelcontextprotocol/ext-server-card',
    number: 55,
    pin: sources.serverCardExtensions.source,
    state: 'closed',
    accepted: true
  },
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 3570,
    pin: sources.tasksCorePromotion.source,
    accepted: false
  },
  {
    repository: 'modelcontextprotocol/modelcontextprotocol',
    number: 3371,
    pin: sources.sdkExtensionPoints.source,
    accepted: false
  },
  {
    repository: 'modelcontextprotocol/ext-auth',
    number: 43,
    pin: sources.actionableDenials.source,
    accepted: false
  }
] as const

/** Runtime notices use only these catalog values, never request fields. */
export const MCP_SPECIFICATION_LIFECYCLE = {
  trustAnnotations: {
    featureId: reviewed.trustAnnotations.identifier,
    revision: reviewed.trustAnnotations.source.revision,
    sourceUrl: `${reviewed.trustAnnotations.source.repository}/blob/${reviewed.trustAnnotations.source.revision}/${reviewed.trustAnnotations.source.path}`,
    migration: 'Move result labels to io.modelcontextprotocol/data-labels under schemes.',
    adapterRemoval: 'later minor'
  },
  serverVariants: {
    featureId: 'io.modelcontextprotocol/server-variants',
    revision: reviewed.variants.source.revision,
    sourceUrl: pull(2053),
    migration: 'Publish distinct MCP endpoints for different tool sets.',
    adapterRemoval: 'later minor'
  },
  roots: {
    featureId: 'io.modelcontextprotocol/core-roots',
    revision: '2026-07-28',
    sourceUrl: deprecatedCore,
    migration: 'Pass directories through tool arguments, resource URIs, or server configuration.',
    earliestUpstreamRemoval: earliestCoreRemoval
  },
  sampling: {
    featureId: 'io.modelcontextprotocol/core-sampling',
    revision: '2026-07-28',
    sourceUrl: deprecatedCore,
    migration: 'Call the model provider API from the application.',
    earliestUpstreamRemoval: earliestCoreRemoval
  },
  logging: {
    featureId: 'io.modelcontextprotocol/core-logging',
    revision: '2026-07-28',
    sourceUrl: deprecatedCore,
    migration: 'Use OpenTelemetry for server observability.',
    earliestUpstreamRemoval: earliestCoreRemoval
  },
  dynamicClientRegistration: {
    featureId: 'dynamic-client-registration',
    revision: '2026-07-28',
    sourceUrl: deprecatedCore,
    migration: 'Use Client ID Metadata Documents.',
    earliestUpstreamRemoval: earliestCoreRemoval
  },
  samplingIncludeContext: {
    featureId: 'sampling-include-context',
    revision: '2025-11-25',
    sourceUrl: deprecatedCore,
    migration: 'Omit includeContext or set it to none.',
    earliestUpstreamRemoval: earliestCoreRemoval
  },
  legacyHttpSse: {
    featureId: 'http-with-sse',
    revision: '2025-03-26',
    sourceUrl: deprecatedCore,
    migration: 'Use Streamable HTTP.',
    earliestUpstreamRemoval: 'Three months after SEP-2596 reached Final.'
  }
} as const
