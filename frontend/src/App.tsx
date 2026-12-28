import { useCallback, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import type { JSONContent } from '@tiptap/react'
import { FaceIdOffer } from '@/auth/FaceIdOffer'
import { alreadyAdded, cancelled, faceIdAvailable, turnOnFaceId } from '@/auth/faceid'
import { SignIn } from '@/auth/SignIn'
import { NoteEditor } from '@/editor/NoteEditor'
import { warmEditor } from '@/editor/warm'
import { Home } from '@/home/Home'
import { api, type AuthState } from '@/lib/api'
import { db, newId, type Note } from '@/lib/db'
import { seedDemo } from '@/lib/demo'
import { primeKeyboard } from '@/lib/keyboard'
import { useWide } from '@/lib/use-wide'
import { signOut, startSync } from '@/lib/sync'

const EMPTY: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

type Open = { note: Note; isNew: boolean; highlight?: string }

/** Resolves once the element matching `sel` has stopped moving (two frames in the same place), or after a few frames. */
const settled = (sel: string) => new Promise<void>((done) => {
  let last = '', same = 0, frames = 0
  const check = () => {
    const r = document.querySelector(sel)?.getBoundingClientRect()
    const now = r ? `${r.x},${r.y},${r.width},${r.height}` : ''
    same = now === last ? same + 1 : 0
    last = now
    if ((r && same >= 2) || ++frames > 12) done()
    else requestAnimationFrame(check)
  }
  requestAnimationFrame(check)
})

// Signed in on this device before: open straight into the notes (they're local), even offline.
const remembered = () => { try { return localStorage.getItem('signedIn') === '1' } catch { return false } }
const remember = (on: boolean) => { try { localStorage.setItem('signedIn', on ? '1' : '0') } catch { /* ignore */ } }
// Face ID added on this device (by turning it on here, or by signing in with it here).
const added = () => { try { return localStorage.getItem('faceIdAdded') === '1' } catch { return false } }
const offered = () => { try { return localStorage.getItem('faceIdOffered') === '1' } catch { return true } }

export default function App() {
  const [open, setOpen] = useState<Open | null>(null)
  const wide = useWide()
  useEffect(() => { void seedDemo() }, [])

  // ---- signing in ----
  const [mode, setMode] = useState<'checking' | 'in' | 'out'>(() => remembered() ? 'in' : 'checking')
  const [auth, setAuth] = useState<AuthState | null>(null)
  const [canFaceId, setCanFaceId] = useState(false)
  const [offer, setOffer] = useState(false)
  const [faceIdAdded, setFaceIdAdded] = useState(added)
  const markAdded = () => { try { localStorage.setItem('faceIdAdded', '1') } catch { /* ignore */ } setFaceIdAdded(true) }
  useEffect(() => { void faceIdAvailable().then(setCanFaceId) }, [])
  const check = useCallback(async () => {
    try {
      const s = await api<AuthState>('/auth/state')
      setAuth(s)
      remember(s.authed)
      setMode(s.authed ? 'in' : 'out')
    } catch {
      setMode(remembered() ? 'in' : 'out') // offline
    }
  }, [])
  useEffect(() => { void check() }, [check])
  useEffect(() => { if (mode === 'in') startSync(() => { remember(false); void check() }) }, [mode, check])
  useEffect(() => { if (mode === 'in') warmEditor() }, [mode])
  const signedIn = (via: 'password' | 'faceid' | 'setup') => {
    remember(true)
    setMode('in')
    if (via === 'faceid') markAdded()
    void check()
    if (via !== 'faceid' && canFaceId && !added() && !offered()) {
      try { localStorage.setItem('faceIdOffered', '1') } catch { /* ignore */ }
      setOffer(true)
    }
  }
  const account = {
    offerFaceId: canFaceId && !faceIdAdded,
    turnOnFaceId: async () => {
      try { await turnOnFaceId(); markAdded() } catch (e) { if (alreadyAdded(e)) markAdded(); else if (!cancelled(e)) console.warn(e) }
    },
    signOut: async () => { await signOut(); remember(false); void check() },
  }

  // PC: a note opens as a window over the grid; with one already open, it shows the other note.
  const show = (next: Open) => {
    if (open) void dropIfEmpty(open.note.id)
    setOpen(next)
  }
  const openNote = (note: Note, _el: HTMLElement, q: string) => show({ note, isNew: false, highlight: q || undefined })

  const newNote = (_el: HTMLElement, folderId: string | null) => {
    // The keyboard opens inside the tap itself; the editor takes the focus over when it mounts.
    primeKeyboard()
    const now = Date.now()
    const note: Note = {
      id: newId(), folderId, doc: EMPTY, title: '', preview: '',
      pinned: false, createdAt: now, updatedAt: now, deleted: false, dirty: 1,
    }
    void db.notes.add(note)
    show({ note, isNew: true })
  }

  // Closing: the home screen behind takes the saved note and its final order at once (no gliding), and its card is
  // scrolled into view, before the note goes back into it. A note left empty is about to go, so it gets no card.
  const [closing, setClosing] = useState<{ latest?: Note; without?: string } | null>(null)
  const prepareClose = async (saved: Promise<unknown>) => {
    await saved
    if (!open) return
    const n = await db.notes.get(open.note.id), empty = !n || (!n.title && !n.preview)
    flushSync(() => setClosing(empty ? { without: open.note.id } : { latest: n })) // drawn before anything is measured
    const sel = empty ? '[data-pen]' : `[data-note-card="${open.note.id}"]`
    await settled(sel)
    if (!empty) document.querySelector(sel)?.scrollIntoView({ block: 'nearest' })
  }

  // A note left empty is not kept.
  const dropIfEmpty = async (id: string) => {
    const n = await db.notes.get(id)
    if (n && !n.title && !n.preview) await db.notes.update(n.id, { deleted: true, updatedAt: Date.now(), dirty: 1 })
  }
  const closed = async () => {
    if (open) await dropIfEmpty(open.note.id) // first, so its empty card never shows
    setOpen(null)
    setClosing(null)
  }

  if (mode === 'checking') return null
  if (mode === 'out') return <SignIn state={auth} onSignedIn={signedIn} />

  return (
    <>
      <Home frozen={!!open && !closing} latest={closing?.latest} without={closing?.without} instant={!!closing} onOpen={openNote} onNew={newNote} account={account} />
      <FaceIdOffer open={offer} onClose={() => setOffer(false)} onTurnedOn={markAdded} />
      {open && <NoteEditor key={open.note.id} note={open.note} isNew={open.isNew} prepareClose={prepareClose} cancelClose={() => setClosing(null)} onBack={closed} highlight={open.highlight} pane={wide} />}
    </>
  )
}
