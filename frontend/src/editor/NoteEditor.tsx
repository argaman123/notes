import { Extension } from '@tiptap/core'
import Highlight from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { motion, useReducedMotion, type PanInfo } from 'motion/react'
import { liveQuery } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { db, type Note } from '@/lib/db'
import { titleAndPreview, withTitle } from '@/lib/note-text'
import { useVisualViewport } from '@/lib/use-visual-viewport'
import { DeskBar, EditorBar } from './FormatBar'
import { DebugOverlay } from '@/lib/DebugOverlay'
import { cn } from '@/lib/utils'
import { sendNow } from '@/lib/sync'
import { openNote } from './remote'
import { closeRoom, setRoom } from './room'
import { Grow, watchCards } from './grow'
import { FolderSheet } from '@/folders/FolderSheet'
import { accents } from '@/folders/FolderTile'
import { MoveSheet } from '@/folders/MoveSheet'
import { moveNote, seenFolders } from '@/lib/folders'
import { primeKeyboard } from '@/lib/keyboard'
import { ListDir } from './list-dir'
import { FOLD, Fold } from './fold'
import { TaskDrag } from './task-drag'
import { TapCaret } from './tap-caret'
import { SearchHit, showHit } from './search-hit'
import { Title, TitledDocument } from './title'
import { canShare, shareNote } from '@/lib/share'
import { useUnlocked } from '@/lib/lock'
import { LockScreen } from '@/lock/LockScreen'

const SAVE_DELAY = 400

const readSavedKeyboard = () => {
  try { return Number(localStorage.getItem('kb')) || 0 } catch { return 0 }
}


/** Redo with nothing left to redo does nothing. (Unhandled, the key fell through to the one without Shift: Undo.) */
const RedoKey = Extension.create({
  name: 'redoKey',
  priority: 1000,
  addKeyboardShortcuts() { return { 'Mod-Shift-z': () => { this.editor.commands.redo(); return true } } },
})

export const extensions = [
  RedoKey,
  StarterKit.configure({ heading: { levels: [1, 2] }, link: false, document: false }),
  TitledDocument,
  Title,
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
  ListDir,
  TaskDrag,
  TapCaret,
  SearchHit,
  Fold,
]

export function NoteEditor({ note, isNew = false, prepareClose, cancelClose, onBack, highlight, pane = false }: {
  note: Note
  /** PC: a window over the dimmed grid, instead of the whole screen. */
  pane?: boolean
  /** Opened from a search: mark where it matched. */
  highlight?: string
  /** Just made with the new-note button: it opens out of that. */
  isNew?: boolean
  /** Before closing: once the note is `saved`, the home screen behind gets ready (its final order, the card in view). */
  prepareClose?: (saved: Promise<unknown>) => Promise<void>
  /** A swipe back that let go short of closing: the home screen goes back to waiting. */
  cancelClose?: () => void
  onBack: () => void
}) {
  const shell = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const vp = useVisualViewport()
  // While the note grows open, or once it's closing, the keyboard's moves don't resize it: that relaid out the
  // whole note on every frame of those animations. Its size catches up once it has settled.
  const closing = useRef(false)
  const opened = useRef(false)
  const [, settle] = useReducer((x: number) => x + 1, 0)
  const view = useRef(vp)
  if (opened.current && !closing.current) view.current = vp
  const lastKeyboard = useRef(readSavedKeyboard())
  if (vp.keyboard > 0 && !vp.moving && vp.keyboard !== lastKeyboard.current) {
    lastKeyboard.current = vp.keyboard
    try { localStorage.setItem('kb', String(vp.keyboard)) } catch { /* ignore */ }
  }


  const scrollerRef = useRef<HTMLDivElement>(null)
  const edge = useRef<HTMLDivElement>(null)

  // ---- auto-save ----
  const pending = useRef<JSONContent | null>(null)
  const edited = useRef(false) // false while the only changes are folds, which don't move the note up
  const timer = useRef(0)
  const [remote] = useState(() => openNote(note))
  const ed = useRef<Editor | null>(null)
  const flush = useCallback((): Promise<unknown> => {
    window.clearTimeout(timer.current)
    const doc = pending.current
    if (!doc) return Promise.resolve()
    pending.current = null
    const { title, preview } = titleAndPreview(doc)
    const at = edited.current ? { updatedAt: Date.now() } : {}
    edited.current = false
    return db.notes.where('id').equals(note.id).modify((row) => {
      if (ed.current) remote.saving(ed.current, row, doc)
      Object.assign(row, { doc, title, preview, ...at, dirty: 1 })
    })
  }, [note.id, remote])

  const editor = useEditor({
    extensions,
    content: withTitle(note.doc),
    autofocus: note.title === '' && note.preview === '' ? 'start' : false,
    editorProps: { attributes: { class: 'note-body', spellcheck: 'true' } },
    onUpdate: ({ editor: e, transaction }) => {
      if (!transaction.getMeta(FOLD)) edited.current = true
      pending.current = e.getJSON()
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, SAVE_DELAY)
    },
  })

  ed.current = editor

  // Changed on another device while it's open here: the text follows (the first look is just the note as it opened)
  useEffect(() => {
    if (!editor) return
    const sub = liveQuery(() => db.notes.get(note.id)).subscribe((row) => {
      if (row && !editor.isDestroyed) remote.changed(editor, row, !!pending.current)
    })
    return () => sub.unsubscribe()
  }, [editor, note.id, remote])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void flush().then(sendNow) }
    document.addEventListener('visibilitychange', onHide)
    const onPageHide = () => { void flush() }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      void flush().then(sendNow)
    }
  }, [flush])

  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ undo: !!e?.can().undo(), focused: !!e?.isFocused }),
  })

  // Phone: room under the text only while the keyboard comes, stays and goes (see room.ts).
  const keyboardUp = vp.keyboard > 0 && !vp.moving, still = !vp.keyboard && !vp.moving
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (pane || !el) return
    if (st.focused) return setRoom(el, keyboardUp ? 'typing' : 'open')
    if (!el.dataset.room) return
    if (!still) return setRoom(el, 'open')
    // The keyboard may only be about to go: iOS reports it a moment after the text lets go.
    let cancel = () => {}
    const t = window.setTimeout(() => { cancel = closeRoom(el) }, 350)
    return () => { window.clearTimeout(t); cancel() }
  }, [st.focused, keyboardUp, still, pane])

  const done = () => {
    void flush()
    ;(editor?.view.dom as HTMLElement | undefined)?.blur()
  }
  // Opening ("Grow"): the card opens up into the page, its title travelling to the top; closing takes it back into the
  // card, wherever that is by then. The new-note button opens the same way. See grow.ts.
  const pageEl = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), header = useRef<HTMLElement>(null), veil = useRef<HTMLDivElement>(null)
  const grow = useRef<Grow | null>(null)
  const empty = () => { const { title, preview } = editor ? titleAndPreview(editor.getJSON()) : note; return !title && !preview }
  const aim = (g: Grow) => {
    const card = document.querySelector<HTMLElement>(`[data-note-card="${note.id}"]`), pen = document.querySelector<HTMLElement>('[data-pen]')
    if (card) g.aim(card)
    else g.aim(isNew && empty() ? pen : null, { round: pen ? parseFloat(getComputedStyle(pen).borderTopLeftRadius) : 0 })
  }
  useLayoutEffect(() => {
    if (!shell.current || !inner.current || !header.current || !veil.current || !pageEl.current) return
    const g = grow.current = new Grow({ shell: shell.current, box: pane ? shell.current : pageEl.current, inner: inner.current, header: header.current, veil: veil.current }, pane)
    const there = () => { opened.current = true; settle(); if (!closing.current) { g.clear(); setSolid(true) } }
    if (reduce) { g.p = 1; there(); return () => { g.clear(); g.showCard() } }
    g.p = 0
    aim(g)
    void g.play(1, pane ? 380 : 440).then((ok) => { if (ok) there() })
    return () => { g.clear(); g.showCard() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, on open

  // Phone: once open, a solid layer covers the home screen, which would otherwise show through below the
  // note (behind the keyboard's translucent bar). It goes again as soon as the note starts closing.
  const solidEl = useRef<HTMLDivElement>(null)
  const setSolid = (on: boolean) => { if (solidEl.current) solidEl.current.style.display = on ? 'block' : 'none' }

  // ---- folder: the chip in the rest bar opens "Move to" ----
  const [folderId, setFolderId] = useState(note.folderId)
  const folder = useLiveQuery(() => (folderId ? db.folders.get(folderId) : undefined), [folderId], folderId ? seenFolders.get(folderId) : undefined)
  const shownFolder = folder && !folder.deleted ? folder : null
  const tone = shownFolder?.color ? accents(shownFolder.color) : undefined
  const [sheet, setSheet] = useState<'move' | 'new' | null>(null)
  const moveTo = (id: string | null) => { setFolderId(id); void moveNote(note.id, id); setSheet(null) }

  // From a search: once the note has grown open, go to the match and mark it for a moment.
  useEffect(() => {
    if (!editor || !highlight) return
    const t = window.setTimeout(() => showHit(editor, highlight), 480)
    return () => window.clearTimeout(t)
  }, [editor]) // eslint-disable-line react-hooks/exhaustive-deps

  // Closing: save, let the home screen settle behind the note (the edited note may move up), and go back into the card.
  const preparing = useRef<Promise<void> | null>(null)
  // Only read, not changed: its card is just where and how it was, so it closes at once (the list catches up after).
  const firstDoc = useRef(editor?.state.doc)
  const same = () => !isNew && folderId === note.folderId && !!editor && !!firstDoc.current?.eq(editor.state.doc)
  const prepare = () => (preparing.current ??= same() ? flush().then(() => {}) : prepareClose?.(flush()) ?? flush().then(() => {}))
  const back = async () => {
    if (closing.current) return
    closing.current = true
    ;(editor?.view.dom as HTMLElement | undefined)?.blur()
    const g = grow.current, glide = pane && !reduce ? watchCards() : null
    if (!same()) await prepare()
    if (!g || reduce) { await prepare(); return onBack() }
    setSolid(false)
    aim(g)
    glide?.() // after measuring: its own card is on the move too
    await g.play(0, pane ? 320 : 380)
    await prepare()
    onBack()
  }

  // Phone: a swipe from the left edge takes the note back into its card, following the finger.
  const swiping = useRef(false)
  const swipeStart = () => {
    const g = grow.current
    if (closing.current || !g || !opened.current) return
    swiping.current = true
    setSolid(false)
    aim(g)
    // The list takes its final order meanwhile; the note then heads for where its card is now.
    void prepare().then(() => { if (swiping.current) aim(g) })
  }
  const swipe = (_: PointerEvent, i: PanInfo) => {
    if (swiping.current) grow.current?.set(1 - Math.min(1, Math.max(0, i.offset.x / window.innerWidth)))
  }
  const swipeEnd = async (_: PointerEvent, i: PanInfo) => {
    const g = grow.current
    if (!swiping.current || !g) return
    swiping.current = false
    const x = i.offset.x, v = i.velocity.x
    if ((x > window.innerWidth / 3 && v > -200) || v > 300) {
      closing.current = true
      ;(editor?.view.dom as HTMLElement | undefined)?.blur()
      await prepare()
      aim(g)
      await g.play(0, Math.max(200, 340 - Math.max(0, v) * 0.1), { settle: true })
      onBack()
    } else {
      await prepare()
      if (closing.current) return
      if (!await g.play(1, 280, { settle: true })) return
      g.clear()
      setSolid(true)
      preparing.current = null
      cancelClose?.()
    }
  }

  // PC: Escape closes the note.
  useEffect(() => {
    if (!pane) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-slot="drawer-popup"]')) back() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }) // eslint-disable-line react-hooks/exhaustive-deps -- back() reads the latest state

  // A locked note shows its lock screen until it's unlocked, and again if the app goes to the background.
  const unlocked = useUnlocked()
  const gated = !!note.locked && !unlocked.has(note.id)
  useEffect(() => { if (gated) { void flush(); editor?.commands.blur() } }, [gated, editor, flush])

  // While typing, the top bar becomes the formatting toolbar; nothing near the keyboard moves.
  const typing = st.focused && editor && !gated

  return (
    <>
      {!pane && <div ref={veil} className="pointer-events-none fixed inset-0 z-30 bg-background" />}
      {!pane && <div ref={solidEl} data-solid className="pointer-events-none fixed inset-0 z-30 bg-linear-to-b from-background from-50% to-surface to-50%" style={{ display: 'none' }} />}
      {pane && <div ref={veil} aria-hidden onClick={back} className="fixed inset-0 z-30 bg-[rgba(6,8,10,.64)]" />}
      <div
        ref={shell}
        data-editor-shell
        className={cn('fixed z-30', pane ? 'inset-x-0 top-[34px] bottom-[34px] mx-auto w-[min(980px,calc(100vw-96px))] overflow-hidden rounded-[22px] bg-[#12161b] [--page:#1b2128] shadow-[0_12px_48px_rgba(0,0,0,.5)]' : 'inset-x-0 top-0 bg-background [--page:var(--card)]')}
        style={pane ? tone : {
          ...tone,
          height: view.current.height, transform: `translate(0px, ${view.current.offsetTop}px)`,
        }}
      >
        <div className="relative flex h-full flex-col">
        {pane ? (
          <header ref={header} className="relative z-20 flex shrink-0 items-center px-4 pt-3.5 pb-2">
            {editor && <DeskBar editor={editor} folder={shownFolder} onFolder={() => setSheet('move')} onClose={back}
              onShare={canShare() && !gated ? () => { void flush(); void shareNote({ ...note, doc: editor.getJSON(), ...titleAndPreview(editor.getJSON()) }) } : undefined} />}
          </header>
        ) : (
        <header ref={header} className="relative z-20 shrink-0 p-2.5" style={{ marginTop: 'env(safe-area-inset-top)' }}>
          {editor && <EditorBar editor={editor} typing={!!typing} onBack={back} onDone={done}
            folder={shownFolder} onFolder={() => setSheet('move')}
            onShare={canShare() && !gated ? () => { void flush(); void shareNote({ ...note, doc: editor.getJSON(), ...titleAndPreview(editor.getJSON()) }) } : undefined} />}
        </header>
        )}

        {/* The page (mix and match, Page A): lighter than the top, with round top corners. Text scrolling up fades out under its edge. */}
        <div ref={pageEl} className={cn('relative flex min-h-0 flex-1 flex-col overflow-clip bg-[var(--page)]', pane ? 'rounded-t-[22px]' : 'rounded-t-[28px]')}>
        <div ref={inner} className="relative flex min-h-0 flex-1 flex-col">
        {gated && <LockScreen id={note.id} name={note.title} />}
        <div ref={edge} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-7 bg-linear-to-b from-[var(--page)] to-transparent opacity-0" />
        <div ref={scrollerRef} onScroll={(e) => { if (edge.current) edge.current.style.opacity = String(Math.min(1, Math.max(0, e.currentTarget.scrollTop / 24))) }}
          className={cn('note-editor min-h-0 flex-1 overflow-y-auto overscroll-contain px-5', !pane && 'pt-3', note.locked && 'anim-rise', gated && 'hidden')}>
          <EditorContent editor={editor} className={cn('note-fill', pane && 'mx-auto max-w-[760px] pt-[22px] pb-5')} />
        </div>
        </div>
        </div>
        </div>
        {!pane && <motion.div className="absolute bottom-0 left-0 z-30 w-4 touch-pan-y" style={{ top: 'calc(env(safe-area-inset-top) + 64px)' }} onMouseDown={(e) => e.preventDefault() /* a mouse dragged from here must not select text */} onPanStart={swipeStart} onPan={swipe} onPanEnd={swipeEnd} />}
      </div>
      <MoveSheet open={sheet === 'move'} current={shownFolder ? folderId : null} onClose={() => setSheet(null)}
        onPick={moveTo} onNew={() => { primeKeyboard(); setSheet('new') }} />
      <FolderSheet open={sheet === 'new'} folder={null} onClose={() => setSheet((x) => (x === 'new' ? null : x))} onSaved={moveTo} />
      <DebugOverlay extra={{ kb: vp.keyboard, moving: vp.moving, focused: st.focused }} />
    </>
  )
}
