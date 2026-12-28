import { useLiveQuery } from 'dexie-react-hooks'
import { Check, FolderPlus } from 'lucide-react'
import { SheetTitle } from '@/folders/Sheet'
import { db } from '@/lib/db'
import { cn } from '@/lib/utils'
import { FolderTile, rowOn, rowOnText } from './FolderTile'
import { Sheet } from './Sheet'

/** "Move to": the folders as in the drawer, the note's own one marked; or a new folder (the button at the top). */
export function MoveSheet({ open, current, onClose, onPick, onNew }: {
  open: boolean; current: string | null; onClose: () => void
  onPick: (folderId: string | null) => void
  onNew: () => void
}) {
  const folders = useLiveQuery(() => db.folders.orderBy('sort').filter((f) => !f.deleted).toArray(), []) ?? []
  const rows = [{ id: null, name: 'No folder', icon: 'all', color: null }, ...folders]
  return (
    <Sheet open={open} onClose={onClose}>
      {/* Like the drawer. The folders in one faint group, the note's own one marked; New folder at the top */}
      <div className="flex items-center px-4 pt-1 pb-3">
        <SheetTitle className="flex-1 pl-1 text-[22px] font-bold tracking-[-0.4px]">Move to</SheetTitle>
        <button type="button" aria-label="New folder" onClick={onNew}
          className="flex size-[52px] items-center justify-center rounded-[16px] bg-faint text-icon transition-[scale] duration-150 active:scale-[0.94]">
          <FolderPlus className="size-[22px]" />
        </button>
      </div>
      <div className="mx-4 flex min-h-0 flex-col overflow-y-auto rounded-[24px] bg-faint p-1.5">
        {rows.map((f) => {
          const on = current === f.id
          return (
            <button key={f.id ?? 'none'} type="button" onClick={() => onPick(f.id)}
              className={cn('flex h-14 shrink-0 items-center gap-3 rounded-[18px] pr-3 pl-2 text-start transition-[background-color,scale] duration-150 active:scale-[0.98]')} style={on ? { background: rowOn(f.color) } : undefined}>
              <FolderTile icon={f.icon} color={f.color} on={on} tint className="size-10 rounded-[12px]" iconClassName="size-[21px]" />
              <bdi className="min-w-0 flex-1 truncate text-left text-[17px] font-medium">{f.name}</bdi>
              {on && <Check className="size-5" style={{ color: rowOnText(f.color) }} strokeWidth={2.6} />}
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}
