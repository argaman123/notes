import type { JSONContent } from '@tiptap/react'
import { firstStrongDir } from './bidi'

const textOf = (node: JSONContent): string =>
  node.text ?? (node.content ?? []).map(textOf).join(node.type === 'paragraph' ? '' : ' ')

/** Lines of plain text, one per text block, for titles, previews and search. */
export function blockLines(doc: JSONContent): string[] {
  const out: string[] = []
  const walk = (n: JSONContent) => {
    if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'title') {
      const t = textOf(n).trim()
      if (t) out.push(t)
      return
    }
    n.content?.forEach(walk)
  }
  walk(doc)
  return out
}

/**
 * Every note starts with its title line, which may be empty. A note from before that gets
 * one: its first line, unless that's a list (then an empty title above it).
 */
export function withTitle(doc: JSONContent): JSONContent {
  const [first, ...rest] = doc.content ?? []
  if (first?.type === 'title') return doc
  if (first?.type === 'paragraph' || first?.type === 'heading') {
    const content = (first.content ?? []).filter((c) => c.type === 'text' && c.text).map((c) => ({ type: 'text', text: c.text }))
    return { ...doc, content: [{ type: 'title', ...(content.length ? { content } : {}) }, ...(rest.length ? rest : [{ type: 'paragraph' }])] }
  }
  return { ...doc, content: [{ type: 'title' }, ...(first ? [first, ...rest] : [{ type: 'paragraph' }])] }
}

/** The title line's text, and the text lines after it. */
export function noteLines(doc: JSONContent): { title: string; body: string[] } {
  const [title, ...rest] = withTitle(doc).content ?? []
  return { title: textOf(title).trim(), body: rest.flatMap(blockLines) }
}

export function titleAndPreview(doc: JSONContent): { title: string; preview: string } {
  const { title, body } = noteLines(doc)
  return { title, preview: body.slice(0, 3).join('\n') }
}

export type CardLine =
  | { kind: 'text'; text: string }
  | { kind: 'task'; text: string; checked: boolean; dir: 'rtl' | 'ltr' | null }
  | { kind: 'item'; text: string; mark: string; dir: 'rtl' | 'ltr' | null }

/** A card's preview: the note's title (none if it's empty), then up to `max` lines, checklists as checklists. */
const cards = new WeakMap<JSONContent, { title: string; lines: CardLine[] }>()
export function cardLines(doc: JSONContent, max = 6): { title: string; lines: CardLine[] } {
  // Worked out once per version of a note (the grid asks again on every render)
  const known = max === 6 ? cards.get(doc) : undefined
  if (known) return known
  const out = buildCardLines(doc, max)
  if (max === 6) cards.set(doc, out)
  return out
}

function buildCardLines(doc: JSONContent, max: number): { title: string; lines: CardLine[] } {
  const [head, ...rest] = withTitle(doc).content ?? []
  const title = textOf(head).trim()
  const lines: CardLine[] = []
  const push = (l: CardLine) => { if (lines.length < max && l.text) lines.push(l) }
  for (const n of rest) {
    if (lines.length >= max) break
    if (n.type === 'paragraph' || n.type === 'heading') {
      const t = textOf(n).trim()
      if (t) push({ kind: 'text', text: t })
    } else if (n.type === 'taskList' || n.type === 'bulletList' || n.type === 'orderedList') {
      // One side for the whole list: its own setting, else the language of its first item (as in the editor).
      const dir = (n.attrs?.dir as 'rtl' | 'ltr' | undefined) ?? firstStrongDir(blockLines(n.content?.[0] ?? {})[0] ?? '')
      ;(n.content ?? []).forEach((li, i) => {
        const t = blockLines(li)[0] ?? ''
        if (n.type === 'taskList') push({ kind: 'task', text: t, checked: !!li.attrs?.checked, dir })
        else push({ kind: 'item', text: t, mark: n.type === 'bulletList' ? '•' : `${i + 1}.`, dir })
      })
    }
  }
  return { title, lines }
}

