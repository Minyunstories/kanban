import { expect, test } from 'vitest'
import { parseQuick } from './quick'

const now = '2026-12-02'

test('plain titles stay as they are', () => {
  expect(parseQuick('  Trailer schneiden ', now)).toEqual({ title: 'Trailer schneiden' })
})

test('priority and deadline', () => {
  expect(parseQuick('Trailer schneiden !1 bis 24.12.', now)).toEqual({ title: 'Trailer schneiden', priority: 1, due: '2026-12-24' })
  expect(parseQuick('Steuer !hoch bis 31.1.', now)).toEqual({ title: 'Steuer', priority: 1, due: '2027-01-31' })
  expect(parseQuick('Bug bis morgen !3', now)).toEqual({ title: 'Bug', priority: 3, due: '2026-12-03' })
  expect(parseQuick('Bug bis 5.3.27', now)).toEqual({ title: 'Bug', due: '2027-03-05' })
})

test('things that only look like it stay in the title', () => {
  expect(parseQuick('Version 1.2.3 bauen', now).title).toBe('Version 1.2.3 bauen')
  expect(parseQuick('bis 31.2. fertig', now)).toEqual({ title: 'bis 31.2. fertig' })
  expect(parseQuick('!1', now)).toEqual({ title: '!1', priority: 1 })
})
