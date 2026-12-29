import { expect, test } from 'bun:test'
import { route, type ReleaseEvent } from '../../scripts/release/route.js'

const sha = 'a'.repeat(40)
const parent = 'b'.repeat(40)
const push: ReleaseEvent = { event: 'push', sha, parent, onMain: true }
const dispatch: ReleaseEvent = { ...push, event: 'workflow_dispatch' }
const version = {
  author: 'github-actions[bot]',
  branch: 'changeset-release/main',
  sameRepository: true,
  base: 'main',
  merge: sha,
  parent,
  matchesPlan: true
}

test('blank dispatch only validates and conflicting selectors fail closed', () => {
  expect(route(dispatch)).toBe('validate')
  for (const fields of [
    { source: sha },
    { runId: '1' },
    { channel: 'canary' },
    { channel: 'stable', source: sha },
    { channel: 'canary', source: sha, runId: '1', tag: 'v1.0.0' },
    { channel: 'canary', source: sha, runId: '0' },
    { channel: 'canary', source: sha, runId: '1', onMain: false }
  ])
    expect(() => route({ ...dispatch, ...fields })).toThrow()
})

test('only verified version merges replace a canary, including squash merges', () => {
  const ordinary = { ...push, title: 'chore: version packages' }
  expect(route(ordinary)).toBe('canary')
  expect(route({ ...push, version })).toBe('stable')
  expect(route({ ...dispatch, version, source: sha, channel: 'stable' })).toBe('stable')
  expect(route({ ...dispatch, source: sha, channel: 'canary', runId: '42' })).toBe('canary')
  for (const fields of [
    { author: 'contributor' },
    { branch: 'feature' },
    { sameRepository: false },
    { base: 'next' },
    { merge: parent },
    { parent: sha },
    { matchesPlan: false }
  ])
    expect(() => route({ ...push, version: { ...version, ...fields } })).toThrow()
  expect(() =>
    route({ ...dispatch, version, source: sha, channel: 'canary', runId: '3' })
  ).toThrow()
})

test('historical recovery requires a final release for the matching adapter tag', () => {
  const tag = 'elysia-mcp-adapter-v0.7.1'
  const legacy = {
    name: '@mwillbanks/elysia-mcp-adapter',
    version: '0.7.1',
    tag_name: tag,
    draft: false,
    prerelease: false
  }
  expect(route({ ...dispatch, tag, legacy })).toBe('legacy')
  for (const fields of [
    { name: 'wrong' },
    { version: '0.7.2' },
    { tag_name: 'other' },
    { draft: true },
    { prerelease: true }
  ])
    expect(() => route({ ...dispatch, tag, legacy: { ...legacy, ...fields } })).toThrow()
})
