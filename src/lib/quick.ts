import { addDays, toDay } from './dates'
import type { Priority } from '../model/types'

export interface Quick {
  title: string
  priority?: Priority
  due?: string
}

/**
 * Short hands when writing a card: „!1“ to „!3“ (or „!hoch“, „!mittel“, „!niedrig“) set the
 * priority, „bis 24.12.“, „bis morgen“ or „bis heute“ the deadline. Everything else is the title.
 */
export function parseQuick(input: string, now: string): Quick {
  let text = ` ${input.trim()} `
  const result: Quick = { title: '' }
  const prio = /\s!(1|2|3|hoch|mittel|niedrig)(?=\s)/i.exec(text)
  if (prio) {
    const word = prio[1].toLowerCase()
    result.priority = (word === 'hoch' ? 1 : word === 'mittel' ? 2 : word === 'niedrig' ? 3 : Number(word)) as Priority
    text = text.replace(prio[0], ' ')
  }
  const relative = /\sbis\s+(heute|morgen|übermorgen)(?=\s)/i.exec(text)
  const dated = /\sbis\s+(\d{1,2})\.(\d{1,2})\.(\d{2,4})?(?=\s)/i.exec(text)
  if (relative) {
    const word = relative[1].toLowerCase()
    result.due = addDays(now, word === 'heute' ? 0 : word === 'morgen' ? 1 : 2)
    text = text.replace(relative[0], ' ')
  } else if (dated) {
    const day = Number(dated[1])
    const month = Number(dated[2])
    const thisYear = Number(now.slice(0, 4))
    let year = dated[3] ? Number(dated[3].length === 2 ? `20${dated[3]}` : dated[3]) : thisYear
    const valid = (y: number) => {
      const date = new Date(y, month - 1, day, 12)
      return date.getMonth() === month - 1 && date.getDate() === day
    }
    if (month >= 1 && month <= 12 && valid(year)) {
      let due = toDay(new Date(year, month - 1, day, 12))
      // Without a year a day already past means next year's.
      if (!dated[3] && due < now) {
        year++
        if (valid(year)) due = toDay(new Date(year, month - 1, day, 12))
      }
      result.due = due
      text = text.replace(dated[0], ' ')
    }
  }
  result.title = text.replace(/\s+/g, ' ').trim() || input.trim()
  return result
}
