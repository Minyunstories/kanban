import { addDays } from '../lib/dates'
import type { Card } from '../model/types'

/** The ToDo app; it reads ?text= like a share from another app and understands German date words. */
export const TASKS_APP_URL = 'https://minyunstories.github.io/Tasker/'

/** Length of a timed event in the calendar. */
const EVENT_MINUTES = 30

const compactDay = (day: string) => day.replace(/-/g, '')

function compactLocal(day: string, time: string, plusMinutes = 0): string {
  const [h, m] = time.split(':').map(Number)
  const total = h * 60 + m + plusMinutes
  const d = total >= 1440 ? addDays(day, Math.floor(total / 1440)) : day
  const minutes = total % 1440
  return `${compactDay(d)}T${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}00`
}

function plainText(card: Card): string {
  return [card.text?.trim(), ...(card.checklist ?? []).map((i) => `${i.done ? '☑' : '☐'} ${i.text}`)].filter(Boolean).join('\n')
}

/** Opens Google Calendar with the card filled in, ready to save. */
export function googleCalendarUrl(card: Card): string {
  const params = new URLSearchParams({ action: 'TEMPLATE', text: card.title })
  if (card.due) {
    params.set(
      'dates',
      card.time ? `${compactLocal(card.due, card.time)}/${compactLocal(card.due, card.time, EVENT_MINUTES)}` : `${compactDay(card.due)}/${compactDay(addDays(card.due, 1))}`,
    )
    if (card.time) params.set('ctz', Intl.DateTimeFormat().resolvedOptions().timeZone)
  }
  const details = plainText(card)
  if (details) params.set('details', details)
  return `https://calendar.google.com/calendar/render?${params}`
}

function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** Long lines are folded at 75 bytes, as the format asks. */
function fold(line: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(line).length <= 75) return line
  const parts: string[] = []
  let current = ''
  for (const char of line) {
    if (encoder.encode(current + char).length > (parts.length ? 74 : 75)) {
      parts.push(current)
      current = char
    } else current += char
  }
  parts.push(current)
  return parts.join('\r\n ')
}

/** One calendar event for the deadline, with a reminder at its time (or at 9:00 on the day). */
export function icsFor(card: Card, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const due = card.due!
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Minyun//Kanban//DE', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', `UID:${card.id}@kanban`, `DTSTAMP:${stamp}`]
  if (card.time) lines.push(`DTSTART:${compactLocal(due, card.time)}`, `DTEND:${compactLocal(due, card.time, EVENT_MINUTES)}`)
  else lines.push(`DTSTART;VALUE=DATE:${compactDay(due)}`, `DTEND;VALUE=DATE:${compactDay(addDays(due, 1))}`)
  lines.push(`SUMMARY:${escapeText(card.title)}`)
  const details = plainText(card)
  if (details) lines.push(`DESCRIPTION:${escapeText(details)}`)
  lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(card.title)}`, `TRIGGER:${card.time ? '-PT0M' : 'PT9H'}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function downloadIcs(card: Card): void {
  const url = URL.createObjectURL(new Blob([icsFor(card)], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${card.title.replace(/[^\p{L}\d _-]/gu, '').trim().slice(0, 40) || 'Deadline'}.ics`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** The card as one line the ToDo app understands: „Trailer schneiden am 24.12.2026 um 18:00 p1“. */
export function tasksAppText(card: Card): string {
  const parts = [card.title.replace(/\s+/g, ' ').trim()]
  if (card.due) {
    const [y, m, d] = card.due.split('-').map(Number)
    parts.push(`am ${d}.${m}.${y}`)
    if (card.time) parts.push(`um ${card.time}`)
  }
  if (card.priority) parts.push(`p${card.priority}`)
  return parts.join(' ')
}

export function tasksAppUrl(card: Card): string {
  return `${TASKS_APP_URL}?${new URLSearchParams({ text: tasksAppText(card) })}`
}
