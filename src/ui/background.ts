import type { CSSProperties } from 'react'
import { useImageUrl } from '../lib/images'
import type { Board, PatternId } from '../model/types'
import { patternLayers } from './patterns'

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
  const layers = patternLayers(pattern)
  return {
    backgroundColor: color,
    backgroundImage: [shade, ...layers.map((l) => l.image)].join(', '),
    backgroundSize: layers.length ? ['auto, auto', ...layers.map((l) => l.size)].join(', ') : undefined,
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
