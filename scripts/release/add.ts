import { constants } from 'node:fs'
import { copyFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withReleaseWorkspace } from './workspace.js'

const root = process.cwd()
const cli = fileURLToPath(import.meta.resolve('@changesets/cli/bin.js'))
const args = Bun.argv.slice(2)
if (args.includes('--open')) throw new Error('Open the generated file after it is copied back.')

await withReleaseWorkspace(root, async (workspace) => {
  const changesets = join(workspace, '.changeset')
  const existing = new Set(await readdir(changesets))
  const child = Bun.spawn([process.execPath, cli, 'add', ...args], {
    cwd: workspace,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit'
  })
  if (await child.exited) throw new Error('Changesets could not create a release note.')
  const created = (await readdir(changesets)).filter(
    (name) => name.endsWith('.md') && !existing.has(name)
  )
  for (const name of created) {
    await copyFile(join(changesets, name), join(root, '.changeset', name), constants.COPYFILE_EXCL)
    console.log('Created .changeset/' + name)
  }
})
