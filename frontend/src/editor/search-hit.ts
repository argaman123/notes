import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/react'
import { ranges } from '@/lib/search'
import { revealPos } from './fold'

const key = new PluginKey<DecorationSet>('searchHit')

/** Lets a note opened from search mark where it matched, for a moment. */
export const SearchHit = Extension.create({
  name: 'searchHit',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) => tr.getMeta(key) ?? set.map(tr.mapping, tr.doc),
      },
      props: { decorations: (state) => key.getState(state) },
    })]
  },
})

/** Scrolls to the line that has the most of `q` (its longest marks), highlights it, and lets the highlight fade after a while. */
export function showHit(editor: Editor, q: string) {
  let best: { pos: number; marks: [number, number][]; size: number } | null = null
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const marks = ranges(node.textBetween(0, node.content.size, undefined, ' '), q), size = marks.reduce((n, [a, b]) => n + b - a, 0)
    if (size > (best?.size ?? 0)) best = { pos: pos + 1, marks, size }
    return false
  })
  if (!best) return
  const { pos, marks } = best as { pos: number; marks: [number, number][] }
  const from = pos + marks[0][0]
  revealPos(editor.view, from) // a match inside a folded part unfolds it
  const set = DecorationSet.create(editor.state.doc, marks.map(([a, b]) => Decoration.inline(pos + a, pos + b, { class: 'search-hit' })))
  editor.view.dispatch(editor.state.tr.setMeta(key, set).setMeta('addToHistory', false))
  const el = editor.view.domAtPos(from).node
  ;(el instanceof Element ? el : el.parentElement)?.scrollIntoView({ block: 'center' })
  window.setTimeout(() => {
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, DecorationSet.empty).setMeta('addToHistory', false))
  }, 2600)
}
