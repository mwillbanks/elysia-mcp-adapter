import { mkdir, mkdtemp, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const releaseWorkspacePaths = {
  '.': 'packages/core',
  'packages/ui': 'packages/ui'
} as const

export async function withReleaseWorkspace<T>(
  root: string,
  run: (workspace: string) => Promise<T>
): Promise<T> {
  const entries = await readdir(join(root, '.changeset'), { withFileTypes: true })
  if (entries.some((entry) => entry.name === 'pre' || entry.name === 'pre.json')) {
    throw new Error(
      'Unsupported .changeset/pre or .changeset/pre.json; use stable top-level changesets.'
    )
  }
  const workspace = await mkdtemp(join(tmpdir(), 'elysia-release-'))
  try {
    const paths = Object.values(releaseWorkspacePaths)
    // Changesets excludes the root from release plans in Bun workspaces.
    await Bun.write(
      join(workspace, 'package.json'),
      JSON.stringify({
        name: 'elysia-release-workspace',
        private: true,
        workspaces: paths
      })
    )
    await Bun.write(join(workspace, 'bun.lock'), '{ "lockfileVersion": 1 }\n')

    for (const [source, target] of Object.entries(releaseWorkspacePaths)) {
      const { name, version, peerDependencies } = await Bun.file(
        join(root, source, 'package.json')
      ).json()
      await Bun.write(
        join(workspace, target, 'package.json'),
        JSON.stringify(
          {
            name,
            version,
            peerDependencies
          },
          null,
          2
        ) + '\n'
      )
      const changelog = Bun.file(join(root, source, 'CHANGELOG.md'))
      if (await changelog.exists())
        await Bun.write(join(workspace, target, 'CHANGELOG.md'), changelog)
    }

    const changesets = join(workspace, '.changeset')
    await mkdir(changesets)
    for (const entry of entries) {
      if (entry.isFile()) {
        await Bun.write(
          join(changesets, entry.name),
          Bun.file(join(root, '.changeset', entry.name))
        )
      }
    }
    const modules = fileURLToPath(new URL('../../node_modules', import.meta.url))
    await symlink(modules, join(workspace, 'node_modules'), 'junction')
    return await run(workspace)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
}
