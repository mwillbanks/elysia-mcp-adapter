import { expect, test } from 'bun:test'
import { resolve } from 'node:path'
import { verifyStaticNodeCompatibility } from '../../scripts/check-packed-consumer.js'
import { normalizePackageSource } from '../../scripts/check-packed-ui-consumer.js'

async function archive(files: Record<string, string>, node = '>=22.18') {
  return new Bun.Archive(
    {
      'package/package.json': JSON.stringify({ engines: { node } }),
      ...files
    },
    { compress: 'gzip' }
  ).bytes()
}

test('Node compatibility inspects the supplied archive instead of checkout files', async () => {
  const files = { 'package/dist/index.js': 'export const value = 1' }
  await expect(verifyStaticNodeCompatibility(await archive(files))).resolves.toBeUndefined()
  await expect(verifyStaticNodeCompatibility(await archive(files, '>=20'))).rejects.toThrow(
    'compatibility floor'
  )
  const missing = await new Bun.Archive(files, { compress: 'gzip' }).bytes()
  await expect(verifyStaticNodeCompatibility(missing)).rejects.toThrow('Missing packed manifest')
})

test('Node compatibility checks nested packed runtime files and requires runtime content', async () => {
  await expect(
    verifyStaticNodeCompatibility(
      await archive({
        'package/dist/index.js': 'export const value = 1',
        'package/dist/nested/runtime.js': 'export const file = Bun.file'
      })
    )
  ).rejects.toThrow('package/dist/nested/runtime.js')
  const missingRuntime: Record<string, string>[] = [
    {},
    { 'package/dist/index.d.ts': 'export declare const value: number' },
    { 'package/dist/index.js': '  \n' }
  ]
  for (const files of missingRuntime) {
    await expect(verifyStaticNodeCompatibility(await archive(files))).rejects.toThrow(
      'missing or empty'
    )
  }
})

test('UI archive arguments resolve against the caller and preserve published versions', () => {
  const cwd = resolve('fixtures')
  for (const source of ['./core.tgz', './ui.tgz', '../also-core.tgz']) {
    expect(normalizePackageSource(source, cwd)).toBe(resolve(cwd, source))
    expect(normalizePackageSource(resolve(cwd, source), cwd)).toBe(resolve(cwd, source))
  }
  for (const version of ['0.7.1', '0.0.0-canary-abcdef-17']) {
    expect(normalizePackageSource(version, cwd)).toBe(version)
  }
})
