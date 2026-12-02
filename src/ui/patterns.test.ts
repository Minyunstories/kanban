import { describe, expect, it } from 'vitest'
import { BOARD_PRESETS, boardPattern, LEGACY_PATTERNS, patternValue } from './patterns'
import { backgroundStyle } from './background'

describe('board patterns', () => {
  it('reads old ids and generator codes', () => {
    expect(boardPattern('dots')).toBe(LEGACY_PATTERNS.dots)
    expect(boardPattern('{"layers":[{"shape":"hexgrid"}]}')?.layers[0].shape).toBe('hexgrid')
    expect(boardPattern('none')).toBeUndefined()
    expect(boardPattern('something-new')).toBeUndefined()
  })

  it('stores an unchanged old pattern by its old id, anything else as code', () => {
    expect(patternValue(LEGACY_PATTERNS.waves)).toBe('waves')
    expect(patternValue(null)).toBe('none')
    expect(patternValue({ layers: [{ shape: 'star', layout: 'scatter' }] }).startsWith('{')).toBe(true)
  })

  it('offers the old patterns first, without doubles', () => {
    expect(BOARD_PRESETS.slice(0, 7).map((p) => p.id)).toEqual(['dots', 'grid', 'diagonal', 'cross', 'waves', 'plus', 'checks'])
    expect(BOARD_PRESETS.some((p) => p.id === 'punkte')).toBe(false)
  })

  it('lays the pattern under the light and over the colour', () => {
    const style = backgroundStyle('#24324a', 'grid')
    expect(String(style.backgroundImage).split('url("data:').length).toBe(2)
    expect(style.backgroundSize).toBe('auto, auto, 32px 32px')
    expect(backgroundStyle('#24324a', 'none').backgroundSize).toBeUndefined()
  })
})
