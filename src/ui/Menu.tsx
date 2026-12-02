import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

export interface MenuItem {
  icon: IconName
  label: string
  onSelect: () => void
  danger?: boolean
}

/** A small pop-up menu under the button that opened it; closes on choice, outside click or Esc. */
export function Menu({ anchor, items, onClose, children }: { anchor: HTMLElement; items: (MenuItem | 'line')[]; onClose: () => void; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ top: 0, left: 0 })
  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect()
    const menu = ref.current!.getBoundingClientRect()
    const left = Math.max(8, Math.min(rect.right - menu.width, window.innerWidth - menu.width - 8))
    const below = rect.bottom + 6
    const top = below + menu.height > window.innerHeight - 8 ? Math.max(8, rect.top - menu.height - 6) : below
    setPlace({ top, left })
  }, [anchor])
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node) && !anchor.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    ref.current?.querySelector('button')?.focus()
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [anchor, onClose])
  return (
    <div className="menu" role="menu" ref={ref} style={place} data-no-drag>
      {children}
      {items.map((item, index) =>
        item === 'line' ? (
          <hr key={index} />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={item.danger ? 'danger' : ''}
            onClick={() => {
              onClose()
              item.onSelect()
            }}
          >
            <Icon name={item.icon} size={18} />
            {item.label}
          </button>
        ),
      )}
    </div>
  )
}
