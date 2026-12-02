/** Days are YYYY-MM-DD in local time, without a time zone. */
const pad = (n: number) => String(n).padStart(2, '0')

export function toDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function fromDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function today(): string {
  return toDay(new Date())
}

export function addDays(day: string, days: number): string {
  const date = fromDay(day)
  date.setDate(date.getDate() + days)
  return toDay(date)
}

/** Keeps the day of the month where it can; the 31st becomes the last day of a shorter month. */
export function addMonths(day: string, months: number, wantedDay?: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const index = y * 12 + (m - 1) + months
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const last = new Date(year, month, 0).getDate()
  return `${year}-${pad(month)}-${pad(Math.min(wantedDay ?? d, last))}`
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOf(day: string): number {
  return fromDay(day).getDay()
}

/** Monday of the week the day is in. */
export function startOfWeek(day: string): string {
  return addDays(day, -((weekdayOf(day) + 6) % 7))
}

export function endOfWeek(day: string): string {
  return addDays(startOfWeek(day), 6)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((fromDay(to).getTime() - fromDay(from).getTime()) / 86_400_000)
}

const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export const WEEKDAY_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
const MONTH_SHORT = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.']

/** „Heute“, „Morgen“, „Gestern“, „Freitag“ (within the next week) or „Mo, 7. Dez.“. */
export function formatDay(day: string, now = today()): string {
  const diff = daysBetween(now, day)
  if (diff === 0) return 'Heute'
  if (diff === 1) return 'Morgen'
  if (diff === -1) return 'Gestern'
  if (diff > 1 && diff < 7) return WEEKDAY_LONG[weekdayOf(day)]
  const [y, m, d] = day.split('-').map(Number)
  const year = y !== Number(now.slice(0, 4)) ? ` ${y}` : ''
  return `${WEEKDAY_SHORT[weekdayOf(day)]}, ${d}. ${MONTH_SHORT[m - 1]}${year}`
}

/** A heading for a day in a list: „Mittwoch, 2. Dezember“. */
export function formatDayLong(day: string): string {
  return fromDay(day).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
}

export type DueState = 'done' | 'late' | 'today' | 'soon' | 'later'

/** How urgent a deadline is: done, past, today, within two days, later. */
export function dueState(due: string, done: boolean | undefined, now = today()): DueState {
  if (done) return 'done'
  const diff = daysBetween(now, due)
  if (diff < 0) return 'late'
  if (diff === 0) return 'today'
  if (diff <= 2) return 'soon'
  return 'later'
}
