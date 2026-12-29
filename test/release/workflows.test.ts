import { expect, test } from 'bun:test'
import { parse } from 'yaml'

const root = new URL('../../', import.meta.url)

async function workflow(name: string) {
  return parse(await Bun.file(new URL(`.github/workflows/${name}.yml`, root)).text())
}

test('retire the previous release entry points', async () => {
  for (const path of [
    'release-please-config.json',
    '.release-please-manifest.json',
    '.github/workflows/publish-ui.yml'
  ]) {
    expect(await Bun.file(new URL(path, root)).exists()).toBe(false)
  }
})

test('dispatch validates by default and release pushes come only from main', async () => {
  const release = await workflow('release')
  expect(Object.keys(release.on).sort()).toEqual(['push', 'workflow_dispatch'])
  expect(release.on.push.branches).toEqual(['main'])
  expect(release.on.workflow_dispatch.inputs).toEqual({
    channel: {
      description: expect.any(String),
      type: 'choice',
      options: ['validate', 'canary', 'stable'],
      default: 'validate'
    },
    source_sha: { description: expect.any(String), type: 'string' },
    run_id: { description: expect.any(String), type: 'string' },
    release_tag: { description: expect.any(String), type: 'string' }
  })
  expect(release.jobs.route.if).toBe("github.ref == 'refs/heads/main'")
  expect(release.jobs.version.if).toContain("github.event_name == 'push'")
  expect(release.jobs.publish.if).not.toContain('validate')
  expect(release.jobs.publish.if).toContain('["canary","stable"]')
  expect(release.jobs.publish.if).toContain("needs.qualify.result == 'success'")
  expect(release.jobs.verify.if).toContain("needs.publish.result == 'success'")
  expect(release.jobs.publish.needs).toEqual(['route', 'qualify', 'legacy'])
  expect(release.jobs.verify.needs).toEqual(['route', 'qualify', 'legacy', 'publish'])
})

test('PR and release workflows use the same read-only qualification job', async () => {
  const [ci, release, qualify] = await Promise.all([
    workflow('ci'),
    workflow('release'),
    workflow('qualify')
  ])
  const shared = './.github/workflows/qualify.yml'
  expect(Object.keys(ci.on).sort()).toEqual(['pull_request', 'workflow_dispatch'])
  expect(Object.keys(qualify.on)).toEqual(['workflow_call'])
  expect(ci.permissions).toEqual({ contents: 'read' })
  expect(ci.jobs.identify.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' })
  expect(ci.jobs.verify.uses).toBe(shared)
  expect(release.jobs.qualify.uses).toBe(shared)
  expect(release.jobs.qualify.permissions).toEqual({ contents: 'read' })
  expect(qualify.permissions).toEqual({ contents: 'read' })
  expect(Object.keys(qualify.jobs)).toEqual(['verify'])
  expect(qualify.jobs.verify['runs-on']).toBe('ubuntu-latest')
  expect(qualify.jobs.verify.permissions).toBeUndefined()
  const steps = qualify.jobs.verify.steps as { run?: string; if?: string; uses?: string }[]
  const install = steps.findIndex(({ run }) => run === 'bun ci')
  expect(install).toBeGreaterThanOrEqual(0)
  expect(
    steps.findIndex(({ run }) => run === 'bun scripts/release-notes.ts check')
  ).toBeGreaterThan(install)
  expect(steps.some(({ run }) => run?.includes('bun run intent:validate --github-summary'))).toBe(
    true
  )
  expect(steps.some(({ run }) => run?.includes('bun scripts/release/snapshot.ts'))).toBe(true)
  expect(steps.find(({ uses }) => uses?.startsWith('actions/upload-artifact@'))?.if).toContain(
    "github.event_name != 'pull_request' && inputs.channel != 'validate'"
  )
})

test('only npm publication receives OIDC in the release workflow', async () => {
  const release = await workflow('release')
  expect(release.permissions).toEqual({})
  const permissions = Object.fromEntries(
    Object.entries(release.jobs).map(([name, job]) => [
      name,
      (job as { permissions: unknown }).permissions
    ])
  )
  expect(permissions).toEqual({
    route: { contents: 'read', 'pull-requests': 'read', actions: 'read' },
    qualify: { contents: 'read' },
    version: { contents: 'write', 'pull-requests': 'write', actions: 'write' },
    legacy: { contents: 'read' },
    publish: { contents: 'read', 'id-token': 'write' },
    verify: { contents: 'write' }
  })
  expect(release.jobs.publish.concurrency).toEqual({ group: 'npm-promotions', queue: 'max' })
  expect(release.jobs.publish.environment).toBeUndefined()
  expect(release.jobs.verify.environment).toBe('npm-registry-visibility')
})

test('pin external actions and disable checkout credential persistence in release and CI', async () => {
  for (const name of ['ci', 'release', 'qualify']) {
    const { jobs } = await workflow(name)
    for (const job of Object.values(jobs) as {
      steps?: { uses?: string; with?: Record<string, unknown> }[]
    }[]) {
      for (const step of job.steps ?? []) {
        if (!step.uses) continue
        expect(step.uses).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/)
        if (step.uses.startsWith('actions/checkout@')) {
          expect(step.with?.['persist-credentials']).toBe(false)
        }
      }
    }
  }
})
