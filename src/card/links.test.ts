import { expect, test } from 'vitest'
import type { Card } from '../model/types'
import { googleCalendarUrl, icsFor, tasksAppText, tasksAppUrl } from './links'

const card: Card = { id: 'c1', boardId: 'b', listId: 'l', title: 'Trailer schneiden', createdAt: '2026-12-02T10:00:00Z', order: 1, updatedAt: '', due: '2026-12-24', time: '23:45', priority: 1, text: 'Musik, Schnitt', checklist: [{ id: 'i', text: 'Intro', done: true }] }

test('the ToDo app gets one line with date, time and priority', () => {
  expect(tasksAppText(card)).toBe('Trailer schneiden am 24.12.2026 um 23:45 p1')
  expect(tasksAppText({ ...card, due: undefined, time: undefined, priority: undefined })).toBe('Trailer schneiden')
  expect(tasksAppUrl(card)).toBe('https://minyunstories.github.io/Tasker/?text=Trailer+schneiden+am+24.12.2026+um+23%3A45+p1')
})

test('calendar: Google link and .ics, also past midnight', () => {
  const url = new URL(googleCalendarUrl(card))
  expect(url.searchParams.get('dates')).toBe('20261224T234500/20261225T001500')
  expect(url.searchParams.get('details')).toBe('Musik, Schnitt\n☑ Intro')
  const ics = icsFor({ ...card, time: undefined }, new Date('2026-12-02T10:00:00Z'))
  expect(ics).toContain('DTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261225')
  expect(ics).toContain('DESCRIPTION:Musik\\, Schnitt\\n☑ Intro')
})
