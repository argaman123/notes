import { Cloud, CloudAlert, CloudOff, LogOut, RefreshCw, ScanFace, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { faceIdName } from '@/auth/faceid'
import { requestSync, useSyncStatus } from '@/lib/sync'
import { cn } from '@/lib/utils'

export interface Account {
  /** Offer Face ID here: the device has it and it hasn't been added on this device yet. */
  offerFaceId: boolean
  turnOnFaceId: () => void
  signOut: () => void
}

/** The build this device is running (set by deploy/update.sh), at the very bottom of the drawer. */
const VERSION = import.meta.env.VITE_APP_VERSION ? `Version ${import.meta.env.VITE_APP_VERSION.replace(/^v/, '')}` : 'Dev build'

function ago(t: number, now: number) {
  const m = Math.floor((now - t) / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`
}

/** The sync state in words, refreshed as time passes. */
function useSyncText() {
  const s = useSyncStatus()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t) }, [])
  const waiting = s.pending ? ` · ${s.pending} waiting` : ''
  const text = s.state === 'syncing' ? 'Syncing…'
    : s.state === 'offline' ? `Offline${waiting}`
    : s.state === 'error' ? `Couldn't sync${waiting} · Retry`
    : s.lastSynced ? `Synced ${ago(s.lastSynced, Math.max(now, s.lastSynced))}`
    : 'Not synced yet'
  return { text, state: s.state }
}

/** In the middle of the drawer's bottom: the build, or, when sync is off or failing, that in yellow (tap to retry). */
function Middle() {
  const { text, state } = useSyncText()
  if (state !== 'offline' && state !== 'error') return <span className="min-w-0 flex-1 truncate text-center text-[12px] text-muted-foreground/60 tabular-nums">{VERSION}</span>
  const Icon = state === 'offline' ? CloudOff : CloudAlert
  return (
    <button type="button" onClick={() => requestSync(0)} className="flex min-w-0 flex-1 items-center justify-center gap-1.5 text-[13.5px] font-medium text-[#ffd60a]">
      <Icon className="size-4 shrink-0" strokeWidth={2.2} /><span className="truncate">{text}</span>
    </button>
  )
}

/**
 * At the end of the home title's line: just an icon (a cloud when synced, spinning while syncing), with a few
 * words only when something's off (offline, or failing). Tap to sync now.
 */
export function SyncIcon({ className, still }: { className?: string
  /** A note is open over it: no spinning behind what you write. */
  still?: boolean }) {
  const { text, state } = useSyncText()
  const off = state === 'offline' || state === 'error'
  // A quick sync (a second after every edit) doesn't flick the cloud to a spinner and back: it only spins if it lasts.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (state !== 'syncing') { setSlow(false); return }
    const t = window.setTimeout(() => setSlow(true), 400)
    return () => window.clearTimeout(t)
  }, [state])
  const spin = state === 'syncing' && slow && !still
  const Icon = state === 'offline' ? CloudOff : state === 'error' ? CloudAlert : spin ? RefreshCw : Cloud
  return (
    <button type="button" onClick={() => requestSync(0)} aria-label={text} title={text}
      className={cn('flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2 text-[13.5px] font-medium tracking-normal transition-[scale] active:scale-[0.94]',
        off ? 'text-[#ffd60a]' : 'text-muted-foreground', className)}>
      {off && <span>{text}</span>}
      <Icon key={Icon.displayName ?? (spin ? 'spin' : state)} className={cn('anim-pop size-[20px] shrink-0', spin && 'animate-spin motion-reduce:animate-none')} strokeWidth={2} />
    </button>
  )
}

/**
 * The bottom of the folders drawer: Trash on the left, sign out on the right, the build between them
 * (or the sync trouble in its place). "Turn on Face ID" sits above until it's added on this device.
 */
export function DrawerFooter({ account, trash }: { account: Account; trash: { on: boolean; open: () => void } }) {
  const tile = 'flex size-[52px] shrink-0 items-center justify-center rounded-[16px] bg-faint text-icon transition-[scale,background-color,color] duration-150 active:scale-[0.94]'
  return (
    <div className="mt-auto flex shrink-0 flex-col gap-2.5 pt-3" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
      {account.offerFaceId && (
        <button type="button" onClick={account.turnOnFaceId}
          className="flex h-[54px] w-full items-center gap-3 rounded-[18px] bg-faint pr-3 pl-2 text-start transition-[scale] duration-150 active:scale-[0.97]">
          <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[10px] bg-secondary"><ScanFace className="size-[18px]" /></span>
          <span className="flex-1 text-[16px] font-medium">Turn on {faceIdName()}</span>
        </button>
      )}
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Trash" title="Trash" onClick={trash.open} className={cn(tile, trash.on && 'bg-row-on text-primary')}><Trash2 className="size-[22px]" /></button>
        <Middle />
        <button type="button" aria-label="Sign out" title="Sign out" onClick={account.signOut} className={tile}><LogOut className="size-[22px]" /></button>
      </div>
    </div>
  )
}

/**
 * PC: the bottom of the sidebar. Trash as a row like the folders (notes dropped on it go to Trash), then a
 * line with the build (or the sync trouble in yellow, tap to retry) and sign out. "Turn on Face ID" sits above.
 */
export function SideFooter({ account, trash, row }: { account: Account; trash: { on: boolean; open: () => void; drop?: object }; row: string }) {
  const { text, state } = useSyncText()
  const off = state === 'offline' || state === 'error'
  const Icon = state === 'offline' ? CloudOff : CloudAlert
  return (
    <div className="mt-auto flex shrink-0 flex-col pt-3">
      {account.offerFaceId && (
        <button type="button" onClick={account.turnOnFaceId} className={row}>
          <span className="flex size-[30px] shrink-0 items-center justify-center rounded-[9px] bg-secondary text-icon"><ScanFace className="size-[17px]" /></span>
          <span className="flex-1 truncate">Turn on {faceIdName()}</span>
        </button>
      )}
      <button type="button" onClick={trash.open} {...trash.drop} className={cn(row, trash.on && 'bg-row-on')}>
        <span className="flex size-[30px] shrink-0 items-center justify-center rounded-[9px] bg-secondary text-icon"><Trash2 className="size-[17px]" /></span>
        <span className="flex-1">Trash</span>
      </button>
      <div className="mt-2.5 flex h-[54px] items-center border-t border-[var(--seam)] pt-3 pl-2">
        {off ? (
          <button type="button" onClick={() => requestSync(0)} title="Retry" className="flex min-w-0 items-center gap-1.5 text-[13.5px] font-medium text-[#ffd60a]">
            <Icon className="size-[14px] shrink-0" strokeWidth={2.2} /><span className="truncate">{text}</span>
          </button>
        ) : <span className="truncate text-[13px] text-muted-foreground/70 tabular-nums">{VERSION}</span>}
        <button type="button" aria-label="Sign out" title="Sign out" onClick={account.signOut}
          className="ml-auto flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-secondary text-icon transition-[background-color,scale] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:bg-row-on">
          <LogOut className="size-[19px]" />
        </button>
      </div>
    </div>
  )
}

/** The small mark on the folders button when sync is offline or failing. */
export function SyncMark() {
  const s = useSyncStatus()
  if (s.state !== 'offline' && s.state !== 'error') return null
  return <span className="pointer-events-none absolute -top-[3px] -right-[3px] size-3 rounded-[5px] bg-[#ffd60a] shadow-[0_0_0_2.5px_var(--background)]" />
}

