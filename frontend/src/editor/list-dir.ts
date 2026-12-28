import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { firstStrongDir, lastLineDir, type Dir } from '@/lib/bidi'

export const LIST_TYPES = ['bulletList', 'orderedList', 'taskList']

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    listDir: {
      /** Pin the nearest list around the selection to one side. */
      setListDir: (dir: Dir) => ReturnType
    }
  }
}

/** Find the innermost list containing the selection. */
export function findListAt(doc: PMNode, pos: number): { node: PMNode; pos: number } | null {
  const $pos = doc.resolve(pos)
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d)
    if (LIST_TYPES.includes(node.type.name)) return { node, pos: $pos.before(d) }
  }
  return null
}

function autoDir(doc: PMNode, node: PMNode, pos: number): Dir {
  const own = firstStrongDir(node.firstChild?.textContent ?? '')
  if (own) return own
  if (node.attrs.dir) return node.attrs.dir
  return lastLineDir(doc.textBetween(0, pos, '\n')) ?? 'ltr'
}

/**
 * Lists carry their own side (`dir`). Until the user flips a list (which pins it),
 * the side follows the language of the list's first item.
 * Paragraphs and headings always render dir="auto" so each line reads in its own direction.
 */
export const ListDir = Extension.create({
  name: 'listDir',

  addGlobalAttributes() {
    return [
      {
        types: LIST_TYPES,
        attributes: {
          dir: {
            default: null,
            parseHTML: (el) => el.getAttribute('dir'),
            renderHTML: (attrs) => (attrs.dir ? { dir: attrs.dir } : {}),
          },
          dirPinned: {
            default: false,
            parseHTML: (el) => el.getAttribute('data-dir-pinned') === 'true',
            renderHTML: (attrs) => (attrs.dirPinned ? { 'data-dir-pinned': 'true' } : {}),
          },
        },
      },
      {
        types: ['paragraph', 'heading'],
        attributes: {
          dir: { default: 'auto', parseHTML: () => 'auto', renderHTML: () => ({ dir: 'auto' }) },
        },
      },
    ]
  },

  addCommands() {
    return {
      setListDir:
        (dir) =>
        ({ state, tr, dispatch }) => {
          const list = findListAt(state.doc, state.selection.from)
          if (!list) return false
          if (dispatch) tr.setNodeMarkup(list.pos, undefined, { ...list.node.attrs, dir, dirPinned: true })
          return true
        },
    }
  },

  onCreate() {
    // Setting the sides of a note's lists as it opens isn't an edit: no save, so the note doesn't move up.
    const tr = syncListDirs(this.editor.state)
    if (tr) this.editor.view.dispatch(tr.setMeta('preventUpdate', true))
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('listDir'),
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged)) return null
          return syncListDirs(state)
        },
      }),
    ]
  },
})

/** Two lists of the same kind and side right next to each other become one, so no gap is left that can't be deleted. */
function joinAdjacentLists(tr: Transaction) {
  const joins: number[] = []
  const scan = (parent: PMNode, start: number) =>
    parent.forEach((child, offset, i) => {
      const prev = i > 0 ? parent.child(i - 1) : null
      if (prev && LIST_TYPES.includes(child.type.name) && prev.type === child.type && prev.attrs.dir === child.attrs.dir)
        joins.push(start + offset)
    })
  scan(tr.doc, 0)
  tr.doc.descendants((node, pos) => {
    if (node.isTextblock) return false
    scan(node, pos + 1)
  })
  for (const at of joins.reverse()) tr.join(at)
}

/** A transaction that joins neighbouring lists and brings every unpinned list's side in line with its content, or null. */
export function syncListDirs(state: EditorState): Transaction | null {
  const tr = state.tr
  joinAdjacentLists(tr)
  const doc = tr.doc
  doc.descendants((node, pos) => {
    if (!LIST_TYPES.includes(node.type.name) || node.attrs.dirPinned) return
    const dir = autoDir(doc, node, pos)
    if (dir !== node.attrs.dir) tr.setNodeMarkup(pos, undefined, { ...node.attrs, dir })
  })
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null
}
