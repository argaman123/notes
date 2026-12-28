import { Extension } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { setRoom } from './room'

const TAP_SLOP = 10
const TAP_TIME = 350 // longer is a hold: iOS's own selection and magnifier
const SAFE = 0.45 // of the screen's height: above the keyboard and its bar, in any keyboard
const HOLD = 500

/**
 * iOS puts the caret at the note's end for a tap in the blank space beside a line, and scrolls the whole page
 * when the keyboard opens over a low caret. So the editor places the caret itself: a tap on the words goes
 * where it lands, and a tap beside a line goes to that visual line's edge on the tapped side (Safari's own
 * line-boundary move). Before the keyboard opens, the line is scrolled up out of its way. Taps on the words
 * while typing stay iOS's own (word snapping, the edit menu, double taps).
 */
export const TapCaret = Extension.create({
  name: 'tapCaret',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        view(view) {
          let start: { x: number; y: number; t: number } | null = null
          // While typing, iOS still moves the caret after a cancelled tap, so it's put back for a moment.
          let hold: { node: Node; offset: number; until: number } | null = null

          const onStart = (e: TouchEvent) => {
            const t = e.touches[0]
            start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, t: e.timeStamp } : null
          }
          const onEnd = (e: TouchEvent) => {
            const t = e.changedTouches[0]
            if (!start || e.touches.length || !view.editable) return
            if (e.timeStamp - start.t > TAP_TIME || Math.hypot(t.clientX - start.x, t.clientY - start.y) > TAP_SLOP) return
            const { clientX: x, clientY: y } = t
            const target = document.elementFromPoint(x, y)
            if (!target || !view.dom.contains(target) || target.closest('label, .list-handle, .fold, a')) return
            const block = blockAt(view, y)
            if (!block) return
            const line = lineAt(block, y)
            const focused = view.hasFocus()
            const onWords = line && y >= line.top && y <= line.bottom && x >= line.left && x <= line.right
            if (focused && onWords) return
            const pos = onWords ? view.posAtCoords({ left: x, top: y })?.pos : undefined
            const edge = !onWords && line ? lineEdge(block, line, x) : null
            if (onWords && pos == null) return
            e.preventDefault() // no click, and no caret from iOS
            if (!focused) revealAboveKeyboard(view, (line ?? block.getBoundingClientRect()).bottom)
            if (!focused) view.focus() // inside the tap, so the keyboard opens
            const dom = document.getSelection()
            if (edge && dom) dom.collapse(edge.node, edge.offset)
            else view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos ?? endOf(view, block))))
            hold = dom?.anchorNode ? { node: dom.anchorNode, offset: dom.anchorOffset, until: Date.now() + HOLD } : null
          }
          const onSelection = () => {
            if (!hold) return
            if (Date.now() > hold.until || !view.hasFocus()) { hold = null; return }
            const dom = document.getSelection()
            if (!dom || (dom.isCollapsed && dom.anchorNode === hold.node && dom.anchorOffset === hold.offset)) return
            dom.collapse(hold.node, hold.offset)
          }
          const release = () => { hold = null }

          document.addEventListener('selectionchange', onSelection)
          view.dom.addEventListener('touchstart', onStart, { passive: true })
          view.dom.addEventListener('touchend', onEnd, { passive: false })
          view.dom.addEventListener('beforeinput', release)
          view.dom.addEventListener('keydown', release)
          return {
            destroy: () => {
              document.removeEventListener('selectionchange', onSelection)
              view.dom.removeEventListener('touchstart', onStart)
              view.dom.removeEventListener('touchend', onEnd)
              view.dom.removeEventListener('beforeinput', release)
              view.dom.removeEventListener('keydown', release)
            },
          }
        },
      }),
    ]
  },
})

/** The paragraph or header at height y: the one it's on, or else the nearest (taps between lines or below the text). */
function blockAt(view: EditorView, y: number) {
  let best: Element | null = null
  let gap = Infinity
  for (const el of view.dom.querySelectorAll('p, h1, h2, h3')) {
    const r = el.getBoundingClientRect()
    if (!r.height) continue // folded away
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
    if (d < gap) { gap = d; best = el }
    if (!d) break
  }
  return best
}

/** The end of the block's text. */
function endOf(view: EditorView, block: Element) {
  return view.state.doc.resolve(view.posAtDOM(block, 0)).end()
}

/**
 * Scrolls the note so a line ending at `bottom` sits above where the keyboard is about to come up, so iOS has
 * nothing to reveal (it would scroll the whole page). A fixed share of the screen, since the keyboard's height
 * can't be read reliably before (or even while) it's up; measured from the line, not the caret, since at the
 * end of a right-to-left line WebKit gives the caret no box.
 */
function revealAboveKeyboard(view: EditorView, bottom: number) {
  const scroller = view.dom.closest<HTMLElement>('.note-editor')
  const safe = window.innerHeight * SAFE
  if (!scroller || bottom <= safe) return
  setRoom(scroller, 'open') // the room to scroll into, while the keyboard comes up
  scroller.scrollTop += bottom - safe
}

/** The visual line at height y (the nearest one, for a tap between lines or under them), across all its runs. */
function lineAt(block: Element, y: number) {
  const range = document.createRange()
  range.selectNodeContents(block)
  const rects = [...range.getClientRects()].filter((r) => r.width || r.height)
  if (!rects.length) return null
  const dist = (r: DOMRect) => (y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0)
  const near = rects.reduce((a, r) => (dist(r) < dist(a) ? r : a))
  const same = rects.filter((r) => r.top < near.bottom && r.bottom > near.top)
  return {
    top: Math.min(...same.map((r) => r.top)), bottom: Math.max(...same.map((r) => r.bottom)),
    left: Math.min(...same.map((r) => r.left)), right: Math.max(...same.map((r) => r.right)),
  }
}

/**
 * The caret point at the edge of a visual line on the side of x (its end, for x under the line): from the
 * line's middle, Safari's line-boundary move. The end of a wrapped line is the same place in the text as the
 * start of the next, and Safari draws it there, so that end goes just before the line's last space instead.
 */
function lineEdge(block: Element, line: { top: number; bottom: number; left: number; right: number }, x: number) {
  const mid = document.caretRangeFromPoint?.((line.left + line.right) / 2, (line.top + line.bottom) / 2)
  const sel = document.getSelection()
  if (!mid || !sel || !block.contains(mid.startContainer)) return null
  sel.collapse(mid.startContainer, mid.startOffset)
  sel.modify('move', x < line.left ? 'left' : x > line.right ? 'right' : 'forward', 'lineboundary')
  const { anchorNode: node, anchorOffset: offset } = sel
  if (!node || !block.contains(node)) return null
  const atEnd = mid.comparePoint(node, offset) > 0
  const rest = document.createRange()
  rest.setStart(node, offset)
  rest.setEnd(block, block.childNodes.length)
  if (atEnd && node.nodeType === Node.TEXT_NODE && offset > 0 && /\s/.test((node as Text).data[offset - 1]) && rest.toString()) {
    return { node, offset: offset - 1 }
  }
  return { node, offset }
}
