import { describe, expect, it } from 'bun:test'
import type { ManifestEntity } from '../src/manifest/index.js'
import { extractList, extractRecord } from '../src/manifest/index.js'

const entity = (over: Partial<ManifestEntity> = {}): ManifestEntity =>
  ({
    key: 'users',
    title: 'Users',
    idField: 'id',
    tools: {},
    routeOps: {},
    fields: [],
    relations: [],
    views: { list: true, detail: true, create: false, update: false, delete: false },
    transports: {},
    ...over
  }) as ManifestEntity

const rows = [
  { id: '1', name: 'Ada' },
  { id: '2', name: 'Bo' }
]

describe('extractList (Review Focus #1: identical across payload shapes)', () => {
  it('(g) bare array', () => {
    expect(extractList(entity(), rows)).toEqual({ items: rows })
  })

  it('(g) {items} envelope', () => {
    expect(extractList(entity(), { items: rows })).toEqual({ items: rows })
  })

  it('(g) {<collectionKey>} envelope via entity collectionKey only', () => {
    expect(extractList(entity({ collectionKey: 'users' }), { users: rows })).toEqual({
      items: rows
    })
  })

  it('record with an array field is a bare object, not a list (single item)', () => {
    const record = { id: '1', name: 'Ada', roles: [] as string[] }
    expect(extractList(entity(), record)).toEqual({ items: [record] })
  })

  it('(g) cursor envelope passes nextCursor through opaquely', () => {
    expect(extractList(entity(), { items: rows, nextCursor: 'cur_123' })).toEqual({
      items: rows,
      nextCursor: 'cur_123'
    })
    expect(extractList(entity({ collectionKey: 'users' }), { users: rows, cursor: 42 })).toEqual({
      items: rows,
      nextCursor: 42
    })
  })

  it('page/total envelope passes page and total through', () => {
    expect(extractList(entity(), { items: rows, page: 2, total: 50 })).toEqual({
      items: rows,
      page: 2,
      total: 50
    })
  })

  it('bare object degrades to a single-item list', () => {
    expect(extractList(entity(), rows[0])).toEqual({ items: [rows[0]] })
  })

  it('non-object payloads degrade to an empty list', () => {
    expect(extractList(entity(), null)).toEqual({ items: [] })
    expect(extractList(entity(), 'nope')).toEqual({ items: [] })
  })
})

describe('extractRecord', () => {
  it('bare object passes through', () => {
    expect(extractRecord(entity(), rows[0])).toEqual(rows[0])
  })

  it('unwraps item/record envelopes and first array element', () => {
    expect(extractRecord(entity(), { item: rows[0] })).toEqual(rows[0])
    expect(extractRecord(entity(), { record: rows[0] })).toEqual(rows[0])
    expect(extractRecord(entity(), rows)).toEqual(rows[0])
  })

  it('collectionKey holding an array unwraps to its first element', () => {
    expect(extractRecord(entity({ collectionKey: 'users' }), { users: rows })).toEqual(rows[0])
  })

  it('does not unwrap a record that has its own items array', () => {
    const order = { id: '9', total: 42, items: [{ sku: 'PST-001', qty: 1 }] }
    expect(extractRecord(entity(), order)).toEqual(order)
  })

  it('still unwraps a bare items envelope', () => {
    expect(extractRecord(entity(), { items: rows, total: 2 })).toEqual(rows[0])
  })
})
