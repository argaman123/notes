import type { MouseEvent, PointerEvent, TouchEvent } from 'react'

/**
 * Props for a button that must not take focus away from the editor (so the keyboard stays put).
 * On iOS, the click synthesized after a tap moves focus even when pointerdown was prevented,
 * so touch taps act on touchend and cancel that synthesized click. Mouse acts on click.
 */
export function keepFocus(action: () => void) {
  return {
    onPointerDown: (e: PointerEvent) => e.preventDefault(),
    onMouseDown: (e: MouseEvent) => e.preventDefault(),
    onTouchEnd: (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault()
      action()
    },
    onClick: action,
  }
}
