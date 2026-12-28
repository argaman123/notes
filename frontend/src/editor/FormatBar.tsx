import type { Editor } from '@tiptap/react'
import { useEditorState } from '@tiptap/react'
import {
  ArrowLeftRight, Bold, Check, ChevronDown, ChevronLeft, Heading1, Heading2, Highlighter, Italic, List, ListChecks, ListOrdered, Pilcrow, Redo2, Share,
  Strikethrough, Type, Underline, Undo2, X, type LucideIcon,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { iconOf } from '@/folders/FolderTile'
import { keepFocus } from '@/lib/keep-focus'
import { EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'
import { findListAt } from './list-dir'

function useFormatState(editor: Editor) {
  return useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const list = findListAt(e.state.doc, e.state.selection.from)
      return {
        h1: e.isActive('heading', { level: 1 }),
        h2: e.isActive('heading', { level: 2 }),
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        mark: e.isActive('highlight'),
        task: e.isActive('taskList'),
        bullet: e.isActive('bulletList'),
        ordered: e.isActive('orderedList'),
        listDir: (list?.node.attrs.dir as 'rtl' | 'ltr' | null) ?? null,
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
      }
    },
  })
}

/** The note's folder, as the rest bar shows it. */
export type BarFolder = { name: string; icon: string; color: string | null } | null
/** Always names where the note lives: its folder, or Notes when it's in none. */
const FolderLabel = ({ folder }: { folder: BarFolder }) => {
  const Icon = iconOf(folder ? folder.icon : 'all')
  return (
    <span className="flex shrink-0 items-center gap-1.5 px-2.5">
      <Icon className="size-[17px] shrink-0" style={folder?.color ? { color: folder.color } : undefined} />
      {/* As long as it can be while the two bubbles stay well apart */}
      <bdi className="max-w-[min(200px,calc(100vw-262px))] truncate">{folder ? folder.name : 'Notes'}</bdi>
    </span>
  )
}

/** An active tool, in the note's folder colour. */
const ON = 'bg-[color-mix(in_srgb,var(--primary)_30%,var(--background))] text-[color-mix(in_srgb,var(--primary)_25%,#fff)]'
const ic = (Icon: LucideIcon, bold = false) => <Icon className="size-[19px]" strokeWidth={bold ? 3.2 : 2.2} />
/** Props that take a hidden control out of reach. */
const away = (hidden: boolean) => hidden ? { tabIndex: -1, 'aria-hidden': true, inert: true } : {}

/** A tool. `piece`: the tool is a whole piece of the bar by itself (T and the lists), so its fill is the piece's. */
function Tool({ label, on, open, piece, disabled, hidden, onPress, className, style, children, ref }: {
  label: string; on?: boolean; open?: boolean; piece?: boolean; disabled?: boolean; hidden: boolean
  onPress: () => void; className?: string; style?: CSSProperties; children: ReactNode; ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button ref={ref} type="button" aria-label={label} title={label} aria-pressed={on} disabled={disabled} {...away(hidden)} {...keepFocus(onPress)}
      style={style}
      className={cn(
        'nb-tool flex shrink-0 items-center justify-center text-foreground disabled:*:opacity-30',
        piece ? 'h-[46px] rounded-[14px]' : 'h-9 rounded-[10px]',
        open && 'bg-row-on', on && ON, className,
      )}>
      {children}
    </button>
  )
}

type Open = 'style' | 'list' | null
type Span = readonly [number, number]

/**
 * The editor's top bar. At rest: [‹ | folder] and [share | ↶ ↷]. While typing, four pieces:
 * [T] [B I U S ✎] [lists] [↶ ✓]. The pieces are the rest bubbles splitting: the left bubble becomes T and the
 * styles grow out of it, the right one splits into the lists and [↶ ✓]. Only the pieces' outlines move; the
 * buttons stay where they are and fade in or out, and Undo is one button that never moves. Every tool is one
 * cell wide. T and the lists open a small menu under them.
 */
export function EditorBar({ editor, typing, onBack, onDone, folder, onFolder, onShare }: {
  editor: Editor; typing: boolean; onBack: () => void; onDone: () => void
  /** The note's folder chip at rest; tapping it moves the note. */
  folder: BarFolder; onFolder: () => void
  onShare?: () => void
}) {
  const s = useFormatState(editor)
  const c = () => editor.chain()
  const box = useRef<HTMLDivElement>(null)
  const leftRow = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(0)
  const [leftW, setLeftW] = useState(0)
  const [ready, setReady] = useState(false)
  const [open, setOpen] = useState<Open>(null)

  useLayoutEffect(() => {
    const el = box.current, row = leftRow.current
    if (!el || !row) return
    const measure = () => { setW(el.clientWidth); setLeftW(Math.ceil(row.getBoundingClientRect().width)) }
    measure()
    void document.fonts.ready.then(measure)
    const ro = new ResizeObserver(measure)
    ro.observe(el); ro.observe(row)
    // Outlines start where they belong; they only glide once the bar has its size.
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => setReady(true)) })
    return () => { ro.disconnect(); cancelAnimationFrame(raf) }
  }, [])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(null)
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close() }
    editor.on('update', close)
    editor.on('selectionUpdate', close)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      editor.off('update', close)
      editor.off('selectionUpdate', close)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [open, editor])
  if (!typing && open) setOpen(null)

  // Geometry: one cell per tool, filling the bar exactly (A: 9 cells, 4 gaps of 4, pieces padded 3).
  const cw = Math.min(40, Math.max(26, (W - 48) / 9))
  const restRight = onShare ? 3 * cw + 12 : 2 * cw + 6
  const fmtL = cw + 10, fmtR = W - 3 * cw - 20
  const listL = W - 3 * cw - 16, udL = W - 2 * cw - 6
  const pieces: Span[] = typing
    ? [[0, cw + 6], [fmtL, fmtR], [listL, udL - 4], [udL, W]]
    : [[0, leftW], [0, leftW], [W - restRight, W], [W - restRight, W]]

  const rest = !typing, t = typing
  const toggle = (g: Exclude<Open, null>) => setOpen((o) => (o === g ? null : g))
  const pick = (run: () => unknown) => { run(); setOpen(null) }
  const inHeading = s.h1 || s.h2
  const listType = s.task ? 'task' : s.bullet ? 'bullet' : s.ordered ? 'ordered' : null
  const ListIcon = listType === 'bullet' ? List : listType === 'ordered' ? ListOrdered : ListChecks
  // Like the lists button, T shows what the line is: Title, Heading, or plain T for body text
  const StyleIcon = s.h1 ? Heading1 : s.h2 ? Heading2 : Type
  const cell = { width: cw }
  const v = (i: number, x: CSSProperties = {}) => ({ ...x, '--i': i }) as CSSProperties

  const styles = [
    { label: 'Bold', on: s.bold && !inHeading, run: () => c().toggleBold().run(), icon: ic(Bold, true) },
    { label: 'Italic', on: s.italic, run: () => c().toggleItalic().run(), icon: ic(Italic) },
    { label: 'Underline', on: s.underline, run: () => c().toggleUnderline().run(), icon: ic(Underline) },
    { label: 'Strikethrough', on: s.strike, run: () => c().toggleStrike().run(), icon: ic(Strikethrough) },
    { label: 'Marker', on: s.mark, run: () => c().toggleHighlight().run(), icon: ic(Highlighter) },
  ]

  const item = (key: string, Icon: LucideIcon, label: ReactNode, on: boolean, run: () => unknown, disabled = false) => (
    <button key={key} type="button" role="menuitem" disabled={disabled} {...keepFocus(() => !disabled && pick(run))}
      className={cn('flex h-11 w-full items-center gap-3 rounded-[11px] px-3 text-start text-[15.5px] font-medium text-foreground transition-[scale,background-color] duration-150 ease-out active:scale-[0.97] disabled:opacity-35',
        on && ON)}>
      <Icon className={cn('size-[19px] shrink-0', !on && 'text-body')} strokeWidth={2.1} />{label}
    </button>
  )
  const side = open === 'list' ? 'right' : 'left'
  const menuPos = open === 'list' ? { right: W - (udL - 4) } : { left: 0 }

  return (
    <div ref={box} className={cn('note-bar relative h-[46px] w-full', typing && 'typing', ready && 'ready')}>
      {/* Each outline is three parts that only move by transform (two rounded caps and a stretched middle), so the
          split runs on the compositor and stays smooth while iOS is busy opening the keyboard. */}
      {W > 0 && pieces.map(([a, b], i) => {
        const w = Math.max(28, b - a)
        return (
          <div key={i} className="nb-piece" aria-hidden>
            <i className="nb-cap l" style={{ transform: `translateX(${a}px)` }} />
            <i className="nb-mid" style={{ transform: `translateX(${a + 13}px) scaleX(${w - 26})` }} />
            <i className="nb-cap r" style={{ transform: `translateX(${a + w - 14}px)` }} />
          </div>
        )
      })}

      {/* At rest */}
      <div ref={leftRow} className="nb-c nb-rest absolute top-0 left-0 flex h-[46px] items-center px-[3px]" {...away(t)}>
        <button type="button" onClick={onBack} aria-label="Back to notes"
          className="nb-tool flex h-10 items-center rounded-[11px] px-[7px] text-foreground">
          <ChevronLeft className="size-[22px]" strokeWidth={2.4} />
        </button>
        <span className="nb-dv mx-[2px]" />
        <button type="button" onClick={onFolder} aria-label={folder ? `Folder: ${folder.name}` : 'Move to folder'}
          className="nb-tool flex h-10 items-center rounded-[11px] text-[15px] font-medium text-body">
          <FolderLabel folder={folder} />
        </button>
      </div>
      {onShare && (
        <Tool label="Share" hidden={t} onPress={onShare} className="nb-c nb-rest absolute top-[5px]" style={{ ...cell, right: 9 + 2 * cw }}>
          <Share className="size-[19px]" strokeWidth={2.2} />
        </Tool>
      )}
      {onShare && <span className="nb-c nb-rest nb-dv absolute top-[14px]" style={{ right: 6 + 2 * cw - 0.5 }} />}
      <span className="nb-c nb-rest nb-dv absolute top-[14px]" style={{ right: 3 + cw - 0.5 }} />
      <Tool label="Redo" hidden={t} disabled={!s.canRedo} onPress={() => editor.commands.redo()} className="nb-c nb-rest absolute top-[5px]" style={{ ...cell, right: 3 }}>
        <Redo2 className="size-[19px]" strokeWidth={2.2} />
      </Tool>

      {/* While typing */}
      <Tool piece label="Text style" hidden={rest} open={open === 'style'} on={inHeading && open !== 'style'} onPress={() => toggle('style')}
        className="nb-c nb-typ absolute top-0 left-0" style={v(0, { width: cw + 6 })}>{ic(StyleIcon)}</Tool>
      <div className="pointer-events-none absolute top-0 flex h-[46px] items-center justify-between px-[3px]" style={{ left: fmtL, width: Math.max(0, fmtR - fmtL) }}>
        {styles.map((x, i) => (
          <Tool key={x.label} label={x.label} hidden={rest} on={x.on} onPress={x.run} className="nb-c nb-typ pointer-events-auto" style={v(i + 1, cell)}>{x.icon}</Tool>
        ))}
      </div>
      <Tool piece label="Lists" hidden={rest} open={open === 'list'} on={!!listType && open !== 'list'} onPress={() => toggle('list')}
        className="nb-c nb-typ absolute top-0" style={v(2, { left: listL, width: cw + 6 })}>{ic(ListIcon)}</Tool>
      <button type="button" aria-label="Done" title="Done" onClick={onDone} {...away(rest)}
        className="nb-tool nb-c nb-typ absolute top-[5px] flex h-9 items-center justify-center rounded-[10px] bg-primary text-primary-foreground"
        style={v(1, { ...cell, right: 3 })}>
        <Check className="size-4" strokeWidth={2.7} />
      </button>

      {/* The same Undo in both: it never moves */}
      <Tool label="Undo" hidden={false} disabled={!s.canUndo} onPress={() => editor.commands.undo()} className="absolute top-[5px] z-[1]" style={{ ...cell, right: 3 + cw }}>
        {ic(Undo2)}
      </Tool>

      <AnimatePresence>
        {open && (
          <motion.div key={open} role="menu"
            initial={{ opacity: 0, transform: 'translateY(-4px) scale(0.96)' }} animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
            exit={{ opacity: 0, transform: 'translateY(-4px) scale(0.96)', transition: { duration: 0.12, ease: EASE } }}
            transition={{ duration: 0.2, ease: EASE }}
            style={{ ...menuPos, transformOrigin: `top ${side}` }}
            className="absolute top-[52px] z-30 w-[200px] rounded-2xl bg-secondary p-[5px] shadow-[0_10px_30px_rgba(0,0,0,.5),0_2px_6px_rgba(0,0,0,.3)]">
            {open === 'style' ? [
              item('h1', Heading1, <span className="text-[19px] font-bold">Title</span>, s.h1, () => c().toggleHeading({ level: 1 }).run()),
              item('h2', Heading2, <span className="text-[16.5px] font-semibold">Heading</span>, s.h2, () => c().toggleHeading({ level: 2 }).run()),
              item('body', Pilcrow, 'Body', !inHeading, () => inHeading && c().setParagraph().run()),
            ] : [
              item('task', ListChecks, 'Checklist', listType === 'task', () => c().toggleTaskList().run()),
              item('bullet', List, 'Bullets', listType === 'bullet', () => c().toggleBulletList().run()),
              item('ordered', ListOrdered, 'Numbered', listType === 'ordered', () => c().toggleOrderedList().run()),
              item('flip', ArrowLeftRight, 'Flip side', false, () => s.listDir && c().setListDir(s.listDir === 'rtl' ? 'ltr' : 'rtl').run(), !s.listDir),
            ]}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
const keys = (k: string) => mac ? k.replace('Mod-', '⌘').replace('Alt-', '⌥').replace('Shift-', '⇧') : k.replace('Mod-', 'Ctrl+').replace('Alt-', 'Alt+').replace('Shift-', 'Shift+')

/** A tool in the PC bar: a 40px square in its group, tinted when on. */
function DeskTool({ label, keys: k, on, disabled, onPress, children, className }: { label: string; keys?: string; on?: boolean; disabled?: boolean; onPress: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" aria-label={label} title={k ? `${label}  ${keys(k)}` : label} aria-pressed={on} disabled={disabled} {...keepFocus(onPress)}
      className={cn('flex size-10 shrink-0 items-center justify-center rounded-[11px] text-icon transition-[background-color,color,scale] duration-150 active:scale-[0.94] disabled:opacity-30',
        on ? ON : '[@media(hover:hover)]:hover:bg-row-on', className)}>
      {children}
    </button>
  )
}
const Group = ({ children, className }: { children: ReactNode; className?: string }) =>
  <div className={cn('relative flex shrink-0 items-center gap-0.5 rounded-[14px] bg-secondary p-[3px]', className)}>{children}</div>
const dk = (Icon: LucideIcon, bold = false) => <Icon className="size-5" strokeWidth={bold ? 2.9 : 2.1} />

/**
 * The PC editor's bar: one row with everything, always there. The note's folder (moves it),
 * the text style, B I U S and the marker, the lists, then undo/redo, share and close.
 */
export function DeskBar({ editor, folder, onFolder, onShare, onClose }: {
  editor: Editor; folder: BarFolder; onFolder: () => void; onShare?: () => void; onClose: () => void
}) {
  const s = useFormatState(editor)
  const c = () => editor.chain().focus()
  const [menu, setMenu] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(false) } }
    document.addEventListener('pointerdown', off, true)
    window.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', esc, true) }
  }, [menu])
  const inHeading = s.h1 || s.h2
  const style = s.h1 ? 'Title' : s.h2 ? 'Heading' : 'Body'
  const Icon = iconOf(folder ? folder.icon : 'all')
  const square = 'flex size-[46px] shrink-0 items-center justify-center rounded-[14px] bg-secondary text-icon transition-[background-color,scale] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:bg-row-on'
  const item = (label: string, k: string, on: boolean, run: () => unknown, cls: string) => (
    <button key={label} type="button" role="menuitemradio" aria-checked={on} {...keepFocus(() => { run(); setMenu(false) })}
      className="flex h-[38px] w-full items-center gap-2 rounded-[8px] pr-2.5 pl-2 text-start text-foreground [@media(hover:hover)]:hover:bg-[#2a313a]">
      <span className="flex w-4 text-primary">{on && <Check className="size-[15px]" strokeWidth={2.6} />}</span>
      <span className={cls}>{label}</span>
      <span className="ml-auto text-[12px] tracking-[.5px] text-muted-foreground">{keys(k)}</span>
    </button>
  )
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 @container">
      <button type="button" onClick={onFolder} aria-label={folder ? `Folder: ${folder.name}` : 'Move to folder'} title="Move to folder"
        className="flex h-[46px] shrink-0 items-center gap-2.5 rounded-[14px] bg-secondary pr-3 pl-[7px] text-[15px] font-semibold transition-[background-color,scale] duration-150 active:scale-[0.97] [@media(hover:hover)]:hover:bg-row-on">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px]"
          style={{ background: `color-mix(in srgb, ${folder?.color ?? 'var(--primary)'} 18%, transparent)`, color: folder?.color ?? 'var(--primary)' }}>
          <Icon className="size-[18px]" />
        </span>
        <bdi className="max-w-[140px] truncate text-left @max-[720px]:max-w-[64px]">{folder ? folder.name : 'Notes'}</bdi>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" strokeWidth={2.4} />
      </button>
      <div ref={box} className="relative shrink-0">
        <Group>
          <button type="button" aria-haspopup="menu" aria-expanded={menu} title="Text style" {...keepFocus(() => setMenu((m) => !m))}
            className={cn('flex h-10 items-center gap-2 rounded-[11px] pr-2.5 pl-3 text-[15px] font-medium transition-[background-color] duration-150',
              menu || inHeading ? ON : '[@media(hover:hover)]:hover:bg-row-on')}>
            <Type className="size-5" strokeWidth={2.1} /><span className="w-[60px] text-left">{style}</span>
            <ChevronDown className="size-[14px] opacity-70" strokeWidth={2.4} />
          </button>
        </Group>
        <AnimatePresence>
          {menu && (
            <motion.div role="menu" initial={{ opacity: 0, transform: 'translateY(-4px) scale(0.97)' }} animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.16, ease: EASE }} style={{ transformOrigin: 'top left' }}
              className="absolute top-[calc(100%+6px)] left-0 z-40 w-[214px] rounded-[12px] bg-[#1f252d] p-[5px] shadow-[0_2px_6px_rgba(0,0,0,.3),0_14px_36px_rgba(0,0,0,.45)]">
              {item('Title', 'Mod-Alt-1', s.h1, () => c().toggleHeading({ level: 1 }).run(), 'text-[18px] font-bold')}
              {item('Heading', 'Mod-Alt-2', s.h2, () => c().toggleHeading({ level: 2 }).run(), 'text-[15.5px] font-semibold')}
              {item('Body', 'Mod-Alt-0', !inHeading, () => inHeading && c().setParagraph().run(), 'text-[14px]')}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <Group>
        <DeskTool label="Bold" keys="Mod-B" on={s.bold && !inHeading} onPress={() => c().toggleBold().run()}>{dk(Bold, true)}</DeskTool>
        <DeskTool label="Italic" keys="Mod-I" on={s.italic} onPress={() => c().toggleItalic().run()}>{dk(Italic)}</DeskTool>
        <DeskTool label="Underline" keys="Mod-U" on={s.underline} onPress={() => c().toggleUnderline().run()}>{dk(Underline)}</DeskTool>
        <DeskTool label="Strikethrough" keys="Mod-Shift-S" on={s.strike} onPress={() => c().toggleStrike().run()}>{dk(Strikethrough)}</DeskTool>
        <DeskTool label="Marker" keys="Mod-Shift-H" on={s.mark} onPress={() => c().toggleHighlight().run()}>{dk(Highlighter)}</DeskTool>
      </Group>
      <Group>
        <DeskTool label="Checklist" keys="Mod-Shift-9" on={s.task} onPress={() => c().toggleTaskList().run()}>{dk(ListChecks)}</DeskTool>
        <DeskTool label="Bullets" keys="Mod-Shift-8" on={s.bullet} onPress={() => c().toggleBulletList().run()}>{dk(List)}</DeskTool>
        <DeskTool label="Numbered list" keys="Mod-Shift-7" on={s.ordered} onPress={() => c().toggleOrderedList().run()}>{dk(ListOrdered)}</DeskTool>
        <DeskTool label="Flip list side" className="@max-[720px]:hidden" disabled={!s.listDir} onPress={() => s.listDir && c().setListDir(s.listDir === 'rtl' ? 'ltr' : 'rtl').run()}>{dk(ArrowLeftRight)}</DeskTool>
      </Group>
      <span className="flex-1" />
      <Group>
        <DeskTool label="Undo" keys="Mod-Z" disabled={!s.canUndo} onPress={() => editor.commands.undo()}>{dk(Undo2)}</DeskTool>
        <DeskTool label="Redo" keys="Mod-Shift-Z" className="@max-[680px]:hidden" disabled={!s.canRedo} onPress={() => editor.commands.redo()}>{dk(Redo2)}</DeskTool>
      </Group>
      {onShare && <button type="button" aria-label="Share" title="Share" onClick={onShare} className={square}><Share className="size-5" /></button>}
      <button type="button" aria-label="Close note" title={`Close  Esc`} onClick={onClose} className={square}><X className="size-5" /></button>
    </div>
  )
}
