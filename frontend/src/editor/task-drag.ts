import { Extension } from '@tiptap/core'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

// A checkbox, or the bullet / number (a real element, drawn by the handles below, so it can be held and dragged).
const HANDLE = 'ul[data-type="taskList"] > li > label, :is(ul, ol) > li > .list-handle'
const CHECKBOX = 'ul[data-type="taskList"] > li > label input[type="checkbox"]'
const LISTS = new Set(['taskList', 'bulletList', 'orderedList'])
const START_DISTANCE = 6

interface Drag { listPos: number; from: number; to: number; y: number; slot: number; settle?: boolean }

const key = new PluginKey<Drag | null>('taskDrag')

/** Visuals go through decorations: ProseMirror would undo direct DOM style changes. */
function decorations(state: EditorState, d: Drag): DecorationSet {
  const list = state.doc.nodeAt(d.listPos)
  if (!list) return DecorationSet.empty
  const decos = [Decoration.node(d.listPos, d.listPos + list.nodeSize, { class: 'is-sorting' })]
  list.forEach((child, offset, i) => {
    const pos = d.listPos + 1 + offset
    if (i === d.from) {
      decos.push(Decoration.node(pos, pos + child.nodeSize, { class: d.settle ? 'is-dragging is-settling' : 'is-dragging', style: `transform: translateY(${d.y}px)` }))
      return
    }
    const shift = d.from < d.to && i > d.from && i <= d.to ? -d.slot : d.from > d.to && i >= d.to && i < d.from ? d.slot : 0
    if (shift) decos.push(Decoration.node(pos, pos + child.nodeSize, { style: `transform: translateY(${shift}px)` }))
  })
  return DecorationSet.create(state.doc, decos)
}

function startDrag(view: EditorView, label: HTMLElement, down: PointerEvent) {
  const li = label.parentElement as HTMLElement
  const ul = li.parentElement as HTMLElement
  const listPos = view.posAtDOM(ul, 0) - 1
  const list = view.state.doc.nodeAt(listPos)
  if (!list || !LISTS.has(list.type.name)) return
  const items = Array.from(ul.children) as HTMLElement[]
  const from = items.indexOf(li)
  const rects = items.map((el) => el.getBoundingClientRect())
  const slot = rects[from].height
  const startY = down.clientY
  let dragging = false
  let to = from

  const set = (drag: Drag | null) => view.dispatch(view.state.tr.setMeta(key, drag).setMeta('addToHistory', false))

  const onMove = (e: PointerEvent) => {
    const dy = e.clientY - startY
    if (!dragging) {
      if (Math.abs(dy) < START_DISTANCE) return
      dragging = true
    }
    e.preventDefault()
    // Keep the item inside its own list.
    // Past the ends it still follows, with rising resistance, and settles back on release.
    const lo = rects[0].top - rects[from].top, hi = rects[rects.length - 1].bottom - rects[from].bottom
    const y = dy < lo ? lo - Math.sqrt(lo - dy) * 2.5 : dy > hi ? hi + Math.sqrt(dy - hi) * 2.5 : dy
    const center = rects[from].top + slot / 2 + y
    // Past an item's middle (reaching it counts at the ends, where the drag stops exactly on the middle).
    to = rects.reduce((n, r, i) => (i !== from && (i > from ? r.top + r.height / 2 <= center : r.top + r.height / 2 < center) ? n + 1 : n), 0)
    set({ listPos, from, to, y, slot })
  }

  const finish = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', finish)
    if (!dragging) return
    // The checkbox must not toggle at the end of a drag.
    const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation() }
    view.dom.addEventListener('click', swallow, { capture: true, once: true })
    window.setTimeout(() => view.dom.removeEventListener('click', swallow, { capture: true }), 60)

    // The item glides into its new slot and sets down there (its lift fades), and only then does the list
    // really reorder, so nothing jumps.
    const target = to > from ? rects[to].bottom - rects[from].bottom : to < from ? rects[to].top - rects[from].top : 0
    const doc = view.state.doc
    set({ listPos, from, to, y: target, slot, settle: true })
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.setTimeout(() => {
      if (view.isDestroyed) return
      const tr = view.state.tr.setMeta(key, null)
      const current = tr.doc.nodeAt(listPos)
      if (current && from !== to && view.state.doc === doc) {
        const kids: PMNode[] = []
        current.forEach((c) => kids.push(c))
        const [moved] = kids.splice(from, 1)
        kids.splice(to, 0, moved)
        tr.replaceWith(listPos + 1, listPos + 1 + current.content.size, Fragment.fromArray(kids))
      }
      view.dispatch(tr)
    }, reduce ? 0 : 230)
  }

  window.addEventListener('pointermove', onMove, { passive: false })
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', finish)
}

/** Each bullet / numbered item's marker as an element of its own, the handle to drag it by. */
function handles(doc: PMNode): DecorationSet {
  const decos: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'listItem') decos.push(Decoration.widget(pos + 1, markerEl, { side: -1, key: 'list-handle', ignoreSelection: true }))
  })
  return DecorationSet.create(doc, decos)
}
function markerEl() {
  const el = document.createElement('span')
  el.className = 'list-handle'
  el.contentEditable = 'false'
  return el
}

/** Drag a list item by its checkbox, bullet or number to reorder it. A plain tap still toggles a checkbox. */
export const TaskDrag = Extension.create({
  name: 'taskDrag',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        state: { init: (_, state) => handles(state.doc), apply: (tr, prev) => (tr.docChanged ? handles(tr.doc) : prev) },
        props: { decorations(state) { return this.getState(state) } },
      }),
      new Plugin<Drag | null>({
        key,
        state: {
          init: () => null,
          apply: (tr, prev) => {
            const meta = tr.getMeta(key)
            return meta === undefined ? prev : (meta as Drag | null)
          },
        },
        props: {
          decorations: (state) => {
            const d = key.getState(state)
            return d ? decorations(state, d) : null
          },
        },
        // A native listener: the checkbox sits in a node view, outside ProseMirror's own event handling.
        view(view) {
          const onDown = (event: PointerEvent) => {
            const label = (event.target as HTMLElement).closest(HANDLE) as HTMLElement | null
            // The space around a checkbox ticks it but doesn't drag: a finger there may be starting a scroll.
            if (label?.tagName === 'LABEL' && event.target === label) return
            if (label && view.dom.contains(label) && event.button === 0) startDrag(view, label, event)
          }
          // Ticking a checkbox doesn't focus the editor (TipTap's own handler does, which opens the keyboard):
          // catch the change on its way down and set the item's `checked` here instead.
          const onChange = (event: Event) => {
            const box = event.target as HTMLInputElement
            const content = box.closest('li')?.querySelector(':scope > div')
            if (!box.matches(CHECKBOX) || !content || !view.editable) return
            event.stopPropagation()
            const $pos = view.state.doc.resolve(view.posAtDOM(content, 0))
            for (let d = $pos.depth; d > 0; d--) {
              const node = $pos.node(d)
              if (node.type.name !== 'taskItem') continue
              view.dispatch(view.state.tr.setNodeMarkup($pos.before(d), undefined, { ...node.attrs, checked: box.checked }))
              return
            }
          }
          // Pressing beside the box mustn't take the focus from the text (the keyboard would close).
          const onMouseDown = (event: MouseEvent) => { if ((event.target as HTMLElement).matches('ul[data-type="taskList"] > li > label')) event.preventDefault() }
          view.dom.addEventListener('mousedown', onMouseDown, true)
          view.dom.addEventListener('pointerdown', onDown, true)
          view.dom.addEventListener('change', onChange, true)
          return {
            destroy: () => {
              view.dom.removeEventListener('mousedown', onMouseDown, true)
              view.dom.removeEventListener('pointerdown', onDown, true)
              view.dom.removeEventListener('change', onChange, true)
            },
          }
        },
      }),
    ]
  },
})
