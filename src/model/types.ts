/** Every stored record. Deleting keeps a tombstone (deleted: true) so other devices learn of it. */
export interface Base {
  id: string
  /** ISO time of the last change; the newer one wins when two devices disagree. */
  updatedAt: string
  deleted?: true
}

/** A heading on the dashboard that holds boards, e.g. „Gamedev“. */
export interface Group extends Base {
  name: string
  order: number
}

export type PatternId = 'none' | 'dots' | 'grid' | 'diagonal' | 'cross' | 'waves' | 'plus' | 'checks'

export interface Board extends Base {
  /** ISO time it was made; never changes. */
  createdAt: string
  name: string
  /** Absent: „Ohne Gruppe“. */
  groupId?: string
  order: number
  /** A colour from BOARD_COLORS (or any #rrggbb). */
  color: string
  pattern?: PatternId
  starred?: true
}

export interface List extends Base {
  boardId: string
  name: string
  order: number
}

/** 1 is the most urgent. No priority: undefined. */
export type Priority = 1 | 2 | 3

export interface Attachment {
  /** Also the file name in the repository: kanban/bilder/<id>.<ext> */
  id: string
  name: string
  type: string
  width: number
  height: number
}

export interface Card extends Base {
  /** ISO time it was made; never changes, decides the file it is stored in. */
  createdAt: string
  boardId: string
  listId: string
  title: string
  text?: string
  /** YYYY-MM-DD */
  due?: string
  /** HH:MM, only with a date. */
  time?: string
  /** The deadline is met. */
  done?: true
  priority?: Priority
  order: number
  images?: Attachment[]
  /** The image shown on the card front. Absent: the first image. 'none': no cover. */
  cover?: string
  /** Taken off the board, kept in the board's archive. */
  archived?: true
}

export function live<T extends Base>(records: T[]): T[] {
  return records.filter((record) => !record.deleted)
}

/** Board colours: deep, calm tones that white text sits well on. */
export const BOARD_COLORS = [
  '#2f6fb3',
  '#1f8a70',
  '#7a4fc9',
  '#c0507a',
  '#d07a2d',
  '#3c8f9e',
  '#5f6b7a',
  '#b0453f',
  '#4c7a3a',
  '#24324a',
  '#8a5a3c',
  '#3a3f8f',
] as const

export const PATTERNS: { id: PatternId; name: string }[] = [
  { id: 'none', name: 'Ohne' },
  { id: 'dots', name: 'Punkte' },
  { id: 'grid', name: 'Raster' },
  { id: 'diagonal', name: 'Streifen' },
  { id: 'cross', name: 'Karo' },
  { id: 'waves', name: 'Wellen' },
  { id: 'plus', name: 'Kreuze' },
  { id: 'checks', name: 'Schachbrett' },
]

export const PRIORITY_LABEL: Record<Priority, string> = { 1: 'Hoch', 2: 'Mittel', 3: 'Niedrig' }
