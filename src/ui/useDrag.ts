import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

export interface DragState<T> {
  id: string
  pointerId: number
  x: number
  y: number
  /** Where the pointer grabbed the item, from its top left corner. */
  dx: number
  dy: number
  width: number
  height: number
  target: T | null
}

interface Options<T> {
  /** Where the item would land with the pointer here; null: nowhere. */
  findTarget: (x: number, y: number, id: string) => T | null
  onDrop: (id: string, target: T) => void
  /** Scrolled sideways when the pointer nears the left or right edge. */
  scroller?: RefObject<HTMLElement | null>
}

/** Touch: hold this long before an item lifts; moving earlier scrolls instead. */
const HOLD_MS = 230
const MOVE_TOLERANCE = 8
const EDGE = 56

/**
 * Pointer dragging that works with mouse and touch alike. A mouse lifts the item after a small
 * move (so a click still opens it); a finger has to hold briefly first, so swiping still scrolls.
 */
export function useDrag<T>({ findTarget, onDrop, scroller }: Options<T>) {
  const [drag, setDrag] = useState<DragState<T> | null>(null)
  const dragRef = useRef<DragState<T> | null>(null)
  dragRef.current = drag
  const justDragged = useRef(false)
  const findRef = useRef(findTarget)
  findRef.current = findTarget
  const dropRef = useRef(onDrop)
  dropRef.current = onDrop

  const begin = useCallback((id: string, element: HTMLElement, pointerId: number, x: number, y: number) => {
    const rect = element.getBoundingClientRect()
    setDrag({ id, pointerId, x, y, dx: x - rect.left, dy: y - rect.top, width: rect.width, height: rect.height, target: findRef.current(x, y, id) })
    navigator.vibrate?.(12)
  }, [])

  const start = useCallback(
    (id: string) => (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      if ((event.target as HTMLElement).closest('[data-no-drag], input, textarea')) return
      const element = event.currentTarget
      const { pointerId, clientX, clientY, pointerType } = event
      let pending = true
      let timer: ReturnType<typeof setTimeout> | undefined
      const cleanup = () => {
        pending = false
        clearTimeout(timer)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', cleanup)
        window.removeEventListener('pointercancel', cleanup)
      }
      const onMove = (move: PointerEvent) => {
        if (!pending || move.pointerId !== pointerId) return
        const far = Math.hypot(move.clientX - clientX, move.clientY - clientY) > MOVE_TOLERANCE
        if (!far) return
        cleanup()
        if (pointerType === 'mouse') begin(id, element, pointerId, move.clientX, move.clientY)
      }
      if (pointerType !== 'mouse') {
        timer = setTimeout(() => {
          if (!pending) return
          cleanup()
          begin(id, element, pointerId, clientX, clientY)
        }, HOLD_MS)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', cleanup)
      window.addEventListener('pointercancel', cleanup)
    },
    [begin],
  )

  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    let frame = 0
    const onMove = (event: PointerEvent) => {
      const current = dragRef.current
      if (!current || event.pointerId !== current.pointerId) return
      setDrag({ ...current, x: event.clientX, y: event.clientY, target: findRef.current(event.clientX, event.clientY, current.id) })
    }
    const finish = (event: PointerEvent) => {
      const current = dragRef.current
      if (!current || event.pointerId !== current.pointerId) return
      setDrag(null)
      justDragged.current = true
      setTimeout(() => (justDragged.current = false), 60)
      if (event.type === 'pointercancel' || !current.target) return
      dropRef.current(current.id, current.target)
    }
    const stopScroll = (event: TouchEvent) => event.preventDefault()
    const edgeScroll = () => {
      const current = dragRef.current
      if (current) {
        const box = scroller?.current
        if (box) {
          const rect = box.getBoundingClientRect()
          // Faster the closer to the edge, so a list at a time stays easy on the phone.
          const left = rect.left + EDGE - current.x
          const right = current.x - (rect.right - EDGE)
          if (left > 0) box.scrollLeft -= Math.ceil((left / EDGE) * 11)
          else if (right > 0) box.scrollLeft += Math.ceil((right / EDGE) * 11)
        }
        // The list under the pointer scrolls when the pointer nears its top or bottom.
        const under = document.elementsFromPoint(current.x, current.y).find((el) => el instanceof HTMLElement && el.dataset.scrollY !== undefined) as HTMLElement | undefined
        if (under) {
          const rect = under.getBoundingClientRect()
          if (current.y < rect.top + EDGE * 0.8) under.scrollTop -= 10
          else if (current.y > rect.bottom - EDGE * 0.8) under.scrollTop += 10
        } else if (current.y < EDGE) window.scrollBy(0, -10)
        else if (current.y > window.innerHeight - EDGE) window.scrollBy(0, 10)
      }
      frame = requestAnimationFrame(edgeScroll)
    }
    frame = requestAnimationFrame(edgeScroll)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    document.addEventListener('touchmove', stopScroll, { passive: false })
    document.body.classList.add('dragging')
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      document.removeEventListener('touchmove', stopScroll)
      document.body.classList.remove('dragging')
    }
  }, [dragging, scroller])

  return { drag, start, justDragged }
}

/** The element among `items` that the pointer is before, on the given axis. */
export function beforeIdAt(items: HTMLElement[], at: number, axis: 'x' | 'y', key: string): string | null {
  const found = items.find((el) => {
    const rect = el.getBoundingClientRect()
    return axis === 'y' ? at < rect.top + rect.height / 2 : at < rect.left + rect.width / 2
  })
  return found?.dataset[key] ?? null
}
