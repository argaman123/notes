import { Check, Lock, Plus, Slash, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { SheetTitle } from '@/folders/Sheet'
import type { Folder } from '@/lib/db'
import { FOLDER_COLORS, deleteFolder, saveFolder } from '@/lib/folders'
import { savedKeyboard, takePrimed } from '@/lib/keyboard'
import { faceIdHere, markUnlocked } from '@/lib/lock'
import { faceIdName } from '@/auth/faceid'
import { useVisualViewport } from '@/lib/use-visual-viewport'
import { cn } from '@/lib/utils'
import { FOLDER_ICONS, FolderTile, inkOn } from './FolderTile'
import { Sheet } from './Sheet'

const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/**
 * New / edit folder: the name beside its icon, a row of colours (plus any custom one), the lock, and a scrolling box of icons.
 * A new folder starts with the keyboard up: the opening tap opens it on a hidden input, the sheet
 * slides in already lifted above it, and the name field takes the focus once the sheet is in place
 * (iOS drops the keyboard if a field is focused while still off screen).
 */
export function FolderSheet({ open, folder, onClose, onSaved, onDeleted }: {
  open: boolean
  /** null: a new folder. */
  folder: Folder | null
  onClose: () => void
  onSaved?: (id: string) => void
  onDeleted?: (id: string) => void
}) {
  const isNew = !folder
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('folder')
  const [color, setColor] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [locked, setLocked] = useState(false)
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    if (!open) return
    setName(folder?.name ?? ''); setIcon(folder?.icon ?? 'folder'); setColor(folder?.color ?? null)
    setConfirm(false); setTyping(touch && !folder); setLocked(!!folder?.locked)
  }, [open, folder])
  const custom = !!color && !FOLDER_COLORS.includes(color)
  const vp = useVisualViewport()
  const lift = typing ? vp.keyboard || savedKeyboard() : 0
  const field = useRef<HTMLInputElement>(null)

  const save = async () => {
    if (!name.trim()) return
    const id = await saveFolder({ id: folder?.id, name: name.trim(), icon, color, locked })
    if (locked) markUnlocked(id) // you're in it now; it locks when the app goes to the background
    onSaved?.(id)
    onClose()
  }
  const remove = async () => {
    if (!folder) return
    await deleteFolder(folder.id)
    onDeleted?.(folder.id)
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} lift={lift} tall onOpened={() => {
      if (!isNew) return
      const early = takePrimed()
      if (early) setName((n) => n + early)
      field.current?.focus({ preventScroll: true })
    }}>
      {/* ✕ · title · teal ✓, then the folder's icon large with its name under it */}
      <div className="flex items-center justify-between px-[18px] pt-1 pb-2">
        <button type="button" aria-label="Cancel" onClick={onClose}
          className="flex size-12 items-center justify-center rounded-[15px] bg-faint text-icon transition-[scale] active:scale-[0.94]"><X className="size-5" strokeWidth={2.3} /></button>
        <SheetTitle className="text-[16px] font-semibold">{isNew ? 'New folder' : 'Edit folder'}</SheetTitle>
        <button type="button" aria-label="Save" onClick={save} disabled={!name.trim()}
          className="flex size-12 items-center justify-center rounded-[15px] bg-primary text-primary-foreground transition-[opacity,scale] duration-150 active:scale-[0.94] disabled:opacity-40">
          <Check className="size-[19px]" strokeWidth={2.6} />
        </button>
      </div>

      {/* Below the bar it scrolls when it doesn't fit (a small screen with the keyboard up) */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      <div className="mx-[18px] flex flex-col items-center gap-2.5 pt-1 pb-1">
        <FolderTile icon={icon} color={color} on className="size-16 rounded-[20px]" iconClassName="size-[30px]" />
        <input
          ref={field}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onFocus={() => touch && setTyping(true)}
          onBlur={() => setTyping(false)}
          onKeyDown={(e) => { if (e.key === 'Enter') void save() }}
          dir="auto"
          enterKeyHint="done"
          autoComplete="off"
          aria-label="Folder name"
          placeholder="Name"
          className="h-10 w-full bg-transparent text-center text-[21px] font-semibold text-foreground caret-primary outline-none placeholder:text-muted-foreground [unicode-bidi:plaintext]"
        />
      </div>

      {/* A few colours, and any other from the system picker */}
      <div className="mx-[18px] mt-4 grid shrink-0 grid-cols-9 gap-2">
        <button type="button" aria-label="No color" aria-pressed={!color} onClick={() => setColor(null)}
          className="flex aspect-square items-center justify-center rounded-[10px] bg-faint text-muted-foreground transition-[scale] active:scale-[0.9]">
          {color ? <Slash className="size-3.5" /> : <Check className="size-4 text-foreground" strokeWidth={3} />}
        </button>
        {FOLDER_COLORS.map((c) => (
          <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => setColor(c)}
            className="flex aspect-square items-center justify-center rounded-[10px] transition-[scale] active:scale-[0.9]" style={{ background: c }}>
            {color === c && <Check className="size-4 text-[#0b0b0b]" strokeWidth={3} />}
          </button>
        ))}
        <label aria-label="Custom color" className="relative flex aspect-square cursor-pointer items-center justify-center overflow-hidden rounded-[10px] transition-[scale] active:scale-[0.9]"
          style={{ background: custom ? color! : 'conic-gradient(#FF453A, #FFD60A, #30D158, #64D2FF, #0A84FF, #BF5AF2, #FF375F, #FF453A)' }}>
          {custom ? <Check className="size-4" style={{ color: inkOn(color!) }} strokeWidth={3} /> : <Plus className="size-4 text-[#0b0b0b]" strokeWidth={3} />}
          <input type="color" value={color ?? '#2BC4C4'} onChange={(e) => setColor(e.target.value.toUpperCase())}
            className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>
      </div>

      {/* Lock: opens only with Face ID (or the password where Face ID isn't set up) */}
      <button type="button" role="switch" aria-checked={locked} onClick={() => setLocked((l) => !l)}
        className="mx-[18px] mt-4 flex h-[52px] shrink-0 items-center gap-3 rounded-2xl bg-faint pr-3 pl-3 text-start transition-[scale] active:scale-[0.98]">
        <Lock className="size-[18px] text-body" />
        <span className="flex-1 text-[15px] font-medium">Lock with {faceIdHere() ? faceIdName() : 'password'}</span>
        <span className={cn('relative h-7 w-[46px] shrink-0 rounded-[9px] transition-colors duration-200', locked ? 'bg-primary' : 'bg-[#2a323c]')}>
          <span className={cn('absolute top-[3px] left-[3px] size-[22px] rounded-[7px] transition-[translate,background-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]',
            locked ? 'translate-x-[18px] bg-primary-foreground' : 'bg-foreground')} />
        </span>
      </button>

      {/* Many icons, scrolling in their own box */}
      <div className="mx-[18px] mt-4 min-h-[176px] flex-1 overflow-y-auto overscroll-contain rounded-[12px]">
      <div className="grid grid-cols-8 gap-2 pb-6">
        {Object.entries(FOLDER_ICONS).map(([key, Icon]) => (
          <button
            key={key}
            type="button"
            aria-label={key}
            aria-pressed={icon === key}
            onClick={() => setIcon(key)}
            className={cn('flex aspect-square items-center justify-center rounded-[10px] transition-[background-color,color,scale] duration-150 active:scale-[0.94]',
              icon === key ? 'bg-primary text-primary-foreground' : 'bg-faint text-[#a8b0ba]')}
          >
            <Icon className="size-[18px]" />
          </button>
        ))}
      </div>
      </div>

      {!isNew && (
        <div className="mx-[18px] mt-5">
          {!confirm ? (
            <button type="button" onClick={() => setConfirm(true)}
              className="h-12 w-full rounded-2xl bg-faint text-[15px] font-medium text-destructive transition-[scale] active:scale-[0.98]">
              Delete folder
            </button>
          ) : (
            <>
              <p className="mb-2 text-center text-[13px] text-muted-foreground">Its notes move to Notes.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirm(false)} className="h-12 flex-1 rounded-2xl bg-faint text-[15px] font-medium transition-[scale] active:scale-[0.98]">Keep</button>
                <button type="button" onClick={remove} className="h-12 flex-1 rounded-2xl bg-destructive text-[15px] font-semibold text-[#1a0000] transition-[scale] active:scale-[0.98]">Delete</button>
              </div>
            </>
          )}
        </div>
      )}
      <div className="h-2 shrink-0" />
      </div>
    </Sheet>
  )
}
