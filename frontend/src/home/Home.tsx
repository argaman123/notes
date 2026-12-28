import { useLiveQuery } from 'dexie-react-hooks'
import { Ellipsis, FolderInput, FolderPlus, Lock, PanelLeft, Pin, PinOff, RotateCcw, Search, SquarePen, Trash2, X } from 'lucide-react'
import { AnimatePresence, animate, motion, useMotionValue, useTransform, type PanInfo } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useWide } from '@/lib/use-wide'
import { FolderSheet } from '@/folders/FolderSheet'
import { MoveSheet } from '@/folders/MoveSheet'
import { moveNote, reorderFolders, seenFolders } from '@/lib/folders'
import { deleteForever, purgeTrash, restore, setLocked, setPinned, trash } from '@/lib/notes'
import { searchNotes } from '@/lib/search'
import { faceIdHere, removeLockOnUnlock, unlockWithFaceId, useUnlocked } from '@/lib/lock'
import { printNote, shareNote } from '@/lib/share'
import { extensions } from '@/editor/NoteEditor'
import { FolderTile, iconOf, accents, rowOn, rowOnText } from '@/folders/FolderTile'
import { db, type Folder, type Note } from '@/lib/db'
import { primeKeyboard } from '@/lib/keyboard'
import { DRAWER_EASE, FADE } from '@/lib/motion'
import { cn } from '@/lib/utils'
import { CardGrid } from './CardGrid'
import { useReorder } from '@/folders/reorder'
import { LockScreen } from '@/lock/LockScreen'
import { type Account, DrawerFooter, SideFooter, SyncIcon, SyncMark } from './DrawerFooter'
import { type MenuAction, NoteMenu, UndoPill } from './NoteMenu'

const byRecent = (a: Note, b: Note) => b.updatedAt - a.updatedAt
const byTrashed = (a: Note, b: Note) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0)
/** The drawer's Trash, shown in place of a folder. */
const TRASH = '__trash__'
/** The cover card (206 tall) shrinks into the bar (72) over exactly the difference, so its bottom edge keeps its distance
 *  from the cards the whole way. Its top, its sides and the keys never move. */
const CARD = 206, BAR = 72, FOLD = CARD - BAR
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

// A spring, so a toggle mid-way turns around smoothly, keeping the drawer's speed.
const DRAWER_OPEN = { type: 'spring', bounce: 0, duration: 0.42 } as const
/** A function that keeps one identity across renders but always runs the latest version (for memoized children). */
function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn)
  ref.current = fn
  return useCallback((...args: A) => ref.current(...args), [])
}

/**
 * The home screen: the folders button and search on top, the big title, Pinned and Others cards,
 * and the new-note pen. The folders drawer pushes the whole screen aside, by its button or a swipe
 * from the left edge.
 */
export function Home({ frozen, onOpen, onNew, account, latest, without, instant }: {
  /** While a note is open its card must stay where it is, so the list stops updating. */
  frozen: boolean
  /** A note just saved by the closing editor, newer than the list may know yet. */
  latest?: Note
  /** Changes jump into place instead of gliding (while a note closes over the grid). */
  instant?: boolean
  /** A note about to be dropped because it was left empty. */
  without?: string
  /** `q`: the search it was found with, to mark in the note. */
  onOpen: (note: Note, el: HTMLElement, q: string) => void
  /** A new note, in the folder being shown. */
  onNew: (el: HTMLElement, folderId: string | null) => void
  account: Account
}) {
  const live = useLiveQuery(() => db.notes.filter((n) => !n.deleted).toArray(), [])
  const loadedFolders = useLiveQuery(() => db.folders.orderBy('sort').filter((f) => !f.deleted).toArray(), [])
  const folders = loadedFolders ?? []
  useEffect(() => { seenFolders.clear(); for (const f of folders) seenFolders.set(f.id, f) }, [loadedFolders]) // eslint-disable-line react-hooks/exhaustive-deps
  // Outside any folder (a folder deleted on another device counts as none)
  const loose = (n: Note) => !n.folderId || (!!loadedFolders && !folders.some((f) => f.id === n.folderId))
  const shown = useRef<Note[]>([])
  if (!frozen && live) shown.current = !latest ? live
    : live.some((n) => n.id === latest.id) ? live.map((n) => (n.id === latest.id && n.updatedAt < latest.updatedAt ? latest : n)) : [...live, latest]
  if (!frozen && without) shown.current = shown.current.filter((n) => n.id !== without)
  const [folder, setFolder] = useState<string | null>(null) // always opens on Notes: the notes outside folders
  const [query, setQuery] = useState('')

  const inTrash = folder === TRASH
  // Locked folders' notes stay out of everything (Notes, search, Trash, counts) until unlocked.
  const unlocked = useUnlocked()
  const hiddenFolders = new Set(folders.filter((f) => f.locked && !unlocked.has(f.id)).map((f) => f.id))
  const visible = (n: Note) => !n.folderId || !hiddenFolders.has(n.folderId)
  const lockedView = folder !== null && hiddenFolders.has(folder)
  const q = query.trim().toLowerCase()
  const notes = searchNotes(shown.current
    .filter(visible)
    // Notes shows what isn't in a folder; a search from there looks through every (unlocked) folder.
    .filter((n) => inTrash ? !!n.trashedAt : !n.trashedAt && (folder === null ? loose(n) || !!q : n.folderId === folder)), q)
  const pinned = inTrash ? [] : notes.filter((n) => n.pinned).sort(byRecent)
  const others = inTrash ? notes.sort(byTrashed) : notes.filter((n) => !n.pinned).sort(byRecent)
  const title = inTrash ? 'Trash' : folder === null ? 'Notes' : folders.find((f) => f.id === folder)?.name ?? 'Notes'
  useEffect(() => { void purgeTrash() }, [])

  // ---- acting on notes: the hold menu, select mode, Undo ----
  const [menu, setMenu] = useState<{ note: Note; rect: DOMRect; at?: { x: number; y: number } } | null>(null)
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [moving, setMoving] = useState<string[] | null>(null)
  const pendingMove = useRef<string[] | null>(null)
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null)
  const undoTimer = useRef(0)
  const offerUndo = (text: string, run: () => void) => {
    setUndo({ text, run })
    window.clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setUndo(null), 4500)
  }
  const toTrash = async (ids: string[]) => {
    const back = await trash(ids)
    offerUndo(ids.length === 1 ? 'Moved to Trash' : `${ids.length} notes moved to Trash`, () => { void back(); setUndo(null) })
  }
  const toggleSelect = (id: string) => setSelected((s) => {
    const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id)
    return next.size ? next : null
  })
  const act = (a: MenuAction, note: Note) => {
    setMenu(null)
    if (a === 'pin') void setPinned([note.id], !note.pinned)
    if (a === 'move') setMoving([note.id])
    if (a === 'share') void shareNote(note)
    if (a === 'pdf') printNote(note, extensions)
    if (a === 'select') setSelected(new Set([note.id]))
    if (a === 'lock') {
      if (!note.locked || unlocked.has(note.id)) void setLocked([note.id], !note.locked)
      // Removing a lock asks for Face ID first (from this tap); without Face ID here, the note opens to its
      // password, and the lock comes off once that's right.
      else if (faceIdHere()) void unlockWithFaceId(note.id).then((ok) => { if (ok) void setLocked([note.id], false) })
      else {
        removeLockOnUnlock(note.id)
        const el = document.querySelector<HTMLElement>(`[data-note-card="${note.id}"] button`)
        if (el) onOpen(note, el, '')
      }
    }
    if (a === 'delete') void toTrash([note.id])
    if (a === 'restore') void restore([note.id])
    if (a === 'deleteForever') void deleteForever([note.id])
  }
  const sel = selected ? [...selected] : []
  const allPinned = sel.length > 0 && sel.every((id) => shown.current.find((n) => n.id === id)?.pinned)
  const bar = (a: 'pin' | 'move' | 'delete' | 'restore' | 'deleteForever') => {
    setSelected(null)
    if (a === 'pin') void setPinned(sel, !allPinned)
    if (a === 'move') { setSelected(new Set(sel)); setMoving(sel) }
    if (a === 'delete') void toTrash(sel)
    if (a === 'restore') void restore(sel)
    if (a === 'deleteForever') void deleteForever(sel)
  }
  const moveTo = (folderId: string | null) => {
    const ids = moving ?? []
    setMoving(null); setSelected(null)
    void Promise.all(ids.map((id) => moveNote(id, folderId)))
  }
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  useEffect(() => { setSelected(null); setConfirmEmpty(false) }, [folder])
  // Each folder (and Trash) opens at its top, not where the last one was scrolled to.
  const list = useRef<HTMLDivElement>(null)
  // Search: "Search" in teal at the top grows into a field across the top, right where you are (the list
  // doesn't move). The field is always there, so the tap focuses it inside the tap itself and iOS opens the keyboard.
  const searchInput = useRef<HTMLInputElement>(null)
  const [searching, setSearching] = useState(false)
  // Searching hides the cover card and shows the results from the top under the floating bar, so more fit above the
  // keyboard; closing brings the list back at its top. Nothing scrolls into place: the list starts over and fades in,
  // like a page of results, whatever the list was doing (a fling still moving is stopped first).
  const listInner = useRef<HTMLDivElement>(null)
  const restart = () => {
    const el = list.current; if (!el) return
    el.style.overflowY = 'hidden'; el.scrollTop = 0; onListScroll(0)
    requestAnimationFrame(() => { el.style.overflowY = ''; el.scrollTop = 0 })
    listInner.current?.animate({ opacity: [0, 1] }, { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' })
  }
  const openSearch = () => {
    setSearching(true); searchInput.current?.focus({ preventScroll: true })
    restart()
  }
  const endSearch = () => { setSearching(false); restart() }
  const closeSearch = () => { setQuery(''); searchInput.current?.blur(); endSearch() }
  // The cover and the page's accents (pin, ticks, marks, the pen) take the open folder's colour.
  const shownFolder = folders.find((f) => f.id === folder)
  const fc = inTrash ? '#8A939E' : shownFolder?.color ?? '#2BC4C4'
  const CoverIcon = inTrash ? Trash2 : iconOf(shownFolder?.icon ?? 'all')
  const tone = { '--fc': fc, ...(!inTrash && accents(fc)) } as React.CSSProperties
  useEffect(() => { list.current?.scrollTo({ top: 0 }); onListScroll(0) }, [folder]) // eslint-disable-line react-hooks/exhaustive-deps
  // iOS paints the strip behind the status bar itself in the installed app, so the top starts under it.
  // The cover card is drawn over the list and shrinks into a bar floating under the strip as the list
  // scrolls, following the finger: only its bottom edge moves, and its big name shrinks into the bar's middle. Searching or selecting shows the bar. Written straight to the elements (clip-path,
  // transform and opacity only): no render per scroll frame.
  const coverTop = useRef<HTMLDivElement>(null), coverCard = useRef<HTMLDivElement>(null), coverShade = useRef<HTMLDivElement>(null)
  const coverIcon = useRef<HTMLDivElement>(null), coverName = useRef<HTMLDivElement>(null), coverCount = useRef<HTMLDivElement>(null)
  const coverNameText = useRef<HTMLElement>(null)
  const nameW = useRef(0), scrollT = useRef(0)
  const forced = useRef(false) // searching or selecting: the bar, whatever the scroll
  const paintCover = (t: number) => {
    const card = coverCard.current, top = coverTop.current; if (!card || !top) return
    const w = top.clientWidth
    const lift = FOLD * t
    card.style.clipPath = `inset(8px 16px ${lift}px 16px round 24px)`
    coverShade.current?.style.setProperty('opacity', String(clamp01((t - 0.7) / 0.3)))
    coverIcon.current?.style.setProperty('transform', `translateY(${-lift}px)`)
    coverIcon.current?.style.setProperty('opacity', String(clamp01(1 - t * 1.4)))
    coverName.current?.style.setProperty('transform', `translate(${lerp(0, (w - nameW.current * 0.5) / 2 - 36, t)}px, ${lerp(0, -96, t)}px) scale(${lerp(1, 0.5, t)})`)
    const c = coverCount.current
    if (c) { c.style.opacity = String(clamp01(1 - t * 2.5)); c.style.pointerEvents = t > 0.3 ? 'none' : '' }
  }
  const onListScroll = (top: number) => {
    scrollT.current = clamp01(top / FOLD)
    if (!forced.current) paintCover(scrollT.current)
  }
  // Searching or selecting shows the bar, and stopping brings back what the scroll says, both eased on the drawer curve.
  useLayoutEffect(() => {
    const on = searching || !!selected
    if (on === forced.current) return
    forced.current = on
    const top = coverTop.current
    top?.classList.add('cover-ease')
    paintCover(on ? 1 : scrollT.current)
    const tm = window.setTimeout(() => top?.classList.remove('cover-ease'), 340)
    return () => window.clearTimeout(tm)
  }, [searching, selected]) // eslint-disable-line react-hooks/exhaustive-deps
  // The name's width (for centring it in the bar) once it changes, and the whole top when the window does.
  useLayoutEffect(() => {
    const measure = () => { nameW.current = coverNameText.current?.offsetWidth ?? 0; paintCover(forced.current ? 1 : scrollT.current) }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [title]) // eslint-disable-line react-hooks/exhaustive-deps
  const wide = useWide()
  const open = (note: Note, el: HTMLElement, e: React.MouseEvent) => {
    if (pan.current?.moved) return // the end of a swipe that opened the folders, not a tap
    if (selected && e.shiftKey) return tick(note, e)
    if (selected || (wide && (e.metaKey || e.ctrlKey))) { lastTicked.current = note.id; return toggleSelect(note.id) }
    if (inTrash) return setMenu({ note, rect: el.getBoundingClientRect() })
    // A locked note asks for Face ID on the tap itself; it opens either way, to its lock screen until unlocked.
    if (note.locked && !unlocked.has(note.id)) {
      if (faceIdHere()) void unlockWithFaceId(note.id)
      return onOpen(note, el, '')
    }
    onOpen(note, el, q)
  }
  // PC: right-click opens the menu at the pointer; the hover tick selects, Shift-click picks a whole range.
  const lastTicked = useRef<string | null>(null)
  const context = (note: Note, e: React.MouseEvent) => {
    if (selected) return toggleSelect(note.id)
    setMenu({ note, rect: (e.currentTarget as HTMLElement).getBoundingClientRect(), at: { x: e.clientX, y: e.clientY } })
  }
  const tick = (note: Note, e: React.MouseEvent) => {
    const order = [...pinned, ...others].map((n) => n.id)
    const from = lastTicked.current ? order.indexOf(lastTicked.current) : -1
    if (e.shiftKey && from >= 0) {
      const to = order.indexOf(note.id), [a, z] = from < to ? [from, to] : [to, from]
      setSelected((s) => new Set([...(s ?? []), ...order.slice(a, z + 1)]))
    } else toggleSelect(note.id)
    lastTicked.current = note.id
  }
  const held = (note: Note, el: HTMLElement) => {
    if (selected) return toggleSelect(note.id)
    setMenu({ note, rect: el.getBoundingClientRect() })
  }

  // ---- drawer: one motion value drives the drawer, the pushed screen and the dimming ----
  const [width, setWidth] = useState(() => Math.min(window.innerWidth * 0.82, 340))
  useEffect(() => {
    const r = () => setWidth(Math.min(window.innerWidth * 0.82, 340))
    window.addEventListener('resize', r)
    return () => window.removeEventListener('resize', r)
  }, [])
  const x = useMotionValue(-width)
  const [drawer, setDrawer] = useState(false)
  useEffect(() => { if (!drawer) x.set(-width) }, [width]) // eslint-disable-line react-hooks/exhaustive-deps
  const push = useTransform(x, (v) => v + width)
  const dim = useTransform(x, [-width, 0], [0, 0.4])
  // The drawer is the page's colour; a soft shade at its edge sets it apart. The shade is painted once (a gradient,
  // no blur) and only fades with the drawer's position, so opening never waits on a shadow being drawn.
  const seam = useTransform(x, [-width, -width + 24], [0, 1])
  const toggle = (open: boolean, velocity = 0) => {
    setDrawer(open)
    return animate(x, open ? 0 : -width, velocity ? { ...DRAWER_OPEN, velocity } : DRAWER_OPEN)
  }
  // The drawer follows a swipe only once it's clearly sideways: the first ~12px decide, and anything steeper than
  // about 30° from horizontal stays a scroll (diagonal scrolls kept catching the drawer and swallowing taps).
  const pan = useRef<{ from: number; moved: boolean; axis: 'x' | 'y' | null } | null>(null)
  const panStart = () => { pan.current = { from: x.get(), moved: false, axis: null } }
  const panMove = (_: PointerEvent, i: PanInfo) => {
    const p = pan.current
    if (!p || folderHold.current?.fired) return // a folder being dragged in the drawer
    if (!p.axis) {
      const ax = Math.abs(i.offset.x), ay = Math.abs(i.offset.y)
      if (Math.max(ax, ay) < 12) return
      p.axis = ax > ay * 1.75 ? 'x' : 'y'
      if (p.axis === 'x') { x.stop(); p.from = x.get() - i.offset.x } // the finger takes over from a running open/close
    }
    if (p.axis !== 'x') return
    p.moved = true
    x.set(Math.min(0, Math.max(-width, p.from + i.offset.x)))
  }
  const panEnd = (_: PointerEvent, i: PanInfo) => {
    if (folderHold.current?.fired || pan.current?.axis !== 'x') { pan.current = null; return }
    const v = i.velocity.x
    toggle(v > 300 ? true : v < -300 ? false : x.get() > -width / 2, v)
    setTimeout(() => { pan.current = null })
  }
  const [sheet, setSheet] = useState<{ folder: Folder | null } | null>(null)
  const edit = (f: Folder | null) => { if (!f) primeKeyboard(); setSheet({ folder: f }) }
  /** A folder's sheet. A locked folder asks for Face ID first, or opens to its password (you edit it from there). */
  const editFolder = (f: Folder) => {
    if (hiddenFolders.has(f.id) && faceIdHere()) void unlockWithFaceId(f.id).then((ok) => { if (ok) edit(f) })
    else if (hiddenFolders.has(f.id)) go(f.id)
    else edit(f)
  }
  // The notes change right on the tap, under the drawer, and only then does the drawer slide away, over a page that's
  // already there: the slide never shares its frames with the grid being rebuilt.
  const go = (id: string | null) => {
    if (id === folder) return void toggle(false)
    flushSync(() => setFolder(id))
    if (!wide) requestAnimationFrame(() => requestAnimationFrame(() => toggle(false)))
  }
  const pick = (f: Folder | null) => {
    go(f?.id ?? null)
    // A locked folder asks for Face ID right on the tap (it has to start inside one).
    if (f && hiddenFolders.has(f.id) && faceIdHere()) void unlockWithFaceId(f.id)
  }
  const count = (id: string | null) => shown.current.filter((n) => !n.trashedAt && visible(n) && (id === null ? loose(n) : n.folderId === id)).length
  const trashCount = shown.current.filter((n) => !!n.trashedAt && visible(n)).length
  const shownCount = inTrash ? trashCount : count(folder)

  // Holding a folder (touch) picks it up: drag it to a new place, or let go without moving to edit it.
  // On the PC a held row (touch) just edits it; the mouse drags rows directly and right-clicks to edit.
  const folderHold = useRef<{ t: number; x: number; y: number; fired: boolean } | null>(null)
  const [heldFolder, setHeldFolder] = useState<number | null>(null)
  const holdProps = (f: Folder | null, at: number) => !f ? {} : {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') return
      const h = { t: 0, x: e.clientX, y: e.clientY, fired: false }
      h.t = window.setTimeout(() => {
        h.fired = true
        if (wide) return edit(f)
        setHeldFolder(at)
        order.start(at, e) // the finger now drags it
      }, 450)
      folderHold.current = h
    },
    onPointerMove: (e: React.PointerEvent) => {
      const h = folderHold.current
      if (h && !h.fired && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) { clearTimeout(h.t); folderHold.current = null }
    },
    onPointerUp: () => {
      const h = folderHold.current
      if (!h) return
      if (!h.fired) { clearTimeout(h.t); folderHold.current = null; return }
      setHeldFolder(null)
      // After the drag's own pointerup has run: not dragged means it was a hold, so edit it.
      if (!wide) window.setTimeout(() => { if (!order.dragged.current) editFolder(f) })
    },
    onPointerCancel: () => { const h = folderHold.current; if (h) clearTimeout(h.t); folderHold.current = null; setHeldFolder(null) },
    onClickCapture: (e: React.MouseEvent) => { if (folderHold.current?.fired) { e.stopPropagation(); folderHold.current = null } },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  }
  // Once a folder is picked up, the finger moving it must not scroll the list (iOS would take the touch over).
  const folderList = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = folderList.current
    if (!el) return
    const still = (e: TouchEvent) => { if (folderHold.current?.fired && e.cancelable) e.preventDefault() }
    el.addEventListener('touchmove', still, { passive: false })
    return () => el.removeEventListener('touchmove', still)
  }, [wide])

  const pen = useRef<HTMLButtonElement>(null)

  // ---- PC: drag cards onto a folder in the sidebar; Ctrl/⌘ K searches; Esc lets go ----
  const dragIds = useRef<string[] | null>(null)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const dragNotes = (note: Note, e: React.DragEvent) => {
    const ids = selected?.has(note.id) ? [...selected] : [note.id]
    dragIds.current = ids
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', ids.join(','))
    const tag = document.createElement('div') // what follows the pointer: a teal tag with the title or the count
    tag.textContent = ids.length > 1 ? `${ids.length} notes` : (note.title || 'Note')
    Object.assign(tag.style, { position: 'fixed', top: '-200px', left: '0', maxWidth: '240px', padding: '10px 14px', borderRadius: '14px',
      background: '#2bc4c4', color: '#00211f', font: '600 14px "Geist Variable", "Heebo Variable", sans-serif', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })
    document.body.appendChild(tag)
    e.dataTransfer.setDragImage(tag, 18, 18)
    window.setTimeout(() => tag.remove())
  }
  useEffect(() => {
    const end = () => { dragIds.current = null; setDropOn(null) }
    document.addEventListener('dragend', end)
    return () => document.removeEventListener('dragend', end)
  }, [])
  // Dropped on Trash in the sidebar: the notes go to Trash.
  const dropOnTrash = !wide ? undefined : {
    onDragOver: (e: React.DragEvent) => { if (dragIds.current) e.preventDefault() },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const ids = dragIds.current; dragIds.current = null; if (ids) { setSelected(null); void toTrash(ids) } },
  }
  const dropProps = (f: Folder | null) => !wide ? {} : {
    onDragOver: (e: React.DragEvent) => { if (!dragIds.current) return; e.preventDefault(); setDropOn(f?.id ?? 'all') },
    onDragLeave: () => setDropOn(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      const ids = dragIds.current
      dragIds.current = null; setDropOn(null)
      if (ids) { setSelected(null); void Promise.all(ids.map((id) => moveNote(id, f?.id ?? null))) }
    },
  }
  // Stable handlers for the memoized grid
  const openCard = useStable(open), holdCard = useStable(held), dragCard = useStable(dragNotes), contextCard = useStable(context), tickCard = useStable(tick)
  const pcSearch = useRef<HTMLInputElement>(null)
  // What the keys act on (kept current in refs, so the key handler below is set once)
  const selection = useRef<string[]>([]); selection.current = sel
  const wideNow = useRef(false); wideNow.current = wide
  const selectAll = useRef(() => {}); selectAll.current = () => { if (wide && !lockedView) setSelected(new Set([...pinned, ...others].map((n) => n.id))) }
  const deleteSelection = useRef(() => {}); deleteSelection.current = () => bar(inTrash ? 'deleteForever' : 'delete')
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        pcSearch.current?.focus()
      }
      if (e.key === 'Escape') { setSelected(null); setMenu(null) }
      // Keys for the selection, unless typing somewhere or a note is open
      const typingSomewhere = (e.target as HTMLElement).closest?.('input, textarea, [contenteditable="true"]') || document.querySelector('[data-editor-shell]')
      if (typingSomewhere) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll.current() }
      // PC: N starts a new note (like the New note button), / jumps to search
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector('[role="dialog"]')) {
        if (e.key.toLowerCase() === 'n' && pen.current?.dataset.pen !== undefined && wideNow.current) { e.preventDefault(); pen.current.click() }
        if (e.key === '/' && wideNow.current) { e.preventDefault(); pcSearch.current?.focus() }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection.current.length) { e.preventDefault(); deleteSelection.current() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // The folders list: in the drawer on the phone, in the sidebar on the PC.
  // Folder order: dragged by the handle in the drawer's Edit, or by the row itself on the PC.
  const order = useReorder((from, to) => {
    const ids = folders.map((f) => f.id)
    const [moved] = ids.splice(from, 1)
    ids.splice(to, 0, moved)
    void reorderFolders(ids)
  }, folders.map((f) => f.id).join())
  order.rows.current.length = folders.length
  const folderRows = (
    <>
      {[null, ...folders].map((f, i) => {
        const id = f?.id ?? null, on = folder === id, at = i - 1
        const hold = holdProps(f, at)
        const filled = on && dropOn !== (id ?? 'all') && !(f && (order.dragging === at || heldFolder === at))
        return (
          <div key={id ?? 'all'} className="group/row relative shrink-0">
          <button type="button" onClick={() => pick(f)} {...hold} {...dropProps(f)}
            ref={f ? (el) => { order.rows.current[at] = el } : undefined}
            style={{ ...(f && order.style(at)), ...(filled && { background: rowOn(f?.color) }) }}
            onPointerDown={(e) => { if (wide && f && e.pointerType === 'mouse') order.start(at, e); else hold.onPointerDown?.(e) }}
            onClickCapture={(e) => { if (order.dragged.current) { e.stopPropagation(); e.preventDefault() } else hold.onClickCapture?.(e) }}
            onContextMenu={(e) => { e.preventDefault(); if (wide && f) { if (hiddenFolders.has(f.id)) pick(f); else edit(f) } }}
            className={cn('flex w-full shrink-0 items-center gap-3 text-start transition-[background-color,scale] duration-150 select-none active:scale-[0.97] [-webkit-touch-callout:none]',
              wide ? 'h-[46px] rounded-[13px] pr-3 pl-2' : 'h-14 rounded-[18px] pr-3 pl-2',
              (order.dragging === at || heldFolder === at) && f ? 'bg-row-on' : dropOn === (id ?? 'all') ? 'bg-sel' : !on && wide && '[@media(hover:hover)]:hover:bg-[#1b2027]')}>
            <FolderTile icon={f?.icon ?? 'all'} color={f?.color} on={on} tint className={wide ? 'size-[30px] rounded-[9px]' : 'size-10 rounded-[12px]'} iconClassName={wide ? 'size-[17px]' : 'size-[21px]'} />
            <bdi className={cn('min-w-0 flex-1 truncate text-left font-medium', wide ? 'text-[15.5px]' : 'text-[17px]')}>{f?.name ?? 'Notes'}</bdi>
            {f && hiddenFolders.has(f.id)
              ? <Lock className="size-4 text-muted-foreground" style={filled ? { color: rowOnText(f.color) } : undefined} />
              : <span className={cn('text-muted-foreground tabular-nums transition-opacity duration-150', wide ? 'text-[14px]' : 'text-[15px]', wide && f && 'group-hover/row:opacity-0')} style={filled ? { color: rowOnText(f?.color) } : undefined}>{count(id)}</span>}
          </button>
          {/* PC: edit the folder from a button that shows on hover (right-click does the same) */}
          {wide && f && !hiddenFolders.has(f.id) && order.dragging === null && (
            <button type="button" aria-label={`Edit ${f.name}`} title="Edit folder" onClick={() => edit(f)}
              className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-[10px] text-icon opacity-0 transition-[opacity,background-color] duration-150 group-hover/row:opacity-100 focus-visible:opacity-100 hover:bg-white/10">
              <Ellipsis className="size-[18px]" />
            </button>
          )}
          </div>
        )
      })}
    </>
  )
  const footer = <DrawerFooter account={account} trash={{ on: inTrash, open: () => go(TRASH) }} />
  const emptyTrash = inTrash && trashCount > 0 && (
    <button type="button"
      onClick={() => { if (!confirmEmpty) { setConfirmEmpty(true); window.setTimeout(() => setConfirmEmpty(false), 3500); return }
        setConfirmEmpty(false); void deleteForever(shown.current.filter((n) => n.trashedAt && visible(n)).map((n) => n.id)) }}
      className={cn('ml-auto h-9 rounded-xl px-3.5 text-[14px] font-medium tracking-normal transition-[background-color,color,scale] duration-150 active:scale-[0.96]',
        confirmEmpty ? 'bg-destructive font-semibold text-[#1a0000]' : 'bg-surface text-destructive')}>
      {confirmEmpty ? 'Delete all for good' : 'Empty Trash'}
    </button>
  )
  const barActions = (inTrash
    ? [['restore', RotateCcw, 'Restore'], ['deleteForever', Trash2, 'Delete']] as const
    : [['pin', allPinned ? PinOff : Pin, allPinned ? 'Unpin' : 'Pin'], ['move', FolderInput, 'Move'], ['delete', Trash2, 'Delete']] as const)
  const sheets = (
    <>
      <FolderSheet
        open={!!sheet}
        folder={sheet?.folder ?? null}
        onClose={() => setSheet(null)}
        onDeleted={(id) => { if (folder === id) setFolder(null) }}
        onSaved={(id) => { // a new folder made from "Move to": the notes go into it
          const ids = pendingMove.current; pendingMove.current = null
          if (ids) { setSelected(null); void Promise.all(ids.map((n) => moveNote(n, id))) }
        }}
      />
      <MoveSheet
        open={!!moving}
        current={(() => { const fs = new Set((moving ?? []).map((id) => shown.current.find((n) => n.id === id)?.folderId ?? null)); return fs.size === 1 ? [...fs][0] : '__mixed__' })()}
        onClose={() => { setMoving(null); setSelected(null) }}
        onPick={moveTo}
        onNew={() => { primeKeyboard(); pendingMove.current = moving; setMoving(null); setSheet({ folder: null }) }}
      />
      <NoteMenu target={menu} inTrash={inTrash} onAction={act} onClose={() => setMenu(null)} />
    </>
  )

  // ---- PC: a roomy sidebar; the folder's cover as the first card of the grid, with search and New note
  // beside its top; a note opens as a window over the grid (NoteEditor `pane`) ----
  const sideRow = 'flex h-[46px] w-full shrink-0 items-center gap-3 rounded-[13px] pr-3 pl-2 text-start text-[15.5px] font-medium transition-[background-color,scale] duration-150 active:scale-[0.98] [@media(hover:hover)]:hover:bg-row-on'
  const key56 = 'flex size-14 shrink-0 items-center justify-center rounded-[16px] bg-surface text-icon shadow-soft transition-[background-color,scale] duration-150 active:scale-[0.95] [@media(hover:hover)]:hover:bg-row-on'
  const newHere = (el: HTMLElement) => onNew(el, inTrash || lockedView ? null : folder)
  const canNew = !inTrash && !lockedView
  const coverTint = 'color-mix(in srgb, var(--fc) 22%, var(--background))'
  const coverText = 'color-mix(in srgb, var(--fc) 30%, #B8C0CA)'
  const pcCover = (
    <div className="relative h-full overflow-hidden rounded-[24px]" style={{ background: coverTint }}>
      <CoverIcon aria-hidden className="pointer-events-none absolute -right-[34px] -bottom-[52px] size-[206px] opacity-[.13]" style={{ color: 'var(--fc)' }} strokeWidth={1.2} />
      <div className="absolute inset-x-6 bottom-[22px]">
        <h1 className="truncate text-[38px] leading-[44px] font-bold tracking-[-1px]"><bdi>{title}</bdi></h1>
        <div className="mt-0.5 flex h-6 items-center text-[15.5px] font-medium" style={{ color: coverText, '--muted-foreground': coverText } as React.CSSProperties}>
          {lockedView ? 'Locked' : `${shownCount} ${shownCount === 1 ? 'note' : 'notes'}`}
          <SyncIcon still={frozen} className="ml-0.5 h-[30px] px-1.5 [&_svg]:size-4" />
        </div>
      </div>
    </div>
  )
  const pcRow = selected ? (
    <div className="flex h-full items-center gap-3">
      <button type="button" aria-label="Cancel selection" title="Cancel  Esc" onClick={() => setSelected(null)} className={key56}><X className="size-[22px]" /></button>
      <span className="mr-auto ml-1 text-[18px] font-[650] tabular-nums">{selected.size} selected</span>
      <button type="button" onClick={() => selectAll.current()} className="h-14 rounded-[16px] bg-surface px-5 text-[15.5px] font-medium shadow-soft">Select all</button>
      {barActions.map(([a, Icon, label]) => {
        const main = a === 'move' || a === 'restore', red = a === 'delete' || a === 'deleteForever'
        return (
          <button key={a} type="button" onClick={() => bar(a)}
            className={cn('flex h-14 items-center gap-2 rounded-[16px] pr-5 pl-4 text-[15.5px] font-semibold shadow-soft transition-[scale] duration-150 active:scale-[0.97]',
              main ? 'bg-primary text-primary-foreground' : 'bg-surface', red && 'text-[#ff7a7a]')}>
            <Icon className="size-[19px]" strokeWidth={2.1} />{a === 'move' ? 'Move to…' : label}
          </button>
        )
      })}
    </div>
  ) : lockedView ? null : (
    <div className="flex h-full items-center gap-4">
      <label title={`Search  ${/Mac/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'}`}
        className="group/find flex h-14 min-w-0 flex-1 cursor-text items-center gap-2.5 rounded-[16px] bg-surface pr-2 pl-4 text-muted-foreground shadow-soft transition-colors duration-150 hover:bg-[#1c2229] focus-within:bg-[#1f262e]">
        <Search className="size-5 shrink-0 transition-colors duration-150 group-focus-within/find:text-primary" />
        <input ref={pcSearch} value={query} dir="auto" onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setQuery(''); e.currentTarget.blur() } }}
          placeholder="Search" aria-label="Search" className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-foreground caret-primary outline-none placeholder:text-muted-foreground" />
        {query ? <button type="button" aria-label="Clear search" title="Clear  Esc" onClick={() => setQuery('')} className="flex size-10 items-center justify-center rounded-[12px] transition-colors duration-150 hover:bg-secondary hover:text-foreground"><X className="size-[18px]" /></button>
          : <kbd className="mr-1.5 rounded-lg bg-secondary px-2 py-1 font-sans text-[12.5px] text-muted-foreground">{/Mac/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'}</kbd>}
      </label>
      {inTrash ? emptyTrash : canNew && (
        <button ref={pen} type="button" data-pen title="New note  N" onClick={() => pen.current && newHere(pen.current)}
          className="flex h-14 shrink-0 items-center gap-2.5 rounded-[16px] pr-[22px] pl-[18px] text-[16px] font-[650] text-foreground transition-[filter,scale] duration-150 active:scale-[0.97] [@media(hover:hover)]:hover:brightness-110"
          style={{ background: coverTint }}>
          <SquarePen className="size-[21px]" strokeWidth={2.2} style={{ color: 'color-mix(in srgb, var(--fc) 18%, #D3DAE2)' }} />New note
        </button>
      )}
    </div>
  )
  if (wide) return (
    <div className="no-select fixed inset-0 flex bg-background" style={tone}>
      <aside className="flex w-[288px] shrink-0 flex-col bg-faint px-4 pt-[22px] pb-[18px] shadow-[1px_0_0_var(--seam)]">
        <div className="flex h-12 shrink-0 items-center pl-2">
          <span className="text-[22px] font-bold tracking-[-0.4px]">Folders</span>
          <button type="button" aria-label="New folder" title="New folder" onClick={() => edit(null)}
            className="ml-auto flex size-10 items-center justify-center rounded-[12px] bg-secondary text-icon transition-[background-color,scale] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:bg-row-on">
            <FolderPlus className="size-5" />
          </button>
        </div>
        <div className="mt-3.5 flex min-h-0 flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin]">{folderRows}</div>
        <SideFooter account={account} row={sideRow} trash={{ on: inTrash, open: () => setFolder(TRASH), drop: dropOnTrash }} />
      </aside>

      <main className="relative flex min-w-0 flex-1 flex-col">
        <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-9 pt-7 pb-24 [scrollbar-width:thin]">
          {inTrash && <p className="mb-3 px-1 text-[14px] text-muted-foreground">Notes here are deleted for good after 30 days.</p>}
          {lockedView ? (
            <>
              <div className="h-[220px] max-w-[360px]">{pcCover}</div>
              <LockScreen key={folder} id={folder!} name={title} hint="This folder is locked." />
            </>
          ) : <CardGrid pinned={pinned} others={others} hiddenId={menu && !menu.at ? menu.note.id : null} onOpen={openCard} onHold={holdCard} selected={selected} q={q} cols="fit" roomy
              instant={instant} lead={{ h: 220, sideH: 56, node: pcCover, side: pcRow }} onDragNotes={dragCard} onContext={contextCard} onTick={tickCard} page={folder} />}
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-b from-transparent to-background" />
        <UndoPill text={undo?.text ?? null} onUndo={() => undo?.run()} wide />
      </main>
      {sheets}
    </div>
  )

  return (
    <div data-home className="no-select fixed inset-0 overflow-hidden bg-background">
      {/* A swipe right anywhere opens the folders (scrolling up and down stays the list's own) */}
      <motion.div style={{ x: push, ...tone }} className="absolute inset-0"
        onPanStart={!drawer && !selected ? panStart : undefined} onPan={!drawer && !selected ? panMove : undefined} onPanEnd={!drawer && !selected ? panEnd : undefined}>
        {/* The cover scrolls with the cards. While the hold menu is open the list can't scroll: the finger that
            opened it may still be moving. */}
        <div ref={list} onScroll={(e) => onListScroll(e.currentTarget.scrollTop)}
          className={cn('absolute inset-0 touch-pan-y overflow-y-auto overscroll-contain px-4 pb-36 [scrollbar-width:none]', menu && 'overflow-hidden')}
          style={{ paddingTop: searching ? 'calc(env(safe-area-inset-top) + 90px)' : 'calc(env(safe-area-inset-top) + 226px)', scrollPaddingTop: 'calc(env(safe-area-inset-top) + 90px)', scrollPaddingBottom: 24 }}>
          <div ref={listInner}>
            {inTrash && <p className="mb-2 px-1 text-[13px] text-muted-foreground">Notes here are deleted for good after 30 days.</p>}
            {lockedView ? <LockScreen key={folder} id={folder!} name={title} hint="This folder is locked." /> : <CardGrid pinned={pinned} others={others} onOpen={openCard} onHold={holdCard} selected={selected} q={q} instant={instant} page={folder} lifted={menu && !menu.at ? menu.note.id : null} />}
          </div>
        </div>

        {/* The top: the cover card, shrinking into the floating bar as the list scrolls (see paintCover),
            and the two keys, which stay put. Over the list, letting touches through to it. */}
        <div ref={coverTop} className="pointer-events-none absolute inset-x-0 z-10" style={{ top: 'env(safe-area-inset-top)' }}>
          <div ref={coverShade} className="absolute inset-x-4 top-2 h-[72px] rounded-[24px] opacity-0 shadow-[0_3px_10px_rgba(0,0,0,.4)]" />
          {/* The card: 16 from the edges, 206 tall, r24 at rest; clipped down to the bar (the same, 72 tall) */}
          <div ref={coverCard} data-cover className="absolute inset-x-0 top-0 h-[214px] overflow-hidden" style={{ background: 'color-mix(in srgb, var(--fc) 22%, var(--background))', clipPath: 'inset(8px 16px 0px 16px round 24px)' }}>
            <div ref={coverIcon} className="pointer-events-none absolute -right-[14px] top-[80px]">
              <CoverIcon aria-hidden className="size-[170px] opacity-15" style={{ color: 'var(--fc)' }} strokeWidth={1.3} />
            </div>
            <div ref={coverName} className="absolute inset-x-[36px] top-[130px] origin-top-left">
              <h1 key={folder ?? 'all'} className="page-in truncate text-[34px] leading-[40px] font-bold tracking-[-0.9px]">
                <bdi ref={coverNameText} className="inline-block max-w-full truncate align-top">{title}</bdi>
              </h1>
              <div ref={coverCount} className="pointer-events-auto mt-0.5 flex h-[22px] w-max items-center text-[14.5px] font-medium"
                style={{ color: 'color-mix(in srgb, var(--fc) 30%, #B8C0CA)', '--muted-foreground': 'color-mix(in srgb, var(--fc) 30%, #B8C0CA)' } as React.CSSProperties}>
                {lockedView ? 'Locked' : `${shownCount} ${shownCount === 1 ? 'note' : 'notes'}`}
                <SyncIcon className="ml-0.5 h-[30px] px-1.5 [&_svg]:size-4" />
                {emptyTrash}
              </div>
            </div>
          </div>
          <div className="relative px-[26px] pt-[18px]">
            <div className={cn('pointer-events-auto relative flex h-[52px] items-center transition-opacity duration-200', selected && 'pointer-events-none opacity-0')}>
              <div className={cn('flex w-full items-center transition-opacity duration-150', searching && 'pointer-events-none opacity-0')}>
                <button type="button" aria-label="Folders" onClick={() => toggle(true)} className="cover-key relative flex size-[52px] shrink-0 items-center justify-center rounded-[16px]">
                  <PanelLeft className="size-[22px]" /><SyncMark />
                </button>
                {!lockedView && (
                  <button type="button" aria-label="Search notes" onClick={openSearch} className="cover-key ml-auto flex size-[52px] shrink-0 items-center justify-center rounded-[16px]">
                    <Search className="size-[22px]" />
                  </button>
                )}
              </div>
              {/* The field grows out of the search key across the top, with Cancel beside it */}
              <div className={cn('absolute inset-0 flex items-center gap-3 transition-[opacity,clip-path] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)]', searching ? 'opacity-100' : 'pointer-events-none opacity-0')}
                style={{ clipPath: searching ? 'inset(0 0 0 0 round 16px)' : 'inset(0 0 0 calc(100% - 52px) round 16px)' }}>
                <div className="cover-key flex h-[52px] min-w-0 flex-1 items-center gap-2.5 rounded-[16px] pr-1 pl-3.5" onClick={() => searchInput.current?.focus({ preventScroll: true })}>
                  <Search className="size-[20px] shrink-0" />
                  <input ref={searchInput} type="text" aria-label="Search" placeholder="Search" dir="auto" enterKeyHint="search" autoComplete="off"
                    tabIndex={searching ? 0 : -1} value={query} onChange={(e) => setQuery(e.target.value)}
                    onBlur={() => { if (!query) endSearch() }} onKeyDown={(e) => { if (e.key === 'Escape') closeSearch() }}
                    className="h-full min-w-0 flex-1 bg-transparent text-[17px] text-foreground caret-primary outline-none placeholder:text-[currentColor]" />
                  {query && (
                    <button type="button" aria-label="Clear search" onPointerDown={(e) => { e.preventDefault(); setQuery('') }} onClick={() => setQuery('')}
                      className="flex size-9 shrink-0 items-center justify-center rounded-xl"><X className="size-[18px]" /></button>
                  )}
                </div>
                <button type="button" aria-label="Cancel search" onClick={closeSearch}
                  className="h-[52px] px-1 text-[17px] font-medium text-primary transition-opacity duration-150 active:opacity-60">Cancel</button>
              </div>
            </div>
            {/* While selecting, the row says how many and how to stop */}
            <AnimatePresence>
              {selected && (
                <motion.div key="sel" className="pointer-events-auto absolute inset-x-[26px] bottom-0 flex h-[52px] items-center"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE}>
                  <button type="button" onClick={() => setSelected(null)} className="relative z-10 h-[52px] pr-2 text-[17px] font-medium text-primary transition-opacity active:opacity-60">Cancel</button>
                  <span className="pointer-events-none absolute inset-x-0 text-center text-[17px] font-semibold tabular-nums">{selected.size} selected</span>
                  <button type="button" onClick={() => setSelected(new Set([...pinned, ...others].map((n) => n.id)))}
                    className="relative z-10 ml-auto h-[52px] pl-2 text-[17px] font-medium text-primary transition-opacity active:opacity-60">All</button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-b from-transparent to-background/85" />
        <button
          ref={pen}
          type="button"
          aria-label="New note"
          data-pen
          onClick={() => pen.current && onNew(pen.current, folder)}
          className="cover-pen absolute right-4 flex size-16 items-center justify-center rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,.2),0_3px_10px_rgba(0,0,0,.18)] transition-[scale] duration-150 active:scale-[0.94]"
          style={{ bottom: 'max(16px, env(safe-area-inset-bottom))', 
            opacity: selected || inTrash || lockedView ? 0 : 1, transform: selected ? 'translateY(16px)' : undefined, pointerEvents: selected || inTrash || lockedView ? 'none' : undefined,
            transition: 'opacity 0.2s, transform 0.3s cubic-bezier(0.32, 0.72, 0, 1), scale 0.15s' }}
        >
          <SquarePen className="size-[27px]" strokeWidth={2} />
        </button>

        {/* Select mode: the bottom turns into the actions */}
        <AnimatePresence>
          {selected && (
            <motion.div key="bar" className="absolute inset-x-4 flex gap-2" style={{ bottom: 'max(16px, env(safe-area-inset-bottom))' }}
              initial={{ opacity: 0, transform: 'translateY(80px)' }} animate={{ opacity: 1, transform: 'translateY(0px)' }} exit={{ opacity: 0, transform: 'translateY(80px)' }}
              transition={{ duration: 0.3, ease: DRAWER_EASE, opacity: { duration: 0.2 } }}>
              {/* The main action (Move to…, or Restore in Trash) as one wide teal button, the rest as keys */}
              {barActions.map(([a, Icon, label]) => {
                const main = a === 'move' || a === 'restore', red = a === 'delete' || a === 'deleteForever'
                return (
                  <button key={a} type="button" onClick={() => bar(a)} aria-label={label} title={label}
                    className={cn('flex h-[58px] items-center justify-center gap-2 rounded-[19px] text-[16px] font-semibold shadow-[0_2px_6px_rgba(0,0,0,.3),0_8px_22px_rgba(0,0,0,.4)] transition-[scale] duration-150 active:scale-[0.96]',
                      main ? 'flex-1 bg-primary text-primary-foreground' : 'w-[58px] shrink-0 bg-[#252c35]', red ? 'text-destructive' : !main && 'text-foreground')}>
                    <Icon className="size-[22px]" strokeWidth={main ? 2.2 : 2} />{main && (a === 'move' ? 'Move to…' : label)}
                  </button>
                )
              })}
            </motion.div>
          )}
        </AnimatePresence>
        <UndoPill text={undo?.text ?? null} onUndo={() => undo?.run()} />
      </motion.div>

      {/* A swipe from the left edge opens the folders */}
      {!drawer && (
        <motion.div className="absolute inset-y-0 left-0 z-10 w-4 touch-pan-y" onPanStart={panStart} onPan={panMove} onPanEnd={panEnd} />
      )}
      <motion.div
        style={{ opacity: dim }}
        className={cn('absolute inset-0 z-20 bg-black touch-pan-y', !drawer && 'pointer-events-none')}
        onPanStart={panStart} onPan={panMove} onPanEnd={panEnd}
        onClick={() => { if (!pan.current?.moved) toggle(false) }}
      />
      <motion.aside
        style={{ x, width, paddingTop: 'calc(env(safe-area-inset-top) + 6px)' }}
        className="absolute inset-y-0 left-0 z-30 flex flex-col bg-background px-4 touch-pan-y"
        onPanStart={panStart} onPan={panMove} onPanEnd={panEnd}
      >
        <motion.div aria-hidden style={{ opacity: seam }} className="pointer-events-none absolute inset-y-0 left-full w-6 border-l border-[var(--seam)] bg-linear-to-r from-black/20 to-transparent" />
        <div className="mt-1 mb-4 flex items-center">
          <h2 className="flex-1 text-[26px] font-bold tracking-[-0.4px]">Folders</h2>
          <button type="button" aria-label="New folder" onClick={() => edit(null)}
            className="flex size-[52px] items-center justify-center rounded-[16px] bg-faint text-icon transition-[scale] duration-150 active:scale-[0.94]">
            <FolderPlus className="size-[22px]" />
          </button>
        </div>
        <div ref={folderList} className="flex min-h-0 flex-col overflow-y-auto rounded-[24px] bg-faint p-1.5 [scrollbar-width:none]">{folderRows}</div>
        {footer}
      </motion.aside>

      {sheets}
    </div>
  )
}
