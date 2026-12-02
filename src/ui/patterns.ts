import { encode, PRESETS, resolve, toCss, type CssLayer, type Pattern, type Preset } from 'patterns'
import type { PatternId } from '../model/types'

const preset = (id: string) => PRESETS.find((p) => p.id === id)!.pattern

/**
 * The patterns boards had before the generator, by their stored ids. Boards keep these ids as long as
 * the pattern is left as it is, so devices with an older version still show them.
 */
export const LEGACY_PATTERNS: Record<string, Pattern> = {
  dots: preset('punkte'),
  grid: preset('raster'),
  diagonal: preset('streifen'),
  cross: { layers: [{ shape: 'grid', cell: 26, stroke: 2, opacity: 0.055 }] },
  waves: preset('wellen'),
  plus: preset('plus'),
  checks: preset('karos'),
}

const LEGACY_NAMES: Record<string, string> = {
  dots: 'Punkte',
  grid: 'Raster',
  diagonal: 'Streifen',
  cross: 'Karo',
  waves: 'Wellen',
  plus: 'Kreuze',
  checks: 'Schachbrett',
}

const same = (a: Pattern, b: Pattern) => encode(a) === encode(b)

/** The gallery in the board dialog: the familiar patterns first, then the rest of the generator's. */
export const BOARD_PRESETS: Preset[] = [
  ...Object.entries(LEGACY_PATTERNS).map(([id, pattern]) => ({ id, name: LEGACY_NAMES[id], pattern })),
  ...PRESETS.filter((p) => !Object.values(LEGACY_PATTERNS).some((legacy) => same(legacy, p.pattern))),
]

/** The pattern of a stored value: an old id or a generator code. Undefined for none or something unknown. */
export function boardPattern(value: PatternId | undefined): Pattern | undefined {
  if (!value || value === 'none') return undefined
  return resolve(value, LEGACY_PATTERNS)
}

/** What to store for a pattern: 'none', an old id when it is exactly an old pattern, else the code. */
export function patternValue(pattern: Pattern | null | undefined): PatternId {
  if (!pattern || pattern.layers.length === 0) return 'none'
  const legacy = Object.entries(LEGACY_PATTERNS).find(([, p]) => same(p, pattern))
  return legacy ? legacy[0] : encode(pattern)
}

/** CSS layers of a stored pattern, top first. */
export function patternLayers(value: PatternId | undefined): CssLayer[] {
  const pattern = boardPattern(value)
  return pattern ? toCss(pattern).layers : []
}
