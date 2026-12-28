/**
 * The room under a note's text on the phone. A note that's only being read ends where its text ends. Before the
 * keyboard comes up a low line has to be scrolled above it (or iOS scrolls the whole page), so there's a lot of room
 * for that moment ("open"), little while typing (the note is only as tall as what the keyboard leaves), and a lot
 * again while the keyboard goes, so nothing jumps; then the note glides back to its end and the room goes.
 * Written straight to the element: it has to be there inside the tap itself.
 */
export type Room = 'open' | 'typing' | null

export function setRoom(scroller: HTMLElement, room: Room) {
  if (room) scroller.dataset.room = room
  else delete scroller.dataset.room
}

/** Takes the room away once the keyboard has gone, first gliding back if the note is scrolled into it. Returns a cancel. */
export function closeRoom(scroller: HTMLElement) {
  if (!scroller.dataset.room) return () => {}
  const now = scroller.dataset.room as Room, at = scroller.scrollTop
  setRoom(scroller, null)
  const end = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  if (at <= end + 1) return () => {}
  setRoom(scroller, now)
  scroller.scrollTop = at
  scroller.scrollTo({ top: end, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  // Until it's there. A finger or a new tap takes over: the room then stays until the next time.
  let frame = 0, tries = 0
  const stop = () => { cancelAnimationFrame(frame); scroller.removeEventListener('touchstart', stop) }
  const check = () => {
    if (scroller.scrollTop <= end + 1 || ++tries > 90) { stop(); setRoom(scroller, null) }
    else frame = requestAnimationFrame(check)
  }
  scroller.addEventListener('touchstart', stop, { passive: true, once: true })
  frame = requestAnimationFrame(check)
  return stop
}
