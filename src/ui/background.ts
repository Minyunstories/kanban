import type { CSSProperties } from 'react'
import { useImageUrl } from '../lib/images'
import type { Board, PatternId } from '../model/types'

const svg = (body: string, size: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 ${size} ${size}'>${body}</svg>`)}")`

/** Subtle light patterns laid over the board colour. */
const PATTERN_IMAGE: Record<Exclude<PatternId, 'none'>, { image: string; size: string }> = {
  dots: { image: svg(`<circle cx='2' cy='2' r='1.6' fill='white' fill-opacity='.14'/>`, 18), size: '18px 18px' },
  grid: { image: svg(`<path d='M32 0H0V32' fill='none' stroke='white' stroke-opacity='.08' stroke-width='1.2'/>`, 32), size: '32px 32px' },
  diagonal: { image: 'repeating-linear-gradient(135deg, rgba(255,255,255,.065) 0 10px, transparent 10px 22px)', size: 'auto' },
  cross: {
    image:
      'repeating-linear-gradient(0deg, rgba(255,255,255,.055) 0 2px, transparent 2px 26px), repeating-linear-gradient(90deg, rgba(255,255,255,.055) 0 2px, transparent 2px 26px)',
    size: 'auto',
  },
  waves: {
    image: svg(`<path d='M0 12 Q12 2 24 12 T48 12' fill='none' stroke='white' stroke-opacity='.1' stroke-width='1.6'/>`, 48),
    size: '48px 24px',
  },
  plus: {
    image: svg(`<path d='M14 9v10M9 14h10' stroke='white' stroke-opacity='.13' stroke-width='1.6' stroke-linecap='round'/>`, 28),
    size: '28px 28px',
  },
  checks: { image: 'conic-gradient(rgba(255,255,255,.05) 25%, transparent 0 50%, rgba(255,255,255,.05) 0 75%, transparent 0)', size: '36px 36px' },
}

/** Colour, a soft light from the top and the pattern, as one background. A picture replaces light and pattern. */
export function backgroundStyle(color: string, pattern?: PatternId, imageUrl?: string | null): CSSProperties {
  if (imageUrl) {
    return {
      backgroundColor: color,
      backgroundImage: `linear-gradient(180deg, rgba(8, 12, 18, 0.18), rgba(8, 12, 18, 0.42)), url("${imageUrl}")`,
      backgroundSize: 'cover, cover',
      backgroundPosition: 'center, center',
    }
  }
  const shade = 'radial-gradient(120% 80% at 20% 0%, rgba(255,255,255,.12), transparent 60%), linear-gradient(180deg, transparent 40%, rgba(0,0,0,.28))'
  const layer = pattern && pattern !== 'none' ? PATTERN_IMAGE[pattern] : null
  return {
    backgroundColor: color,
    backgroundImage: layer ? `${shade}, ${layer.image}` : shade,
    backgroundSize: layer ? `auto, auto, ${layer.size}` : undefined,
  }
}

export function boardStyle(board: Pick<Board, 'color' | 'pattern'>, imageUrl?: string | null): CSSProperties {
  return backgroundStyle(board.color, board.pattern, imageUrl)
}

/** The board's look, with its picture once it is on this device. */
export function useBoardStyle(board: Pick<Board, 'color' | 'pattern' | 'image'> | undefined): CSSProperties {
  const url = useImageUrl(board?.image?.id)
  return board ? boardStyle(board, url) : {}
}
