import type { Editor, JSONContent } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Note } from '@/lib/db'
import { withTitle } from '@/lib/note-text'

/**
 * Keeps an open note and its stored copy in step when another device changes it. `rev` (and `base`) is the server version
 * the text in the editor comes from: while nothing here is unsaved, a newer version simply replaces the text (only the
 * part that differs, so the cursor stays put). If both sides changed, the save goes out based on the older version,
 * and the server keeps both.
 */
export function openNote(note: Note) {
  let { rev, base } = note
  const basedOn = (row: Note) => { rev = row.rev; base = row.base }
  let stored: PMNode | null = null // the text as last loaded or saved here

  const parse = (editor: Editor, doc: JSONContent) => editor.schema.nodeFromJSON(withTitle(doc))

  /** Looks at the stored copy. Returns text from elsewhere to show, or null. */
  const look = (editor: Editor, row: Note): PMNode | null => {
    stored ??= parse(editor, note.doc)
    if (row.dirty) { basedOn(row); return null } // written here
    const doc = parse(editor, row.doc)
    if (doc.eq(stored)) { basedOn(row); return null } // the version saved here, now on the server
    return doc
  }

  return {
    /** The stored copy changed. `unsaved`: there's typing not saved yet. */
    changed(editor: Editor, row: Note, unsaved: boolean) {
      const doc = look(editor, row)
      if (!doc || unsaved) return
      basedOn(row)
      stored = doc
      show(editor, doc)
    },
    /** Called on the stored copy just before `doc` is written over it: what it's based on. */
    saving(editor: Editor, row: Note, doc: JSONContent) {
      look(editor, row)
      stored = parse(editor, doc)
      row.rev = rev
      row.base = base
      if (row.deleted) row.deleted = false // deleted elsewhere while being written in: the writing wins
    },
  }
}

function show(editor: Editor, doc: PMNode) {
  const { state, view } = editor, now = state.doc
  const start = now.content.findDiffStart(doc.content)
  if (start === null) return
  let { a, b } = now.content.findDiffEnd(doc.content)!
  const overlap = start - Math.min(a, b)
  if (overlap > 0) { a += overlap; b += overlap }
  let tr = state.tr
  try { tr.replace(start, a, doc.slice(start, b)) } catch { tr = state.tr }
  if (!tr.doc.eq(doc)) tr = state.tr.replaceWith(0, now.content.size, doc.content)
  view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
}
