import { expect, test } from 'bun:test'
import { SchemaReferences } from '../src/extensions/files/schema-references.js'

test('dynamic references rebind only matching dynamic anchor fragments', () => {
  const target = { $anchor: 'fixed', $dynamicAnchor: 'slot', const: 'base' }
  const source = { $dynamicRef: '#fixed' }
  const base = {
    $id: 'https://schemas.example.test/base',
    $defs: { target, source }
  }
  const document = {
    $id: 'https://schemas.example.test/root',
    $dynamicAnchor: 'slot',
    $defs: { base }
  }
  const references = new SchemaReferences(document)
  const outerScope = references.extendScope(document, [])
  const baseScope = references.extendScope(base, outerScope)

  expect(references.resolve(source, '#fixed', baseScope)).toBe(target)
  expect(references.resolve(source, '#slot', baseScope)).toBe(document)
})
