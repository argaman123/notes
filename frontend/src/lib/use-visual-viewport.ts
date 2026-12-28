import { useEffect, useState } from 'react'

export interface ViewportState {
  height: number
  offsetTop: number
  /** Height of the on-screen keyboard (0 when closed). */
  keyboard: number
  /** True while the viewport is still resizing (keyboard animating). */
  moving: boolean
}

const read = (): Omit<ViewportState, 'moving'> => {
  const vv = window.visualViewport
  const height = vv?.height ?? window.innerHeight
  const offsetTop = vv?.offsetTop ?? 0
  const keyboard = Math.max(0, Math.round(window.innerHeight - height - offsetTop))
  return { height, offsetTop, keyboard: keyboard > 80 ? keyboard : 0 }
}

/**
 * Tracks the visual viewport so the app can stay glued to the visible area above the iOS keyboard.
 * It follows iOS's own viewport movement every frame instead of scrolling it back, which is what
 * made the layout jitter.
 */
export function useVisualViewport(): ViewportState {
  const [state, setState] = useState<ViewportState>(() => ({ ...read(), moving: false }))

  useEffect(() => {
    const vv = window.visualViewport
    let settle = 0
    let frame = 0
    const onChange = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setState({ ...read(), moving: true }))
      window.clearTimeout(settle)
      settle = window.setTimeout(() => setState({ ...read(), moving: false }), 160)
    }
    vv?.addEventListener('resize', onChange)
    vv?.addEventListener('scroll', onChange)
    window.addEventListener('resize', onChange)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settle)
      vv?.removeEventListener('resize', onChange)
      vv?.removeEventListener('scroll', onChange)
      window.removeEventListener('resize', onChange)
    }
  }, [])

  return state
}
