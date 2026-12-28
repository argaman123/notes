import { Check, Ellipsis, Lock, Pin } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { firstStrongDir } from '@/lib/bidi'
import type { Note } from '@/lib/db'
import { EASE } from '@/lib/motion'
import { cardLines } from '@/lib/note-text'
import { daysLeft } from '@/lib/notes'
import { matchLine, ranges } from '@/lib/search'
import { cn } from '@/lib/utils'

const GAP = 10
/** The Pinned / Others labels' height, fixed so a label that just appeared is placed right away (not a frame later). */
const LABEL_H = 38

/** "09:41" today, "Yesterday", a weekday within the week, else "22/10". */
export function when(t: number) {
  const d = new Date(t), now = new Date()
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 864e5)
  if (days === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  if (days === 1) return 'Yesterday'
  if (days < 7) return d.toLocaleDateString('en', { weekday: 'short' })
  return `${d.getDate()}/${d.getMonth() + 1}`
}

/** `text` with the words of `q` marked. */
export function Marked({ text, q }: { text: string; q?: string }) {
  if (!q) return <>{text}</>
  const out: React.ReactNode[] = []
  let at = 0
  for (const [from, to] of ranges(text, q)) {
    out.push(text.slice(at, from), <mark key={from} className="rounded bg-soft px-0.5 text-foreground">{text.slice(from, to)}</mark>)
    at = to
  }
  out.push(text.slice(at))
  return <>{out}</>
}

/**
 * A card's contents. `tick` leaves room for the select tick at the end of the title's own direction.
 * While searching (`q`), a match inside the note shows as that one line, marked.
 */
export const NoteCard = memo(function NoteCard({ note, tick, q, hidden, roomy }: { note: Note; tick?: boolean; q?: string
  /** PC: bigger text, and a pinned note shows a pin by its time (there are no Pinned / Others labels). */
  roomy?: boolean
  /** A locked note: the title with a lock, and grey bars for the text, even while it's open. */
  hidden?: boolean }) {
  const { title, lines: all } = useMemo(() => cardLines(note.doc), [note.doc])
  const hit = q && !hidden ? matchLine(note, q) : null
  const lines = hidden ? [] : hit ? [{ kind: 'text' as const, text: hit }] : all
  return (
    <>
      {(title || hidden) && (
        <div data-card-title dir="auto" className={cn('flex items-start gap-1.5 font-semibold text-foreground', roomy ? 'mb-2 text-[17px] leading-[1.3] tracking-[-0.15px]' : 'mb-1.5 text-[15.5px]', tick && !roomy && 'pr-7')}>
          <span className="line-clamp-2 [unicode-bidi:plaintext]"><Marked text={title} q={q} /></span>
          {hidden && <Lock className="mt-[3px] size-[14px] shrink-0 text-muted-foreground" strokeWidth={2.4} />}
        </div>
      )}
      {hidden && <div className="mt-2 flex flex-col gap-[7px]">{['90%', '70%', '80%'].map((w) => <i key={w} className="block h-2 rounded-[4px] bg-secondary" style={{ width: w }} />)}</div>}
      {lines.map((l, i) => l.kind === 'text' ? (
        <div key={i} dir="auto" className={cn('text-body [unicode-bidi:plaintext]', roomy ? 'line-clamp-4 text-[15px] leading-[1.5]' : 'line-clamp-3 text-[13.5px] leading-[1.42]')}><Marked text={l.text} q={q} /></div>
      ) : (
        <div key={i} dir={l.dir ?? firstStrongDir(l.text) ?? 'ltr'} className={cn('flex items-center text-body', roomy ? 'gap-2.5 text-[15px] leading-[1.65]' : 'gap-2 text-[13.5px] leading-normal')}>
          {l.kind === 'task'
            ? <i className={cn('shrink-0', roomy ? 'size-4 rounded-[6px]' : 'size-3.5 rounded-[5px]', l.checked ? 'bg-primary' : 'bg-[var(--checkbox)]')} />
            : <span className="w-3.5 shrink-0 text-center text-muted-foreground">{l.mark}</span>}
          <span dir="auto" className={cn('min-w-0 truncate [unicode-bidi:plaintext]', l.kind === 'task' && l.checked && 'text-muted-foreground')}>{l.text}</span>
        </div>
      ))}
      {/* The date sits on the title's side */}
      <div dir={endsLeft(note) ? 'rtl' : 'ltr'} className={cn('flex items-center gap-1.5 text-muted-foreground', roomy ? 'mt-3 text-[12.5px]' : 'mt-[9px] text-[11.5px]')}>
        {roomy && note.pinned && !note.trashedAt && <Pin className="size-[13px] fill-primary text-primary" strokeWidth={2.2} />}
        <bdi dir="ltr">{note.trashedAt ? `${daysLeft(note.trashedAt)} days left` : when(note.updatedAt)}</bdi>
      </div>
    </>
  )
})

/** The card's top line ends on the left (it's in Hebrew), so the left corner is the empty one. */
const endsLeft = (n: Note) => { const { title, lines } = cardLines(n.doc); return firstStrongDir(title || lines[0]?.text || '') === 'rtl' }

type Item = { key: string; label?: string; note?: Note }

/**
 * Two columns of cards, Pinned then Others. Each card goes into the shorter column, so the columns
 * stay even and a gap left by a deleted card closes up. The grid places every card itself and moves
 * it only by transform, so when the list changes (search, folder, an edited note moving up) each card
 * glides to its new place.
 */
const HOLD_MS = 450
const PRESS_MS = 90

function CardGridView({ pinned, others, hiddenId, onOpen, onHold, selected, q, cols = 2, onDragNotes, onContext, onTick, instant, lifted, roomy, lead, page }: {
  pinned: Note[]; others: Note[]; hiddenId?: string | null
  /** Which folder (or Trash) this is: another one replaces the cards at once. */
  page?: string | null
  /** Changes jump into place instead of gliding (a note is closing over the grid and needs its card's final spot). */
  instant?: boolean
  onOpen: (note: Note, el: HTMLElement, e: React.MouseEvent) => void
  /** Columns: two on the phone; on the PC as many as fit (`'fit'`). */
  cols?: number | 'fit'
  /** PC: a card is dragged (towards a sidebar folder). */
  onDragNotes?: (note: Note, e: React.DragEvent<HTMLButtonElement>) => void
  /** PC: right-click (the menu opens at the pointer). */
  onContext?: (note: Note, e: React.MouseEvent) => void
  /** PC: the select tick shows on hover; clicking it selects (Shift: a range). */
  onTick?: (note: Note, e: React.MouseEvent) => void
  /** Holding a card (the menu). */
  onHold: (note: Note, el: HTMLElement) => void
  /** The card whose hold menu is open: it stays lifted until the menu closes. */
  lifted?: string | null
  /** PC: bigger cards, about 320 wide, 16 apart. */
  roomy?: boolean
  /** PC: the folder's cover as the first card (`h` tall, one column wide) with `side` beside its top across the other
   *  columns (`sideH` tall). The notes follow with no Pinned / Others labels, pinned first. */
  lead?: { h: number; sideH: number; node: React.ReactNode; side: React.ReactNode }
  /** While selecting: the selected ids (ticks show on every card). */
  selected: Set<string> | null
  /** The search, to show where each card matched. */
  q?: string
}) {
  // Holding: a still finger for a moment. Moving (scrolling) cancels it; the tap after a hold is dropped.
  const hold = useRef<{ t: number; x: number; y: number; fired: boolean } | null>(null)
  const pressing = useRef(false) // a finger is down on a card
  const touching = useRef(false) // a touch that started on the grid is still down
  // The card lifts only once the finger has stayed still a moment, so starting a scroll never moves it
  // (CSS :active would, the instant the finger lands). A mouse doesn't lift it.
  const press = useRef<{ t: number; el: HTMLElement } | null>(null)
  const setDown = (el: HTMLElement) => {
    delete el.dataset.pressed
    window.setTimeout(() => { if (el.dataset.pressed === undefined) delete el.dataset.touch }, 350) // once it has set down
  }
  // A card held long enough to open its menu stays up after the finger lifts, and sets down when the menu closes.
  const held = useRef<HTMLElement | null>(null)
  const release = () => {
    const p = press.current
    if (!p) return
    clearTimeout(p.t)
    press.current = null
    if (hold.current?.fired) { p.el.dataset.pressed = ''; held.current = p.el; return }
    setDown(p.el)
  }
  useEffect(() => {
    if (lifted || !held.current) return
    setDown(held.current); held.current = null
  }, [lifted])
  const holdProps = (note: Note) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      release()
      // A mouse right-clicks instead: no lift, no hold (and a new press forgets an old hold).
      if (e.pointerType === 'mouse') { hold.current = null; pressing.current = false; return }
      const target = e.currentTarget
      target.dataset.touch = ''
      press.current = { el: target, t: window.setTimeout(() => { target.dataset.pressed = '' }, PRESS_MS) }
      pressing.current = true
      const el = e.currentTarget, h = { t: 0, x: e.clientX, y: e.clientY, fired: false }
            h.t = window.setTimeout(() => { h.fired = true; onHold(note, el.parentElement ?? el) }, HOLD_MS)
      hold.current = h
    },
    onPointerMove: (e: React.PointerEvent) => {
      const h = hold.current
      if (h && !h.fired && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) { clearTimeout(h.t); hold.current = null; release() }
    },
    onPointerUp: () => { pressing.current = false; release(); if (hold.current && !hold.current.fired) clearTimeout(hold.current.t) },
    onPointerCancel: () => { pressing.current = false; release(); if (hold.current) clearTimeout(hold.current.t); hold.current = null },
    onPointerLeave: release,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); onContext?.(note, e) },
  })
  const box = useRef<HTMLDivElement>(null)
  // Once a hold has opened the menu, the finger still on the card must not scroll the list.
  useEffect(() => {
    const el = box.current
    if (!el) return
    // Keyed to the touch itself, not the pointer: iOS can cancel the pointer (pointercancel) while the finger stays down.
    const still = (e: TouchEvent) => { if (touching.current && hold.current?.fired && e.cancelable) e.preventDefault() }
    const down = () => { touching.current = true }
    const up = () => { pressing.current = false; touching.current = false }
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', still, { passive: false })
    window.addEventListener('touchend', up)
    window.addEventListener('touchcancel', up)
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', still); window.removeEventListener('touchend', up); window.removeEventListener('touchcancel', up) }
  }, [])
  const [width, setWidth] = useState(0)
  const heights = useRef(new Map<string, number>())
  const [, remeasured] = useReducer((x: number) => x + 1, 0)
  const ro = useMemo(() => new ResizeObserver((entries) => {
    let changed = false
    for (const e of entries) {
      const el = e.target as HTMLElement, h = el.offsetHeight
      if (heights.current.get(el.dataset.key!) !== h) { heights.current.set(el.dataset.key!, h); changed = true }
    }
    if (changed) remeasured()
  }), [])
  // A card that has just mounted is measured right away, and the grid lays out again before anything is
  // painted, so no card ever glides from a place worked out without it. The new card itself appears in its
  // spot (fading and settling in, a little after the one before it) rather than flying there.
  const fresh = useRef(new Map<string, number>()) // placed at once (only for the frame it appears in)
  const arriving = useRef(new Map<string, number>()) // still settling in
  const measuredNew = useRef(false)
  // Another folder (or Trash): its cards are simply there, in place, and the page fades in as one. Nothing glides,
  // settles in card by card, or keeps the last folder's height.
  const lastPage = useRef(page), turning = useRef(false), turned = useRef(0)
  if (lastPage.current !== page) { lastPage.current = page; turning.current = true }
  useEffect(() => {
    if (!turning.current) return
    setFloor(0)
    turned.current = window.setTimeout(() => { turning.current = false }, 150)
    return () => window.clearTimeout(turned.current)
  }, [page])
  const adopt = (el: HTMLElement, key: string) => {
    if (heights.current.has(key) || key.startsWith('label-')) return
    heights.current.set(key, el.offsetHeight)
    const i = arriving.current.size
    fresh.current.set(key, i)
    if (!turning.current) arriving.current.set(key, i)
    window.setTimeout(() => fresh.current.delete(key), 120)
    window.setTimeout(() => arriving.current.delete(key), 800)
    measuredNew.current = true
  }
  useLayoutEffect(() => { if (measuredNew.current) { measuredNew.current = false; remeasured() } })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const r = new ResizeObserver(() => setWidth(el.clientWidth))
    r.observe(el)
    return () => r.disconnect()
  }, [])

  const items: Item[] = lead ? [...pinned, ...others].map((n) => ({ key: n.id, note: n })) : [
    ...(pinned.length ? [{ key: 'label-pinned', label: 'Pinned' }] : []),
    ...pinned.map((n) => ({ key: n.id, note: n })),
    ...(pinned.length && others.length ? [{ key: 'label-others', label: 'Others' }] : []),
    ...others.map((n) => ({ key: n.id, note: n })),
  ]

  // Layout: a label spans all columns; cards go round the columns in order.
  const gap = roomy ? 16 : GAP
  const n = cols === 'fit' ? Math.max(roomy ? 3 : 2, Math.min(6, Math.round((width + gap) / ((roomy ? 320 : 250) + gap)))) : cols
  const colW = (width - gap * (n - 1)) / n
  const pos = new Map<string, { x: number; y: number; w: number }>()
  let y = 0
  const labelH = LABEL_H
  const h = (k: string) => (k.startsWith('label-') ? labelH : heights.current.get(k) ?? 0)
  const section = (label: string | null, list: Note[], start?: number[]) => {
    if (!list.length) return
    if (label) { pos.set(label, { x: 0, y, w: width }); y += h(label) }
    const col = start ?? Array.from({ length: n }, () => y)
    for (const note of list) {
      const c = col.indexOf(Math.min(...col))
      pos.set(note.id, { x: c * (colW + gap), y: col[c], w: colW }); col[c] += h(note.id) + gap
    }
    y = Math.max(...col)
  }
  if (lead) {
    y = lead.h
    section(null, [...pinned, ...others], Array.from({ length: n }, (_, i) => (i ? lead.sideH : lead.h) + gap))
  } else {
    section(pinned.length ? 'label-pinned' : null, pinned)
    section(pinned.length && others.length ? 'label-others' : null, others)
  }
  const ready = width > 0 && items.every((i) => i.label || heights.current.has(i.key))

  // Nothing animates until the first full layout is known; after that every change glides.
  const [settled, setSettled] = useState(false)
  useEffect(() => { if (ready && !settled) requestAnimationFrame(() => setSettled(true)) }, [ready, settled])
  const move = settled && !instant ? { duration: 0.34, ease: EASE, opacity: { duration: 0.2, ease: EASE } } : { duration: 0 }
  const enter = (k: string) => {
    if (turning.current) return { duration: 0 }
    if (!fresh.current.has(k) || !settled || instant) return move
    return { duration: 0 }
  }
  // When the list gets shorter, its height follows once the cards have glided up, so the scroll never jumps.
  // (The timer hangs on the floor itself: a card measured meanwhile changes `y`, and must not leave the floor behind.)
  const [floor, setFloor] = useState(0)
  const lastY = useRef(0)
  useEffect(() => {
    const prev = lastY.current
    lastY.current = y
    if (settled && !instant && !turning.current && y < prev) setFloor((f) => Math.max(f, prev))
  }, [y, settled, instant])
  useEffect(() => {
    if (!floor) return
    const t = window.setTimeout(() => setFloor(0), 380)
    return () => window.clearTimeout(t)
  }, [floor])
  const at = (k: string, s = 1) => { const p = pos.get(k) ?? { x: 0, y: 0 }; return `translate(${p.x}px, ${p.y}px) scale(${s})` }

  return (
    <div ref={box} className="relative" style={{ height: Math.max(y, floor), opacity: ready || settled ? 1 : 0 }}>
      {lead && width > 0 && (
        <>
          <div className="absolute top-0 left-0" style={{ width: colW, height: lead.h }}>{lead.node}</div>
          <div className="absolute top-0" style={{ left: colW + gap, right: 0, height: lead.sideH }}>{lead.side}</div>
        </>
      )}
      <div key={page ?? 'all'} className="page-in">
      <AnimatePresence initial={false}>
        {items.map((it) => (
          <motion.div
            key={it.key}
            data-key={it.key}
            data-note-card={it.note?.id}
            data-fold-id={it.note?.id}
            ref={(el) => { if (!el) return; adopt(el, it.key); ro.observe(el); return () => { ro.unobserve(el); heights.current.delete(it.key) } }}
            // A card that mounts after the first layout is placed without Motion (its first spot may be worked out
            // before it's measured); it fades and settles in by CSS (data-fresh) instead.
            initial={settled && !instant && !heights.current.has(it.key) && !it.label ? false : { opacity: 0, transform: at(it.key, 0.96) }}
            animate={{ opacity: 1, transform: at(it.key) }}
            exit={{ opacity: 0, transform: at(it.key, 0.94), transition: { duration: 0.16, ease: EASE } }}
            transition={enter(it.key)}
            data-fresh={settled && !instant && arriving.current.has(it.key) ? '' : undefined}
            className="group/card absolute top-0 left-0"
            style={{ width: it.label ? width : colW, visibility: it.note && it.note.id === hiddenId ? 'hidden' : undefined, '--d': `${Math.min(arriving.current.get(it.key) ?? 0, 6) * 35}ms` } as React.CSSProperties}
          >
            {it.label ? (
              <div className={cn('flex items-end gap-1.5 pl-1 font-semibold text-muted-foreground', 'pb-2.5 text-[13px]')} style={{ height: labelH }}>
                {it.key === 'label-pinned' && <Pin className={"mb-px size-[15px] fill-primary text-primary"} strokeWidth={2.2} />}{it.label}
              </div>
            ) : (
              <button
                  type="button"
                  {...holdProps(it.note!)}
                  onClick={(e) => { if (hold.current?.fired) { hold.current = null; return } onOpen(it.note!, e.currentTarget, e) }}
                  draggable={!!onDragNotes}
                  onDragStart={onDragNotes && ((e) => { if (hold.current) clearTimeout(hold.current.t); onDragNotes(it.note!, e) })}
                  aria-pressed={selected ? selected.has(it.note!.id) : undefined}
                  className={cn(roomy ? 'card-desk px-[18px] pt-4 pb-3.5' : 'p-3.5', 'card-press group relative block w-full cursor-pointer rounded-[22px] text-start shadow-soft select-none [-webkit-touch-callout:none] [touch-action:manipulation]',
                    selected?.has(it.note!.id) ? 'bg-sel' : 'bg-surface [@media(hover:hover)_and_(pointer:fine)]:group-hover/card:bg-[#1c2229]')}
                >
                <NoteCard note={it.note!} tick={!!selected || !!onTick} q={q} hidden={!!it.note!.locked} roomy={roomy} />
                {/* PC: the card's own colour under the controls, so a long title fades out beneath them instead of moving */}
                {roomy && <i aria-hidden className={cn('pointer-events-none absolute top-2 h-9 w-[104px] transition-opacity duration-150', endsLeft(it.note!) ? 'left-1.5 bg-linear-to-l' : 'right-1.5 bg-linear-to-r', 'from-transparent to-35%',
                  selected?.has(it.note!.id) ? 'to-sel' : 'to-[#1c2229]', selected ? 'w-[64px] opacity-100' : 'opacity-0 group-hover/card:opacity-100', selected && !selected.has(it.note!.id) && 'to-surface group-hover/card:to-[#1c2229]')} />}
                {/* The select tick: top right on the phone; on the PC on the side where the title ends */}
                <span role={onTick ? 'checkbox' : undefined} aria-checked={onTick ? !!selected?.has(it.note!.id) : undefined} aria-label={onTick ? 'Select' : undefined}
                  title={onTick ? 'Select' : undefined}
                  onClick={onTick && ((e) => { e.stopPropagation(); onTick(it.note!, e) })}
                  className={cn('absolute top-3 flex size-[22px] items-center justify-center rounded-[7px] transition-[opacity,scale,background-color,color] duration-200',
                  roomy && endsLeft(it.note!) ? 'left-3' : 'right-3',
                  selected ? 'opacity-100' : onTick ? 'cursor-pointer opacity-0 group-hover/card:opacity-100 hover:bg-[#46515d] hover:text-foreground' : 'scale-90 opacity-0',
                  selected?.has(it.note!.id) ? 'bg-primary text-primary-foreground' : roomy ? 'bg-[#35404b] text-icon' : 'bg-surface-2 text-primary-foreground')}>
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
              </button>
            )}
            {/* PC: the note's menu, from a button that shows on hover (the same menu as right-click) */}
            {roomy && onContext && it.note && !selected && (
              <button type="button" aria-label="More" title="More" onClick={(e) => onContext(it.note!, e)}
                className={cn('absolute top-[7px] flex size-8 items-center justify-center rounded-[10px] text-icon opacity-0 transition-[opacity,background-color] duration-150 group-hover/card:opacity-100 focus-visible:opacity-100 hover:bg-row-on', endsLeft(it.note) ? 'left-[38px]' : 'right-[38px]')}>
                <Ellipsis className="size-[18px]" />
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
      </div>
      {/* Nothing to show: a quiet word, a moment late so it doesn't flash between keystrokes */}
      {!items.length && settled && (lead ? (
        <p key={q ? 'q' : 'none'} className="anim-empty absolute flex items-center justify-center text-[15.5px] text-muted-foreground"
          style={{ left: colW + gap, right: 0, top: lead.sideH + gap, height: lead.h - lead.sideH - gap }}>{q ? 'No matches' : 'No notes'}</p>
      ) : (
        <p key={q ? 'q' : 'none'} className="anim-empty pt-16 text-center text-[15px] text-muted-foreground">{q ? 'No matches' : 'No notes'}</p>
      ))}
    </div>
  )
}

type GridProps = Parameters<typeof CardGridView>[0]
const sameList = (a: Note[], b: Note[]) => a === b || (a.length === b.length && a.every((n, i) => n === b[i]))
/**
 * The grid only redraws when what it shows changes. While a note is open the home screen keeps its list (the same
 * note objects), so opening or creating a note no longer redraws every card under the opening animation. The
 * callbacks must be stable (Home passes them through `useStable`).
 */
export const CardGrid = memo(CardGridView, (a: GridProps, b: GridProps) =>
  sameList(a.pinned, b.pinned) && sameList(a.others, b.others) && a.hiddenId === b.hiddenId && a.selected === b.selected && a.q === b.q && a.page === b.page
  && a.cols === b.cols && a.roomy === b.roomy && a.lead === b.lead && a.lifted === b.lifted && a.instant === b.instant && a.onOpen === b.onOpen && a.onHold === b.onHold && a.onDragNotes === b.onDragNotes
  && a.onContext === b.onContext && a.onTick === b.onTick)
