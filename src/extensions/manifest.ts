export type McpExtensionStatus = 'stable' | 'draft' | 'experimental'

export interface McpExtensionSource {
  repository?: string
  revision?: string
  url?: string
  path: string
  sha256: string
  packageVersion?: string
  packageName?: string
  trackHead?: boolean
}

export interface McpExtensionVersionRecord {
  status: McpExtensionStatus
  includedAt: string
  source: McpExtensionSource
}

/**
 * A reviewed upstream source that is tracked for implementation planning.
 *
 * These records are deliberately separate from MCP_EXTENSION_SUPPORT. A source
 * can be current upstream without being implemented by this adapter yet.
 */
export type McpExtensionMaturity = 'stable' | 'beta' | 'draft' | 'experimental' | 'undefined'

export interface McpLatestExtensionRecord {
  identifier?: string
  maturity: McpExtensionMaturity
  protocolEra?: string
  availability: 'reviewed' | 'unavailable'
  source?: McpExtensionSource
  reason?: string
}

const eventsAcceptedSource = {
  repository: 'https://github.com/pja-ant/modelcontextprotocol',
  revision: 'f77a5fe31b91c052dbfc2a37add98b9e84662b34',
  path: 'seps/3415-events-extension.md',
  sha256: '03b454b6c877cd93dded5827c6b8bf315cde0e839bd2e51ce1b752bd5f04e87b',
  trackHead: false
} as const satisfies McpExtensionSource

const eventsBetaSource = {
  repository: 'https://github.com/modelcontextprotocol/ext-events',
  revision: '537c03d0815f422ce2b347651185164d53abbd32',
  path: 'specification/beta/events/events.mdx',
  sha256: '74017734d41291fefc02a074bae4c345e97e532650bc969a4bf414f02348e608'
} as const satisfies McpExtensionSource

const eventsDraftSource = {
  repository: 'https://github.com/pja-ant/modelcontextprotocol',
  revision: 'b08e4f9dd684f39d846d94089487fbeb28e666f5',
  path: 'seps/0000-events-extension.md',
  sha256: 'ba056d7f8afb9c61dbfff6820ec25f691cd7eefaa1f55fd73c03ba6983bf40fa',
  trackHead: false
} as const satisfies McpExtensionSource

export const MCP_EXTENSION_SUPPORT = {
  protocol: {
    current: '2026-07-28',
    supported: ['2026-07-28', '2025-11-25'],
    versions: {
      '2026-07-28': {
        status: 'stable',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: '0b22bfed6e94c0c7751046d2e845fac954cac8a7',
          path: 'schema/2026-07-28/schema.json',
          sha256: 'edbb197ed0f92e90d658866e23cf76f107df0caac5ce25c2b9e64e1ca9a6314a'
        }
      },
      '2025-11-25': {
        status: 'stable',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: '38c84e9f93ad191d9eb26d92b945d17bd0efcaf3',
          path: 'schema/2025-11-25/schema.json',
          sha256: '1ffe4c5577974012f5fa02af14ea88df4b7146679df1abaaad497c8d9230ca8a'
        }
      }
    }
  },
  tasks: {
    identifier: 'io.modelcontextprotocol/tasks',
    maturity: 'beta',
    current: '2026-07-28',
    draft: 'draft-b3d28ac',
    versions: {
      '2026-07-28': {
        status: 'stable',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: '5f5440bb26a62e2cf3440b92da5a667efa03b267',
          path: 'seps/2663-tasks-extension.md',
          sha256: 'f311ca76f5d10545cf422a947af4f8a257f197cdd0ec6709b5fee0a2a65bcf80'
        }
      },
      'draft-b3d28ac': {
        status: 'draft',
        includedAt: '2026-10-22',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-tasks',
          revision: 'b3d28aceaa6d49f5f92258e3d06b61ad6f111e84',
          path: 'specification/draft/tasks.md',
          sha256: '5d1dd2d95c287f7defa97b20823990a3908f9ed93d49977ac8d5de559b6ff49b'
        }
      }
    },
    historicalDrafts: {
      draft: {
        status: 'draft',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-tasks',
          revision: '2c1425d9a288b9b1f489430fe1e00bb392b47e48',
          path: 'specification/draft/tasks.md',
          sha256: 'ae908a883d8489f1ebfee47496dd8818f182b467a4196c17df98b40a3d8b2b11'
        }
      },
      'draft-5246bc3': {
        status: 'draft',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-tasks',
          revision: '5246bc3d0253c1c4b09e682f690b7e8b97362500',
          path: 'specification/draft/tasks.md',
          sha256: '7fd574093a5c4e29da19a0d7683693af7b93a276f3ce37343664c9e12f4d039a',
          packageVersion: '0.2.2',
          packageName: '@modelcontextprotocol/ext-tasks'
        }
      }
    }
  },
  auth: {
    identifier: 'mcp-authorization',
    current: '2026-07-28',
    versions: {
      '2026-07-28': {
        status: 'stable',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: '5f5440bb26a62e2cf3440b92da5a667efa03b267',
          path: 'docs/specification/2026-07-28/basic/authorization/index.mdx',
          sha256: 'e31841f18b21f83f984689c0b0409577139cc50b698ce7c8fbd09a8c920a5241'
        }
      },
      draft: {
        status: 'draft',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: '0b22bfed6e94c0c7751046d2e845fac954cac8a7',
          path: 'docs/specification/draft/basic/authorization/index.mdx',
          sha256: 'a79398249229adb9af9c9b41cd0c653c11b0df6444700c61b7d6b88106e54bba'
        }
      },
      '2025-11-25': {
        status: 'stable',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: '38c84e9f93ad191d9eb26d92b945d17bd0efcaf3',
          path: 'docs/specification/2025-11-25/basic/authorization.mdx',
          sha256: '8182f6a204013b497369c2ad690ff313f8bd1d2ce9ebb68e8f5d0392aa348cb9'
        }
      },
      '2025-06-18': {
        status: 'stable',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: 'f5ccad944fdf2b7d9cc70cf817f66ca5a8aa03a4',
          path: 'docs/specification/2025-06-18/basic/authorization.mdx',
          sha256: 'f9a7ebfc5e56aa9717934aaaf5e9dd0310fcfdc942b21b09248653adeb723025'
        }
      }
    },
    clientCredentials: {
      identifier: 'io.modelcontextprotocol/oauth-client-credentials',
      current: '2026-07-28',
      versions: {
        '2026-07-28': {
          status: 'stable',
          includedAt: '2026-11-05',
          source: {
            repository: 'https://github.com/modelcontextprotocol/ext-auth',
            revision: '15ca394e00a66434520b9ade26294999295a43ae',
            path: 'specification/stable/oauth-client-credentials/2026-07-28/oauth-client-credentials.mdx',
            sha256: '5690dfd64fe3fc8bfedb1e0aa86bbfb56a893b90b0386a3df1f4f2f6a541d277'
          }
        }
      }
    },
    enterpriseManagedAuthorization: {
      identifier: 'io.modelcontextprotocol/enterprise-managed-authorization',
      current: '2026-07-28',
      versions: {
        '2026-07-28': {
          status: 'stable',
          includedAt: '2026-11-05',
          source: {
            repository: 'https://github.com/modelcontextprotocol/ext-auth',
            revision: '15ca394e00a66434520b9ade26294999295a43ae',
            path: 'specification/stable/enterprise-managed-authorization/2026-07-28/enterprise-managed-authorization.mdx',
            sha256: '4e603853161fa8bf0e49c07497437fc36c5078a2c40c9c87cb7ff244d09349ce'
          }
        },
        '2026-06-17': {
          status: 'stable',
          includedAt: '2026-07-30',
          source: {
            repository: 'https://github.com/modelcontextprotocol/ext-auth',
            revision: 'fb374c7db2b34f18ca9183882e0beecdf661892b',
            path: 'specification/stable/enterprise-managed-authorization.mdx',
            sha256: 'df4fe01daec0eac6069e17a293d4ed7e197ab20463038d806f71e63b22fd8986'
          }
        }
      }
    }
  },
  apps: {
    identifier: 'io.modelcontextprotocol/ui',
    current: '2026-01-26',
    draft: 'draft',
    versions: {
      '2026-01-26': {
        status: 'stable',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-apps',
          revision: 'v1.7.5',
          path: 'specification/2026-01-26/apps.mdx',
          sha256: 'ee452a7d1b9b7fb900acfeb4d6932d3963375b0f3f37d196a4b93eb80312af0e',
          packageVersion: '1.7.5'
        }
      },
      draft: {
        status: 'draft',
        includedAt: '2026-07-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-apps',
          revision: '28501ce9f6db6f3adf170915ebdbb2dac6915da3',
          path: 'specification/draft/apps.mdx',
          sha256: '4baa134d22ecb1cfca7bf07db8c35a68c65e69c3e156ef80d22142547b56fa46'
        }
      }
    }
  },
  skills: {
    identifier: 'io.modelcontextprotocol/skills',
    maturity: 'beta',
    current: 'c1aa87e4c381c82b99aa37471d0eae4ab50f9985',
    versions: {
      c1aa87e4c381c82b99aa37471d0eae4ab50f9985: {
        status: 'stable',
        includedAt: '2026-10-22',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-skills',
          revision: 'c1aa87e4c381c82b99aa37471d0eae4ab50f9985',
          path: 'specification/stable/skills.mdx',
          sha256: '6e33a33762783a02dc4c13c889dda5b8d7c525649012cf77da12d80c04ce6851'
        }
      },
      '167da6c0d42c247a8f8470228a10ca711e3f6c45': {
        status: 'stable',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-skills',
          revision: '167da6c0d42c247a8f8470228a10ca711e3f6c45',
          path: 'specification/stable/skills.mdx',
          sha256: 'b8b4c2faf0ef38d72114b8ea2c4e29bbba1d30151b8dc3b476ca31f685de610c'
        }
      }
    }
  },
  serverCard: {
    identifier: 'io.modelcontextprotocol/server-card',
    maturity: 'beta',
    current: '28db12c9b4a379489d46e49bf1bd4a991f05c9b7',
    versions: {
      '28db12c9b4a379489d46e49bf1bd4a991f05c9b7': {
        status: 'stable',
        includedAt: '2026-11-30',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-server-card',
          revision: '28db12c9b4a379489d46e49bf1bd4a991f05c9b7',
          path: 'schema.json',
          sha256: '8d17e2236f975a55d06ec2e6ff38f888fe656d51550e0ee4714ead8c3f610128'
        }
      },
      '526201bbc80231daa40ffcdecfc9da4e54e5dc93': {
        status: 'stable',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-server-card',
          revision: '526201bbc80231daa40ffcdecfc9da4e54e5dc93',
          path: 'schema.json',
          sha256: '2c772b51edb367f154771d84ddbae87ddba00a624422c8e46f218a9ac03bf042'
        }
      }
    },
    historicalDrafts: {
      '76c9875e65dea657f4e3ec0079e5a0885c801fa8': {
        status: 'draft',
        includedAt: '2026-11-05',
        source: {
          repository: 'https://github.com/modelcontextprotocol/ext-server-card',
          revision: '76c9875e65dea657f4e3ec0079e5a0885c801fa8',
          path: 'schema.json',
          sha256: 'f6ec5128a849171edabcdcb5a7d4df2d3ed932d4a15e617aec6be2deb3a694c9',
          trackHead: false
        }
      }
    }
  },
  files: {
    identifier: 'io.modelcontextprotocol/files',
    maturity: 'draft',
    current: 'de5d3fb0e82cbc6ed3c5f2644704f6d81897106b',
    versions: {
      de5d3fb0e82cbc6ed3c5f2644704f6d81897106b: {
        status: 'draft',
        includedAt: '2026-12-21',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-file-uploads',
          revision: 'de5d3fb0e82cbc6ed3c5f2644704f6d81897106b',
          path: 'specification/draft/file-uploads.md',
          sha256: '254f2a92a34177622712a593a2565c22914dddbe1c26f4b4143449080c720752'
        }
      }
    }
  },
  interceptors: {
    identifier: 'io.modelcontextprotocol/interceptors',
    current: '5ce90487d0b476b3a5da8c02812ba309bed5add1',
    versions: {
      '5ce90487d0b476b3a5da8c02812ba309bed5add1': {
        status: 'experimental',
        includedAt: '2026-12-28',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-interceptors',
          revision: '5ce90487d0b476b3a5da8c02812ba309bed5add1',
          path: 'docs/sep.md',
          sha256: '935f21220c39d811f984eac592969e25f264d0397bff82f00c6225d71e283d0c'
        }
      }
    },
    historicalDrafts: {
      '07c89a24879eb2231e2afb72942643ebc8dfe485': {
        status: 'experimental',
        includedAt: '2026-11-05',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-interceptors',
          revision: '07c89a24879eb2231e2afb72942643ebc8dfe485',
          path: 'docs/sep.md',
          sha256: '0f37696aaa74f269aa5cdb1e1048fa243d9d5c1cf5c400490d92606817af74c2'
        }
      },
      faf1583a9c1b3d059043b191bd21fd44d65049a7: {
        status: 'experimental',
        includedAt: '2026-10-22',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-interceptors',
          revision: 'faf1583a9c1b3d059043b191bd21fd44d65049a7',
          path: 'docs/sep.md',
          sha256: 'e486a4e7a50f2a704bf94785d0de48a66ab727c24991a44a281193ba4ce5bb7e'
        }
      },
      b60459844cc95f2170297ebe1c84b7de8b752953: {
        status: 'experimental',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-interceptors',
          revision: 'b60459844cc95f2170297ebe1c84b7de8b752953',
          path: 'docs/sep.md',
          sha256: '1ccbb25046161f10e631ff4fce20742a816dd5fa018e466a7551cb8675200a35'
        }
      }
    }
  },
  variants: {
    identifier: 'io.modelcontextprotocol/server-variants',
    current: '53448f2fab9ac0fddf602db441245625b598ca4e',
    versions: {
      '53448f2fab9ac0fddf602db441245625b598ca4e': {
        status: 'experimental',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          revision: '53448f2fab9ac0fddf602db441245625b598ca4e',
          path: 'seps/2053-server-variants.md',
          sha256: 'acb459c128b2b26af772f878919c40d7a7a0c23d364c594c08cf01e733b95d15',
          trackHead: false
        }
      }
    }
  },
  events: {
    identifier: 'io.modelcontextprotocol/events',
    maturity: 'beta',
    current: eventsBetaSource.revision,
    versions: {
      [eventsBetaSource.revision]: {
        status: 'stable',
        includedAt: '2026-12-21',
        source: eventsBetaSource
      },
      c77b84395eff0ae32f53b0516c2214fe276ed050: {
        status: 'stable',
        includedAt: '2026-11-30',
        source: {
          ...eventsBetaSource,
          revision: 'c77b84395eff0ae32f53b0516c2214fe276ed050',
          sha256: '9ede0b8034524b149464d5b69193a053798cc7e2427a4a1eb22d3eb0a993e55d'
        }
      },
      [eventsAcceptedSource.revision]: {
        status: 'draft',
        includedAt: '2026-11-11',
        source: eventsAcceptedSource
      }
    },
    historicalDrafts: {
      [eventsDraftSource.revision]: {
        status: 'draft',
        includedAt: '2026-11-05',
        source: eventsDraftSource
      },
      d5316be214be2e76e51462069c1d67e00a5a7619: {
        status: 'experimental',
        includedAt: '2026-10-22',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-triggers-events',
          revision: 'd5316be214be2e76e51462069c1d67e00a5a7619',
          path: 'docs/design-sketch-proposal.md',
          sha256: '4a3f75a1db48d99f7baa38f4a0129ec5876dcf81935f5ab7bf43715016491f59'
        }
      },
      '6682596d65eec778fe0b8b1f43b4e89d2fe2c546': {
        status: 'experimental',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-triggers-events',
          revision: '6682596d65eec778fe0b8b1f43b4e89d2fe2c546',
          path: 'docs/design-sketch-proposal.md',
          sha256: 'a4ca4ea18b10e3fe53595c73e593a92d3445ae75897fd8ab15e88bf781efeb5a'
        }
      }
    }
  },
  actionMetadata: {
    identifier: 'io.modelcontextprotocol/action-metadata',
    current: 'fecace78a9552f70ba735d750fc3c4b190e20429',
    versions: {
      fecace78a9552f70ba735d750fc3c4b190e20429: {
        status: 'experimental',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
          revision: 'fecace78a9552f70ba735d750fc3c4b190e20429',
          path: 'specification/draft/action-metadata.mdx',
          sha256: '985a052969d9b8f67b98e46bb564b62960de47c1e43fdf8f8b9eb157bf50532f'
        }
      }
    }
  },
  dataLabels: {
    identifier: 'io.modelcontextprotocol/data-labels',
    current: '427b71649ba06333fc8e1b09ea70d30aa097f603',
    versions: {
      '427b71649ba06333fc8e1b09ea70d30aa097f603': {
        status: 'experimental',
        includedAt: '2026-12-21',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
          revision: '427b71649ba06333fc8e1b09ea70d30aa097f603',
          path: 'specification/draft/data-labels.mdx',
          sha256: '86f5c9e0ae15222550288a5287e580757105dea2c8bce8d7496304454d209939'
        }
      }
    }
  },
  primitiveAnnotations: {
    identifier: 'io.modelcontextprotocol/primitive-annotations',
    current: '427b71649ba06333fc8e1b09ea70d30aa097f603',
    versions: {
      '427b71649ba06333fc8e1b09ea70d30aa097f603': {
        status: 'experimental',
        includedAt: '2026-12-21',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
          revision: '427b71649ba06333fc8e1b09ea70d30aa097f603',
          path: 'specification/draft/primitive-annotations.mdx',
          sha256: 'ddc851dd49eb19ae64ba3c5b2542a7afd1f27ff7c7b0998151e21d33a7be8efb'
        }
      }
    }
  },
  trustAnnotations: {
    identifier: 'io.modelcontextprotocol/trust-annotations',
    current: 'fecace78a9552f70ba735d750fc3c4b190e20429',
    versions: {
      fecace78a9552f70ba735d750fc3c4b190e20429: {
        status: 'experimental',
        includedAt: '2026-10-01',
        source: {
          repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
          revision: 'fecace78a9552f70ba735d750fc3c4b190e20429',
          path: 'specification/draft/trust-annotations.mdx',
          sha256: '3cc0123157d3ea4489729d8498489e12787297dcfe1f09a5bb02a4a6b0f55b7d'
        }
      }
    }
  }
} as const satisfies Record<string, unknown>

/**
 * Latest upstream records reviewed for the implementation inventory.
 *
 * This is not a support claim. Existing codecs and aliases above remain the
 * compatibility contract until a later implementation work product promotes a
 * reviewed record into MCP_EXTENSION_SUPPORT.
 */
export const MCP_EXTENSION_LATEST_REVIEWED = {
  coreTypeScriptSchema: {
    identifier: 'io.modelcontextprotocol/core-typescript-schema',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'schema/2026-07-28/schema.ts',
      sha256: '9e562041dfefccfaa0aefc409238880f9fbb0ccf469b61d8a663fb419c14455e'
    }
  },
  coreDraftTypeScriptSchema: {
    identifier: 'io.modelcontextprotocol/core-typescript-schema',
    maturity: 'draft',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'schema/draft/schema.ts',
      sha256: '8233618adbe9856d2bdef5f3132cae87017642f9d17b2a5b6367349cdb6b041f'
    }
  },
  coreSchema: {
    identifier: 'io.modelcontextprotocol/core',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'schema/2026-07-28/schema.json',
      sha256: '5f1f428cc8902fd3c3ecacf35dba3c1befe968a37767cc5e25d035764981f039'
    }
  },
  coreTools: {
    identifier: 'io.modelcontextprotocol/core-tools',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'docs/specification/2026-07-28/server/tools.mdx',
      sha256: 'f3921454c94c62268706ad0cd753c90c89ef1e3d29987e206ca43e0e4fe4852d'
    }
  },
  coreMrtr: {
    identifier: 'io.modelcontextprotocol/core-mrtr',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/basic/patterns/mrtr.mdx',
      sha256: '21f75d07cab088bd283cbca0d815dd4ff09a89f8b417189007b0acbecb8b2721'
    }
  },
  coreAuthorization: {
    identifier: 'mcp-authorization',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/basic/authorization/index.mdx',
      sha256: '65ebc52e39d22886327e69fe3a4c2d3e310e61c5b57627bcaf443353f50f026e'
    }
  },
  coreDraftSchema: {
    identifier: 'io.modelcontextprotocol/core',
    maturity: 'draft',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'schema/draft/schema.json',
      sha256: '1a6f9a8b5f21b83a9d076b10101c4d2bf8e1e052ad9b086e2f8631dcfe1df451'
    }
  },
  coreBasic: {
    identifier: 'io.modelcontextprotocol/core-basic',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'docs/specification/2026-07-28/basic/index.mdx',
      sha256: '274e405d220d3a9a93e81fc787f7518ae942d0499390cd31b0e23a9206771c4a'
    }
  },
  coreVersioning: {
    identifier: 'io.modelcontextprotocol/core-versioning',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/basic/versioning.mdx',
      sha256: 'c243faf00ae732e5ebd1506262bc228d9d39921302d5ee353104ce3c7bce2c7b'
    }
  },
  coreStreamableHttp: {
    identifier: 'io.modelcontextprotocol/core-streamable-http',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'docs/specification/2026-07-28/basic/transports/streamable-http.mdx',
      sha256: 'c51ecfeb62b154f300c19598b14a1949c88ea97358368da56a57cc54cfdc0562'
    }
  },
  coreCancellation: {
    identifier: 'io.modelcontextprotocol/core-cancellation',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '80041ab0a139a8f4fb3adbc99f7ae9113ea59671',
      path: 'docs/specification/2026-07-28/basic/patterns/cancellation.mdx',
      sha256: '396030784a4af9b734a1c8d4faed13b31077e4a3a1f03c9c1f2048ec52794ba4'
    }
  },
  coreProgress: {
    identifier: 'io.modelcontextprotocol/core-progress',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/basic/patterns/progress.mdx',
      sha256: '3279f42c61caf3f7716cea9266cbb1ece6b69f3ece2e065038494704745a76e4'
    }
  },
  coreSubscriptions: {
    identifier: 'io.modelcontextprotocol/core-subscriptions',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '80041ab0a139a8f4fb3adbc99f7ae9113ea59671',
      path: 'docs/specification/2026-07-28/basic/patterns/subscriptions.mdx',
      sha256: '8333cbc3280cad293e96b4a20c3200face8e185ebf58f1c4a51c35bb96654abd'
    }
  },
  coreDiscover: {
    identifier: 'io.modelcontextprotocol/core-discover',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '80041ab0a139a8f4fb3adbc99f7ae9113ea59671',
      path: 'docs/specification/2026-07-28/server/discover.mdx',
      sha256: '3fe1f5b5f1528014216b1e49cc3363b3c689c36bcb80a6957ddca6a04cea409c'
    }
  },
  coreResources: {
    identifier: 'io.modelcontextprotocol/core-resources',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/server/resources.mdx',
      sha256: '0267e4bae94e8416a6dcac5104eefca547f5d32fe1963a828326efdcf66bdcb0'
    }
  },
  corePrompts: {
    identifier: 'io.modelcontextprotocol/core-prompts',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/server/prompts.mdx',
      sha256: '7a09296d3483ccd717128cc1aa1ad55f100bea0850dfeae3341b5975e99e9160'
    }
  },
  coreCompletion: {
    identifier: 'io.modelcontextprotocol/core-completion',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/server/utilities/completion.mdx',
      sha256: '30cc7cb389a0d47457b6120a61f5df4e406746b043db2cd728acbc5ebb2ac63a'
    }
  },
  corePagination: {
    identifier: 'io.modelcontextprotocol/core-pagination',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/server/utilities/pagination.mdx',
      sha256: '8c108cc71958c47315aaea3e9ba766ea1ed1d784790a6f30f375ef64d4f5e6fd'
    }
  },
  coreCaching: {
    identifier: 'io.modelcontextprotocol/core-caching',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/server/utilities/caching.mdx',
      sha256: '7fe6ef085068e64340cb2874c83c31a535992bcbe5d307a54c99cb7755dfa39b'
    }
  },
  coreLogging: {
    identifier: 'io.modelcontextprotocol/core-logging',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '80041ab0a139a8f4fb3adbc99f7ae9113ea59671',
      path: 'docs/specification/2026-07-28/server/utilities/logging.mdx',
      sha256: '4e77ec3257e07ad69bfd6ed902771f14d6498b60fe6c9c325b8ff4bfc35647a6'
    }
  },
  coreRoots: {
    identifier: 'io.modelcontextprotocol/core-roots',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '80041ab0a139a8f4fb3adbc99f7ae9113ea59671',
      path: 'docs/specification/2026-07-28/client/roots.mdx',
      sha256: '016aea34d76ccce86a82509dbf2699833bb8547bde5b3f4a8eb086dfd26a9ba2'
    }
  },
  coreSampling: {
    identifier: 'io.modelcontextprotocol/core-sampling',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '1f91d4918d3ac1bcba1ecfa06832c2ef1429994c',
      path: 'docs/specification/2026-07-28/client/sampling.mdx',
      sha256: 'cada5cb7051a368165ccd25f107c11eb64552567327fe631b7991e6e668f24ec'
    }
  },
  coreElicitation: {
    identifier: 'io.modelcontextprotocol/core-elicitation',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: 'dcf4f11c25ada31a703bfc43021cf1b7ea087745',
      path: 'docs/specification/2026-07-28/client/elicitation.mdx',
      sha256: 'a57c657df84629da0d9729f14f0efe4b1851421c60b9518c4174f9abce8c5469'
    }
  },
  tasksStable: {
    identifier: 'io.modelcontextprotocol/tasks',
    maturity: 'beta',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-tasks',
      revision: '09781e83a0ff0367b7df591ceb21ad9562d0e229',
      path: 'specification/2026-07-28/tasks.md',
      sha256: '6e1814a57d2adc9082f40c5b61a76f07c27de85c98ee30dd1ea9cf3f0bc885e2',
      packageVersion: '0.2.2',
      packageName: '@modelcontextprotocol/ext-tasks'
    }
  },
  tasksDraft: {
    identifier: 'io.modelcontextprotocol/tasks',
    maturity: 'draft',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-tasks',
      revision: '09781e83a0ff0367b7df591ceb21ad9562d0e229',
      path: 'specification/draft/tasks.md',
      sha256: 'a4dbc90dcefdec69481cbbd24c19ad6a9747f482a3e4f41109d243b7a64ff8fa',
      packageVersion: '0.2.2',
      packageName: '@modelcontextprotocol/ext-tasks'
    }
  },
  authEnterprise: {
    identifier: 'io.modelcontextprotocol/enterprise-managed-authorization',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: MCP_EXTENSION_SUPPORT.auth.enterpriseManagedAuthorization.versions['2026-07-28'].source
  },
  authClientCredentials: {
    identifier: 'io.modelcontextprotocol/oauth-client-credentials',
    maturity: 'stable',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: MCP_EXTENSION_SUPPORT.auth.clientCredentials.versions['2026-07-28'].source
  },
  appsStable: {
    identifier: 'io.modelcontextprotocol/ui',
    maturity: 'stable',
    protocolEra: '2026-01-26',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-apps',
      revision: '82221c0c8ce7661efa6771c9d461511b1650495f',
      path: 'specification/2026-01-26/apps.mdx',
      sha256: 'ee452a7d1b9b7fb900acfeb4d6932d3963375b0f3f37d196a4b93eb80312af0e',
      packageVersion: '2.2.0',
      packageName: '@modelcontextprotocol/ext-apps'
    }
  },
  appsDraft: {
    identifier: 'io.modelcontextprotocol/ui',
    maturity: 'draft',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-apps',
      revision: '28501ce9f6db6f3adf170915ebdbb2dac6915da3',
      path: 'specification/draft/apps.mdx',
      sha256: '4baa134d22ecb1cfca7bf07db8c35a68c65e69c3e156ef80d22142547b56fa46',
      packageVersion: '2.2.0',
      packageName: '@modelcontextprotocol/ext-apps'
    }
  },
  skillsStable: {
    identifier: 'io.modelcontextprotocol/skills',
    maturity: 'beta',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-skills',
      revision: 'c1aa87e4c381c82b99aa37471d0eae4ab50f9985',
      path: 'specification/stable/skills.mdx',
      sha256: '6e33a33762783a02dc4c13c889dda5b8d7c525649012cf77da12d80c04ce6851'
    }
  },
  agentSkillsFormat: {
    identifier: 'agentskills.io/skill-format',
    maturity: 'stable',
    protocolEra: 'delegated',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/agentskills/agentskills',
      revision: '69ef37e9424c0a7ea9dd2293b559e43ec8176379',
      path: 'docs/specification.mdx',
      sha256: 'b9079c0c10b7930e8c6a20ff2bc10cda2a3343c55185120e3f1116a1a529b220'
    }
  },
  serverCard: {
    identifier: 'io.modelcontextprotocol/server-card',
    maturity: 'beta',
    protocolEra: 'final',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-server-card',
      revision: '28db12c9b4a379489d46e49bf1bd4a991f05c9b7',
      path: 'schema.json',
      sha256: '8d17e2236f975a55d06ec2e6ff38f888fe656d51550e0ee4714ead8c3f610128'
    }
  },
  serverCardFinalSep: {
    identifier: 'io.modelcontextprotocol/server-card',
    maturity: 'beta',
    protocolEra: 'final',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '80041ab0a139a8f4fb3adbc99f7ae9113ea59671',
      path: 'seps/2127-mcp-server-cards.md',
      sha256: 'b7691eee6daa21f0b556e48f83b73f9cc8e61e9ea2da17c1aaf3aa169b348461'
    }
  },
  serverCardDiscovery: {
    identifier: 'io.modelcontextprotocol/server-card-discovery',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/ext-server-card',
      revision: '28db12c9b4a379489d46e49bf1bd4a991f05c9b7',
      path: 'docs/discovery.md',
      sha256: 'e402dc9cf1247766fbc6988418ba5fdd558dbda9c84e9e007277cbb78b159f18'
    }
  },
  interceptors: {
    identifier: 'io.modelcontextprotocol/interceptors',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-interceptors',
      revision: '5ce90487d0b476b3a5da8c02812ba309bed5add1',
      path: 'docs/sep.md',
      sha256: '935f21220c39d811f984eac592969e25f264d0397bff82f00c6225d71e283d0c'
    }
  },
  variants: {
    identifier: 'io.modelcontextprotocol/server-variants',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
      revision: '53448f2fab9ac0fddf602db441245625b598ca4e',
      path: 'seps/2053-server-variants.md',
      sha256: 'acb459c128b2b26af772f878919c40d7a7a0c23d364c594c08cf01e733b95d15',
      trackHead: false
    }
  },
  variantsRepository: {
    identifier: 'io.modelcontextprotocol/server-variants-implementation',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-variants',
      revision: 'cfc05d6f5eb8829f9896d44a6d47360bd15c3b5c',
      path: 'README.md',
      sha256: 'dca88077d719d5c8d55fa128234a05d013f9bff3775005bdf2478d2752f57af6'
    }
  },
  toolAnnotations: {
    identifier: 'io.modelcontextprotocol/tool-annotations',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
      revision: 'eb074fab4a0014e56cc3eaa091fe6626937e73ea',
      path: 'README.md',
      sha256: '91f878aa49863a9666e0b24024d53509bf548ba605f1f0a57946fd0fe84c71f5'
    }
  },
  events: {
    identifier: MCP_EXTENSION_SUPPORT.events.identifier,
    maturity: 'beta',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: eventsBetaSource
  },
  triggersEvents: {
    identifier: 'io.modelcontextprotocol/triggers-events',
    maturity: 'experimental',
    protocolEra: 'historical-draft',
    availability: 'reviewed',
    source: {
      ...MCP_EXTENSION_SUPPORT.events.historicalDrafts.d5316be214be2e76e51462069c1d67e00a5a7619
        .source,
      trackHead: false
    },
    reason: 'The group replaced the legacy design sketch with SEP-3415.'
  },
  standardWebhooks: {
    identifier: 'standardwebhooks.com/specification',
    maturity: 'stable',
    protocolEra: 'delegated',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/standard-webhooks/standard-webhooks',
      revision: '4a8ee40c5bcb6157f856905cc8871040d41a78ce',
      path: 'spec/standard-webhooks.md',
      sha256: '4b48a873bf19e2cc3235321afb88bde51647f6e0c08d367c4f134182cf18fef7'
    }
  },
  ianaIpv4SpecialRegistry: {
    identifier: 'iana/ipv4-special-registry',
    maturity: 'stable',
    protocolEra: '2026-10-13',
    availability: 'reviewed',
    source: {
      url: 'https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry-1.csv',
      path: 'iana-ipv4-special-registry-1.csv',
      sha256: 'eb6a86019369dfaa928ce6122a9ffa64a60478654ea3122efd146892695d955b',
      trackHead: false
    }
  },
  ianaIpv6SpecialRegistry: {
    identifier: 'iana/ipv6-special-registry',
    maturity: 'stable',
    protocolEra: '2026-10-13',
    availability: 'reviewed',
    source: {
      url: 'https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry-1.csv',
      path: 'iana-ipv6-special-registry-1.csv',
      sha256: 'bf56772aef97fbf9b4a27c98b8511f2bb1ba96da4b9ccc12ab203a2496faba66',
      trackHead: false
    }
  },
  actionMetadata: {
    identifier: 'io.modelcontextprotocol/action-metadata',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
      revision: 'fecace78a9552f70ba735d750fc3c4b190e20429',
      path: 'specification/draft/action-metadata.mdx',
      sha256: '985a052969d9b8f67b98e46bb564b62960de47c1e43fdf8f8b9eb157bf50532f'
    }
  },
  dataLabels: {
    identifier: 'io.modelcontextprotocol/data-labels',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
      revision: '427b71649ba06333fc8e1b09ea70d30aa097f603',
      path: 'specification/draft/data-labels.mdx',
      sha256: '86f5c9e0ae15222550288a5287e580757105dea2c8bce8d7496304454d209939'
    }
  },
  primitiveAnnotations: {
    identifier: 'io.modelcontextprotocol/primitive-annotations',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
      revision: '427b71649ba06333fc8e1b09ea70d30aa097f603',
      path: 'specification/draft/primitive-annotations.mdx',
      sha256: 'ddc851dd49eb19ae64ba3c5b2542a7afd1f27ff7c7b0998151e21d33a7be8efb'
    }
  },
  trustAnnotations: {
    identifier: 'io.modelcontextprotocol/trust-annotations',
    maturity: 'experimental',
    protocolEra: 'draft',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-tool-annotations',
      revision: '427b71649ba06333fc8e1b09ea70d30aa097f603',
      path: 'specification/draft/trust-annotations.mdx',
      sha256: 'fd32d02b751aaf8594a551cc75e5f19b8ecb314e2d3c7b9127beee6f27c2859d'
    }
  },
  fileUploads: {
    identifier: 'io.modelcontextprotocol/files',
    maturity: 'draft',
    protocolEra: '2026-07-28',
    availability: 'reviewed',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-file-uploads',
      revision: 'de5d3fb0e82cbc6ed3c5f2644704f6d81897106b',
      path: 'specification/draft/file-uploads.md',
      sha256: '254f2a92a34177622712a593a2565c22914dddbe1c26f4b4143449080c720752'
    }
  },
  filesystems: {
    maturity: 'undefined',
    availability: 'reviewed',
    reason: 'The repository declares an experiment but defines no authoritative MCP wire contract.',
    source: {
      repository: 'https://github.com/modelcontextprotocol/experimental-ext-filesystems',
      revision: '386ba00c1dc25e6f94753a237e430b16381ac086',
      path: 'README.md',
      sha256: 'f8165d12be4d89729711d13d91ae49f8490e4d7e8cc66c61b1722dde68ee0813'
    }
  }
} as const satisfies Record<string, McpLatestExtensionRecord>

export type McpProtocolVersion = (typeof MCP_EXTENSION_SUPPORT.protocol.supported)[number]

export function resolvePinnedVersion<T extends Record<string, unknown>>(
  label: string,
  requested: string | undefined,
  current: keyof T & string,
  versions: T
): keyof T & string {
  const candidate = requested === undefined || requested === 'current' ? current : requested
  if (Object.hasOwn(versions, candidate)) return candidate as keyof T & string

  const supported = ['current', ...Object.keys(versions)].join(', ')
  throw new TypeError(
    `Unsupported ${label} specification version "${candidate}". Supported: ${supported}`
  )
}

export function resolveLatestReviewedVersion<T extends Record<string, unknown>>(
  label: string,
  requested: string | undefined,
  current: keyof T & string,
  records: T
): keyof T & string {
  return resolvePinnedVersion(label, requested, current, records)
}
