import { expect, test } from 'vitest'
import { planSync, type Plan } from './plan'

const map = (entries: Record<string, string>) => new Map(Object.entries(entries))
const plan = (base: Record<string, string>, local: Record<string, string>, remote: Record<string, string>) =>
  planSync(map(base), map(local), map(remote))
const nothing: Plan = { push: [], pull: [], deleteRemote: [], deleteLocal: [], conflicts: [] }

test('unchanged files need nothing', () => {
  expect(plan({ a: '1' }, { a: '1' }, { a: '1' })).toEqual(nothing)
})

test('one-sided changes travel to the other side', () => {
  expect(plan({ a: '1' }, { a: '2' }, { a: '1' })).toEqual({ ...nothing, push: ['a'] })
  expect(plan({ a: '1' }, { a: '1' }, { a: '2' })).toEqual({ ...nothing, pull: ['a'] })
})

test('both changed: same content is fine, different content is a conflict', () => {
  expect(plan({ a: '1' }, { a: '2' }, { a: '2' })).toEqual(nothing)
  expect(plan({ a: '1' }, { a: '2' }, { a: '3' })).toEqual({ ...nothing, conflicts: ['a'] })
})

test('new files', () => {
  expect(plan({}, { a: '1' }, {})).toEqual({ ...nothing, push: ['a'] })
  expect(plan({}, {}, { a: '1' })).toEqual({ ...nothing, pull: ['a'] })
  expect(plan({}, { a: '1' }, { a: '1' })).toEqual(nothing)
  expect(plan({}, { a: '1' }, { a: '2' })).toEqual({ ...nothing, conflicts: ['a'] })
})

test('deletions', () => {
  expect(plan({ a: '1' }, {}, { a: '1' })).toEqual({ ...nothing, deleteRemote: ['a'] })
  expect(plan({ a: '1' }, { a: '1' }, {})).toEqual({ ...nothing, deleteLocal: ['a'] })
  expect(plan({ a: '1' }, {}, {})).toEqual(nothing)
})

test('a change beats a deletion', () => {
  expect(plan({ a: '1' }, { a: '2' }, {})).toEqual({ ...nothing, push: ['a'] })
  expect(plan({ a: '1' }, {}, { a: '2' })).toEqual({ ...nothing, pull: ['a'] })
})

test('results are sorted and cover every path once', () => {
  const result = plan({ a: '1', b: '1', c: '1' }, { c: '2', b: '2', d: '1' }, { a: '1', b: '1', c: '1', e: '1' })
  expect(result).toEqual({ push: ['b', 'c', 'd'], pull: ['e'], deleteRemote: ['a'], deleteLocal: [], conflicts: [] })
})
