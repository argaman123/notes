/**
 * iOS opens the keyboard only for a focus that happens inside a tap. Screens that mount a field after
 * the tap (a new note, a new folder's name) call this in the tap handler: a hidden input takes the
 * focus and the keyboard, and the real field takes the focus over when it mounts.
 */
let input: HTMLInputElement | null = null

export function primeKeyboard() {
  if (!input) {
    input = document.createElement('input')
    input.setAttribute('aria-hidden', 'true')
    input.tabIndex = -1
    Object.assign(input.style, { position: 'fixed', top: '-96px', left: '0', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none', fontSize: '16px' })
    document.body.appendChild(input)
  }
  input.value = ''
  input.focus({ preventScroll: true })
}

/** Whatever was typed into the hidden input before the real field took over (so no letter is lost). */
export function takePrimed() {
  const v = input?.value ?? ''
  if (input) input.value = ''
  return v
}

/** The last keyboard height the editor saw, for lifting a sheet before the keyboard reports itself. */
export const savedKeyboard = () => {
  try { return Number(localStorage.getItem('kb')) || Math.round(window.innerHeight * 0.42) } catch { return Math.round(window.innerHeight * 0.42) }
}
