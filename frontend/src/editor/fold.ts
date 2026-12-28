import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

/** Marks a transaction that only folds or unfolds (saved and synced, but not an edit: the note keeps its place). */
export const FOLD = new PluginKey('fold')

type Range = { from: number; to: number; header: number }

/** The top-level blocks hidden by folded headers: everything under one, down to the next header of its size or bigger. */
function foldedRanges(doc: PMNode): Range[] {
  const out: Range[] = []
  let open: { level: number; pos: number } | null = null
  doc.forEach((node, offset) => {
    const isHeader = node.type.name === 'heading'
    if (open && (!isHeader || node.attrs.level > open.level)) {
      out.push({ from: offset, to: offset + node.nodeSize, header: open.pos })
      return
    }
    if (isHeader) open = node.attrs.collapsed ? { level: node.attrs.level, pos: offset } : null
  })
  return out
}

const hiddenAt = (doc: PMNode, pos: number) => foldedRanges(doc).find((r) => pos > r.from && pos < r.to)

/** Unfolds whatever hides `pos` (an outer header first, then any folded one inside it). */
function reveal(tr: Transaction, pos: number) {
  for (let r = hiddenAt(tr.doc, pos), n = 0; r && n < 6; r = hiddenAt(tr.doc, pos), n++) {
    const h = tr.doc.nodeAt(r.header)!
    tr.setNodeMarkup(r.header, undefined, { ...h.attrs, collapsed: false })
  }
  return tr
}

/** Unfolds the parts of the note that hide `pos` (search uses it to show a match). */
export function revealPos(view: EditorView, pos: number) {
  if (!hiddenAt(view.state.doc, pos)) return
  view.dispatch(reveal(view.state.tr, pos).setMeta(FOLD, true).setMeta('addToHistory', false))
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)'
const DRAWER = 'cubic-bezier(0.32, 0.72, 0, 1)'

/**
 * Runs `apply` (a fold or unfold) and animates the result: blocks that stay glide from where they were to where
 * they are now (FLIP, transform only), and blocks that come out of a fold fade and settle in, a little apart.
 */
function flip(view: EditorView, apply: () => void) {
  const kids = Array.from(view.dom.children) as HTMLElement[]
  const top = new Map(kids.map((k) => [k, k.getBoundingClientRect().top]))
  const hidden = new Set(kids.filter((k) => k.classList.contains('folded')))
  apply()
  if (reduced()) return
  let n = 0
  for (const el of Array.from(view.dom.children) as HTMLElement[]) {
    if (!top.has(el) || el.classList.contains('folded')) continue
    if (hidden.has(el)) {
      el.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }],
        { duration: 240, delay: Math.min(n++ * 30, 150), easing: EASE, fill: 'backwards' })
      continue
    }
    const dy = top.get(el)! - el.getBoundingClientRect().top
    if (Math.abs(dy) > 0.5) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 320, easing: DRAWER })
  }
}

function toggle(view: EditorView, pos: number) {
  const node = view.state.doc.nodeAt(pos)
  if (node?.type.name !== 'heading') return
  const run = () => {
    const h = view.state.doc.nodeAt(pos)
    if (h?.type.name !== 'heading') return
    const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...h.attrs, collapsed: !h.attrs.collapsed })
    // Folding away the cursor: it goes to the end of the header instead.
    if (hiddenAt(tr.doc, tr.selection.from)) tr.setSelection(TextSelection.create(tr.doc, pos + h.nodeSize - 1))
    flip(view, () => view.dispatch(tr.setMeta(FOLD, true).setMeta('addToHistory', false)))
  }
  if (node.attrs.collapsed || reduced()) return run()
  // Folding: what goes away fades and lifts out first, then the rest closes the gap.
  const draft = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, collapsed: true })
  const was = new Set(foldedRanges(view.state.doc).map((r) => r.from))
  const going = foldedRanges(draft.doc).filter((r) => !was.has(r.from)).map((r) => view.nodeDOM(r.from)).filter((d): d is HTMLElement => d instanceof HTMLElement)
  const doc = view.state.doc
  const anims = going.map((el, i) => el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-4px)' }],
    { duration: 140, delay: Math.min((going.length - 1 - i) * 12, 60), easing: EASE, fill: 'forwards' }))
  void Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(() => {
    if (view.isDestroyed) return
    if (view.state.doc === doc) run()
    anims.forEach((a) => a.cancel())
  })
}

const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'

/** The arrow at a header's start. A tap folds or unfolds it without moving the cursor or raising the keyboard. */
function arrow(view: EditorView, getPos: () => number | undefined) {
  const el = document.createElement('span')
  el.className = 'fold'
  el.contentEditable = 'false'
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', 'Fold')
  el.innerHTML = CHEVRON
  const at = () => { const p = getPos(); if (p !== undefined) toggle(view, p - 1) }
  let sx = 0, sy = 0
  el.addEventListener('mousedown', (e) => e.preventDefault())
  el.addEventListener('click', (e) => { e.preventDefault(); at() })
  el.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY }, { passive: true })
  el.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0]
    if (Math.hypot(t.clientX - sx, t.clientY - sy) > 8) return // a scroll, not a tap
    e.preventDefault() // no click after it, so no focus and no keyboard
    at()
  })
  return el
}

/**
 * Headers fold: an arrow at the start of each one hides everything under it, down to the next header of the
 * same size or bigger. The fold is kept in the note (`collapsed` on the header), so it syncs.
 */
export const Fold = Extension.create({
  name: 'fold',

  addGlobalAttributes() {
    return [{
      types: ['heading'],
      attributes: {
        collapsed: {
          default: false,
          parseHTML: (el) => el.hasAttribute('data-collapsed'),
          renderHTML: (attrs) => (attrs.collapsed ? { 'data-collapsed': '' } : {}),
        },
      },
    }]
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      key: FOLD,
      // The cursor never sits in a hidden part: getting there (Return after a folded header, arrow keys) unfolds it.
      appendTransaction(trs, _old, state) {
        if (trs.some((t) => t.getMeta(FOLD)) || !trs.some((t) => t.selectionSet || t.docChanged)) return null
        if (!hiddenAt(state.doc, state.selection.from)) return null
        return reveal(state.tr, state.selection.from).setMeta(FOLD, true).setMeta('addToHistory', false)
      },
      props: {
        decorations(state) {
          const decos: Decoration[] = []
          state.doc.forEach((node, offset) => {
            if (node.type.name === 'heading' && node.content.size > 0)
              decos.push(Decoration.widget(offset + 1, arrow, { side: -1, key: 'fold', ignoreSelection: true }))
          })
          for (const r of foldedRanges(state.doc)) decos.push(Decoration.node(r.from, r.to, { class: 'folded' }))
          return DecorationSet.create(state.doc, decos)
        },
      },
    })]
  },
})
