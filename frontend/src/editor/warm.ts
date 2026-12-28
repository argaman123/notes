import { Editor } from '@tiptap/core'
import { extensions } from './NoteEditor'

/**
 * Builds and drops one throwaway editor a moment after the app has started, off screen. The first note the
 * editor ever opens otherwise pays for all of TipTap's first-run work (about 150ms on an iPhone) right in the middle
 * of the open animation, which made creating the first note jump.
 */
export function warmEditor() {
  window.setTimeout(() => {
    try {
      const el = document.createElement('div')
      const ed = new Editor({ element: el, extensions, content: { type: 'doc', content: [
        { type: 'title', content: [{ type: 'text', text: 'Warm' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Up' }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] },
      ] } })
      ed.commands.setContent(ed.getJSON())
      ed.destroy()
    } catch { /* only a warm-up */ }
  }, 1500)
}
