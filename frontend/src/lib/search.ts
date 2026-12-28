import type { JSONContent } from '@tiptap/react'
import type { Note } from './db'
import { noteLines } from './note-text'

/**
 * Search as people type it: every word of the search has to be in the note, in any order. Quote marks and
 * gershayim, Hebrew vowels, accents and final letters don't matter (סופ"ש finds סופ״ש). When nothing in the notes
 * has the words as typed, a long word may be one letter off.
 */
const FINAL: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' }
const DROP = /[\u0591-\u05BD\u05BF-\u05C7\u0300-\u036f"'`´׳״“”„‘’]/g
const FUZZY_FROM = 6 // shorter words are too easily another word
type Text = { text: string; at: number[] }

/** The text as it's compared, and where each of its letters sits in the original. */
function fold(s: string): Text {
  let text = ''
  const at: number[] = []
  let i = 0
  for (const ch of s) {
    const c = ch.normalize('NFKD').toLowerCase().replace(DROP, '').replace(/[ךםןףץ]/g, (x) => FINAL[x]).replace(/\u05BE/g, '-')
    for (let k = 0; k < c.length; k++) at.push(i)
    text += c
    i += ch.length
  }
  return { text, at }
}
const known = new Map<string, string[]>()
function tokens(q: string): string[] {
  let t = known.get(q)
  if (!t) {
    t = fold(q).text.split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') || w).filter(Boolean)
    if (known.size > 50) known.clear()
    known.set(q, t)
  }
  return t
}

/** `a` starts `b`, give or take one letter (missing, extra, wrong, or two swapped). */
function near(a: string, b: string) {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (i === a.length) return true
  const rest = (x: number, y: number) => b.startsWith(a.slice(x), y)
  return i > 0 && (rest(i + 1, i + 1) || rest(i + 1, i) || rest(i, i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(i + 2, i + 2)))
}
const words = (t: string) => [...t.matchAll(/[\p{L}\p{N}]+/gu)]
const has = (t: string, w: string, loose: boolean) =>
  t.includes(w) || (loose && w.length >= FUZZY_FROM && words(t).some((m) => near(w, m[0])))

/** Whether `text` has every word of `q`. */
export const matches = (text: string, q: string, loose = false) => {
  const t = fold(text).text
  return tokens(q).every((w) => has(t, w, loose))
}

/** The parts of `text` to mark for `q`, as [from, to] in order. */
export function ranges(text: string, q: string): [number, number][] {
  const { text: t, at } = fold(text), found: [number, number][] = []
  const add = (from: number, len: number) => found.push([at[from], (at[from + len - 1] ?? text.length - 1) + 1])
  for (const w of tokens(q)) {
    if (t.includes(w)) for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + w.length)) add(i, w.length)
    else if (w.length >= FUZZY_FROM) for (const m of words(t)) if (near(w, m[0])) add(m.index, m[0].length)
  }
  found.sort((a, b) => a[0] - b[0])
  return found.reduce<[number, number][]>((out, r) => {
    const last = out[out.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else out.push([...r])
    return out
  }, [])
}

// A note's title and text lines, and all of it folded, worked out once per version of its content.
type Lines = ReturnType<typeof noteLines> & { all: string }
const lines = new WeakMap<JSONContent, Lines>()
const linesOf = (doc: JSONContent) => {
  let l = lines.get(doc)
  if (!l) { const n = noteLines(doc); l = { ...n, all: fold([n.title, ...n.body].join('\n')).text }; lines.set(doc, l) }
  return l
}

/** The notes that match, as typed or, when none do, one letter off. A locked note is found by its title only. */
export function searchNotes(notes: Note[], q: string): Note[] {
  const w = tokens(q)
  if (!w.length) return notes
  const run = (loose: boolean) => notes.filter((n) => { const t = n.locked ? fold(n.title).text : linesOf(n.doc).all; return w.every((x) => has(t, x, loose)) })
  const exact = run(false)
  return exact.length ? exact : run(true)
}

/** The line of the note that shows the match best, unless the title already has it all. */
export function matchLine(note: Note, q: string): string | null {
  const w = tokens(q), { title, body } = linesOf(note.doc)
  if (!w.length || matches(title, q)) return null
  let best: string | null = null, most = 0
  for (const line of body) {
    const t = fold(line).text, n = w.reduce((k, x) => k + (t.includes(x) ? 1 : 0), 0)
    if (n > most) { most = n; best = line }
  }
  return best ?? body.find((line) => ranges(line, q).length) ?? null
}
