import { useRef, useState, type CSSProperties } from 'react'

const START = 5

/**
 * Dragging rows of a list into a new order: the held row follows the finger (or mouse) and the others step
 * aside; letting go reports the move. `start` goes on whatever the row is dragged by (a handle, or the row).
 */
export function useReorder(onMove: (from: number, to: number) => void, order = '') {
  const rows = useRef<(HTMLElement | null)[]>([])
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; slot: number; settle?: string } | null>(null)
  /** True for a moment after a drag, so the click that ends it doesn't also tap the row. */
  const dragged = useRef(false)

  const start = (from: number, e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const rects = rows.current.map((r) => r?.getBoundingClientRect()).filter((r): r is DOMRect => !!r)
    if (!rects[from]) return
    const slot = rects.length > 1 ? rects[1].top - rects[0].top : rects[from].height
    const y0 = e.clientY
    let moved = false, to = from
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - y0) < START) return
      moved = true
      ev.preventDefault()
      const dy = Math.min(rects[rects.length - 1].top - rects[from].top, Math.max(rects[0].top - rects[from].top, ev.clientY - y0))
      const center = rects[from].top + rects[from].height / 2 + dy
      to = rects.reduce((n, r, i) => (i !== from && (i > from ? r.top + r.height / 2 <= center : r.top + r.height / 2 < center) ? n + 1 : n), 0)
      // Past the ends it still follows, with rising resistance.
      const lo = rects[0].top - rects[from].top, hi = rects[rects.length - 1].top - rects[from].top, raw = ev.clientY - y0
      const y = raw < lo ? lo - Math.sqrt(lo - raw) * 2.5 : raw > hi ? hi + Math.sqrt(raw - hi) * 2.5 : raw
      setDrag({ from, to, dy: y, slot })
      last = { from, to, slot }
    }
    let last = { from, to, slot }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (!moved) return setDrag(null)
      dragged.current = true
      window.setTimeout(() => { dragged.current = false }, 80)
      // The row glides into its new slot first; the new order is saved once it's there, and the moment it comes
      // back every row is already where it belongs, so nothing jumps.
      const target = to === from ? 0 : rects[to].top - rects[from].top
      setDrag({ ...last, dy: target, settle: orderRef.current })
      window.setTimeout(() => {
        if (to !== from) onMove(from, to)
        window.setTimeout(() => setDrag(null), to !== from ? 600 : 0)
      }, 210)
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const orderRef = useRef(order)
  orderRef.current = order
  /** The row's place while something is being dragged. */
  const style = (i: number): CSSProperties => {
    if (!drag || (drag.settle !== undefined && drag.settle !== order)) return {}
    if (i === drag.from) return { transform: `translateY(${drag.dy}px)`, position: 'relative', zIndex: 2, transition: drag.settle !== undefined ? 'transform 0.2s cubic-bezier(0.23, 1, 0.32, 1)' : 'none' }
    const shift = drag.from < drag.to && i > drag.from && i <= drag.to ? -drag.slot : drag.from > drag.to && i >= drag.to && i < drag.from ? drag.slot : 0
    return { transform: `translateY(${shift}px)`, transition: 'transform 0.18s cubic-bezier(0.23, 1, 0.32, 1)' }
  }

  return { rows, start, style, dragging: drag && (drag.settle === undefined || drag.settle === order) ? drag.from : null, dragged }
}
