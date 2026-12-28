import { CheckSquare, FileDown, FolderInput, Lock, LockOpen, Pin, PinOff, RotateCcw, Share, Trash2, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useRef } from 'react'
import { Sheet, SheetTitle } from '@/folders/Sheet'
import type { Note } from '@/lib/db'
import { EASE } from '@/lib/motion'
import { canShare } from '@/lib/share'
import { cn } from '@/lib/utils'
import { NoteCard } from './CardGrid'

export type MenuAction = 'pin' | 'move' | 'share' | 'pdf' | 'lock' | 'select' | 'delete' | 'restore' | 'deleteForever'
const ITEMS: Record<MenuAction, [LucideIcon, string]> = {
  pin: [Pin, 'Pin'], move: [FolderInput, 'Move to…'], share: [Share, 'Share…'], pdf: [FileDown, 'Save as PDF'], lock: [Lock, 'Lock'],
  select: [CheckSquare, 'Select'], delete: [Trash2, 'Delete'],
  restore: [RotateCcw, 'Restore'], deleteForever: [Trash2, 'Delete now'],
}
const MENU_W = 220, ITEM_H = 46

/**
 * A note's actions. On the phone, holding a card brings up a bottom sheet with the note's title;
 * on the PC, right-click opens a menu at the pointer (or, held by touch, the card lifts with a menu below it).
 * In Trash it offers Restore and Delete now instead.
 */
export function NoteMenu({ target, inTrash, onAction, onClose }: {
  /** `at`: a right-click's position (PC): the menu opens there, without the dim or the lifted card. */
  target: { note: Note; rect: DOMRect; at?: { x: number; y: number } } | null
  inTrash: boolean
  onAction: (a: MenuAction, note: Note) => void
  onClose: () => void
}) {
  const wide = window.innerWidth >= 900
  // The sheet keeps showing its note while it slides away.
  const last = useRef(target)
  if (target) last.current = target
  const hidden = !!last.current?.note.locked // a locked note's text can't leave it (Share, PDF) or show (the card)
  const actions: MenuAction[] = inTrash ? ['restore', 'select', 'deleteForever']
    : ['pin', 'move', ...(canShare() && !hidden ? ['share' as const] : []), ...(wide && !hidden ? ['pdf' as const] : []), 'lock', 'select', 'delete']
  const r = target?.rect, at = target?.at
  const h = actions.length * (at ? 40 : ITEM_H) + 8 + 7
  let top = 0, left = 0, origin = 'center'
  if (at) {
    top = at.y + h > window.innerHeight - 10 ? Math.max(10, at.y - h) : at.y
    left = at.x + MENU_W > window.innerWidth - 10 ? Math.max(10, at.x - MENU_W) : at.x
    origin = `${at.x - left}px ${at.y - top}px`
  } else if (r) {
    const below = r.bottom + 8 + h < window.innerHeight - 20
    top = below ? r.bottom + 8 : Math.max(10, r.top - 8 - h)
    left = Math.min(Math.max(r.left, 10), window.innerWidth - MENU_W - 10)
    origin = `${r.left + r.width / 2 - left}px ${below ? 0 : h}px`
  }

  if (!wide) {
    const t = last.current
    const name = (a: MenuAction) => a === 'pin' && t?.note.pinned ? [PinOff, 'Unpin'] as const : a === 'lock' && t?.note.locked ? [LockOpen, 'Remove lock'] as const : ITEMS[a]
    const red = (a: MenuAction) => a === 'delete' || a === 'deleteForever'
    const row = (a: MenuAction) => {
      const [Icon, label] = name(a)
      return (
        <button key={a} type="button" role="menuitem" onClick={() => t && onAction(a, t.note)}
          className={cn('flex h-[54px] w-full items-center gap-3 px-4 text-[17px] font-medium transition-colors duration-100 active:bg-row-on', red(a) && 'text-destructive')}>
          <Icon className={cn('size-5', !red(a) && 'text-body')} />{label}
        </button>
      )
    }
    const group = 'mx-4 mb-2 overflow-hidden rounded-[20px] bg-faint divide-y divide-border'
    // The main actions as big tiles in one row, then Select, then Delete on its own. Trash keeps rows.
    const quick: MenuAction[] = inTrash ? [] : actions.filter((a) => a === 'pin' || a === 'move' || a === 'share' || a === 'lock')
    const rest = actions.filter((a) => !quick.includes(a) && !red(a))
    return (
      <Sheet open={!!target} onClose={onClose}>
        <SheetTitle className="px-5 pt-1 pb-3 text-[18px] font-semibold">
          <bdi dir="auto" className="block truncate text-start [unicode-bidi:plaintext]">{t?.note.title || 'Note'}</bdi>
        </SheetTitle>
        {quick.length > 0 && (
          <div role="menu" className="mx-4 mb-2 grid gap-2" style={{ gridTemplateColumns: `repeat(${quick.length}, minmax(0, 1fr))` }}>
            {quick.map((a) => {
              const [Icon, label] = name(a)
              return (
                <button key={a} type="button" role="menuitem" onClick={() => t && onAction(a, t.note)}
                  className="flex h-[78px] flex-col items-center justify-center gap-1.5 rounded-[20px] bg-faint text-[13px] font-medium transition-[background-color,scale] duration-150 active:scale-[0.96] active:bg-row-on">
                  <Icon className="size-[23px] text-body" />{label.replace('…', '')}
                </button>
              )
            })}
          </div>
        )}
        <div role="menu" className={group}>{rest.map(row)}</div>
        <div className={group}>{actions.filter(red).map(row)}</div>
      </Sheet>
    )
  }

  return (
    <AnimatePresence>
      {target && (
        <>
          <motion.div key="dim" className="fixed inset-0 z-40 bg-black" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose() }}
            initial={{ opacity: 0 }} animate={{ opacity: at ? 0 : 0.55 }} exit={{ opacity: 0 }} transition={{ duration: at ? 0 : 0.2, ease: EASE }} />
          {/* The held card, lifted above the dim (a copy at the same place; the real one is hidden) */}
          {!at && (
            <motion.div key="card" className="pointer-events-none fixed z-40 rounded-[22px] bg-surface p-3.5 text-start"
              style={{ left: r!.left, top: r!.top, width: r!.width }}
              initial={{ transform: 'scale(0.97)' }} animate={{ transform: 'scale(1.03)' }} exit={{ transform: 'scale(1)' }} transition={{ duration: 0.22, ease: EASE }}>
              <NoteCard note={target.note} hidden={hidden} />
            </motion.div>
          )}
          <motion.div key="menu" role="menu" className="fixed z-50 rounded-[18px] bg-surface-2 p-1"
            style={{ left, top, width: MENU_W, transformOrigin: origin }}
            initial={{ opacity: 0, transform: 'scale(0.92)' }} animate={{ opacity: 1, transform: 'scale(1)' }} exit={{ opacity: 0, transform: 'scale(0.96)' }}
            transition={at ? { duration: 0.12, ease: EASE } : { duration: 0.2, ease: EASE, opacity: { duration: 0.16 } }}>
            {actions.map((a) => {
              const [Icon, label] = a === 'pin' && target.note.pinned ? [PinOff, 'Unpin'] : a === 'lock' && target.note.locked ? [LockOpen, 'Remove lock'] : ITEMS[a]
              const red = a === 'delete' || a === 'deleteForever'
              return (
                <div key={a}>
                  {red && <div className="mx-2.5 my-[3px] h-px bg-border" />}
                  <button type="button" role="menuitem" onClick={() => onAction(a, target.note)}
                    className={cn('flex w-full items-center gap-3 rounded-[14px] px-3 font-medium transition-colors duration-100 active:bg-row-on [@media(hover:hover)]:hover:bg-row-on',
                      at ? 'h-10 text-[14.5px]' : 'h-[46px] text-[16px]', red && 'text-destructive')}>
                    <Icon className={cn('size-[19px]', !red && 'text-body')} />{label}
                  </button>
                </div>
              )
            })}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

/** "Moved to Trash · Undo", for a few seconds after deleting. */
export function UndoPill({ text, onUndo, wide, place }: { text: string | null; onUndo: () => void; wide?: boolean
  /** Where it sits, in place of the default spot. */
  place?: React.CSSProperties }) {
  return (
    <AnimatePresence>
      {text && (
        <motion.div key="undo" role="status"
          className={cn('absolute z-30 flex items-center gap-2.5 rounded-[20px] bg-[#1f252d] pr-[10px] pl-5 text-[16px] shadow-[0_1px_2px_rgba(0,0,0,.2),0_3px_10px_rgba(0,0,0,.18)]', wide ? 'h-[52px]' : 'h-16')}
          // On the phone it sits beside the new-note pen
          style={place ?? (wide ? { bottom: 24, left: 'calc(50% - 200px)', width: 400 } : { bottom: 'max(16px, env(safe-area-inset-bottom))', left: 16, right: 88 })}
          initial={{ opacity: 0, transform: 'translateY(16px)' }} animate={{ opacity: 1, transform: 'translateY(0px)' }} exit={{ opacity: 0, transform: 'translateY(12px)' }}
          transition={{ duration: 0.28, ease: EASE, opacity: { duration: 0.18 } }}>
          {/* A new message replaces the old one in place: a quick crossfade, no second pill */}
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={text} initial={{ opacity: 0, filter: 'blur(2px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, filter: 'blur(2px)' }}
              transition={{ duration: 0.16, ease: EASE }}>{text}</motion.span>
          </AnimatePresence>
          <button type="button" onClick={onUndo} className="ml-auto h-11 rounded-[13px] bg-primary px-3.5 font-semibold text-primary-foreground transition-[scale] active:scale-[0.96]">Undo</button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
