import { generateHTML, type JSONContent } from '@tiptap/react'
import type { Extensions } from '@tiptap/react'
import { firstStrongDir } from './bidi'
import type { Note } from './db'
import { blockLines, withTitle } from './note-text'

/** The note as plain text: checklists as ☐ / ☑, bullets as •, numbered lists numbered. */
export function noteText(doc: JSONContent): string {
  const out: string[] = []
  for (const n of doc.content ?? []) {
    if (n.type === 'taskList' || n.type === 'bulletList' || n.type === 'orderedList') {
      ;(n.content ?? []).forEach((li, i) => {
        const t = blockLines(li).join(' ')
        out.push(n.type === 'taskList' ? `${li.attrs?.checked ? '☑' : '☐'} ${t}` : n.type === 'bulletList' ? `• ${t}` : `${i + 1}. ${t}`)
      })
    } else {
      out.push(blockLines(n).join(' '))
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export const canShare = () => typeof navigator.share === 'function'

/** The system share sheet with the note's text. */
export async function shareNote(note: Note) {
  try {
    await navigator.share({ title: note.title || 'Note', text: noteText(note.doc) })
  } catch { /* cancelled */ }
}

/** Prints the note on a clean white page, so "Save as PDF" in the print dialog makes a PDF of it. */
export function printNote(note: Note, extensions: Extensions) {
  const body = generateHTML(withTitle(note.doc), extensions)
  const dir = firstStrongDir(note.title) ?? 'ltr'
  const frame = document.createElement('iframe')
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(frame)
  const d = frame.contentDocument!
  d.open()
  d.write(`<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${(note.title || 'Note').replace(/</g, '&lt;')}</title><style>
    body { font: 15px/1.55 -apple-system, "Segoe UI", "Heebo", "Arial", sans-serif; color: #111; margin: 32px 40px; }
    h1.note-title { font-size: 26px; }
    p, h1, h2, li > p { unicode-bidi: plaintext; text-align: start; margin: 0 0 .5em; }
    h1 { font-size: 24px; } h2 { font-size: 19px; }
    ul, ol { margin: .3em 0 .8em; padding-inline-start: 1.4em; }
    ul[data-type="taskList"] { list-style: none; padding: 0; }
    ul[data-type="taskList"] li { display: flex; gap: 8px; align-items: flex-start; }
    ul[data-type="taskList"] li[data-checked="true"] > div { color: #777; }
    mark { background: #c8f0f0; }
  </style></head><body>${body}</body></html>`)
  d.close()
  frame.contentWindow!.focus()
  window.setTimeout(() => { frame.contentWindow!.print(); window.setTimeout(() => frame.remove(), 1000) }, 100)
}
