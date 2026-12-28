import { useSyncExternalStore } from 'react'
import { ApiError, api } from './api'
import { baseOf, db, type Folder, type Note } from './db'

/**
 * Sync with the server, local-first. Every local write marks its record dirty; a few seconds after the last
 * one, the dirty records go up with the rev they were based on, and everything changed elsewhere comes
 * down. Closing a note or leaving the app sends right away. The server settles conflicts (keep both). Also runs
 * on opening, on coming back to the app or online, and every 30 seconds while the app is in view.
 */
export type SyncState = 'idle' | 'syncing' | 'offline' | 'error' | 'signedOut'
export interface SyncStatus { state: SyncState; lastSynced: number | null; pending: number }

let status: SyncStatus = { state: 'idle', lastSynced: null, pending: 0 }
const listeners = new Set<() => void>()
const set = (s: Partial<SyncStatus>) => { status = { ...status, ...s }; listeners.forEach((l) => l()) }
export const useSyncStatus = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => status)

type ServerNote = Omit<Note, 'dirty'> & { rev: number }
type ServerFolder = Omit<Folder, 'dirty'> & { rev: number }
const CURSOR = 'syncCursor'
const waiting = async () =>
  (await db.notes.where('dirty').equals(1).filter((n) => n.deleted || !!n.title || !!n.preview).count()) + (await db.folders.where('dirty').equals(1).count())
const cursor = () => { try { return Number(localStorage.getItem(CURSOR)) || 0 } catch { return 0 } }

let timer = 0, running = false, again = false, enabled = false, onSignedOut: () => void = () => {}

/** After the last change: long enough not to send at every pause in the typing. */
const QUIET = 4000

export function requestSync(delay = QUIET) {
  if (!enabled) return
  window.clearTimeout(timer)
  timer = window.setTimeout(run, delay)
}

async function run() {
  window.clearTimeout(timer); timer = 0
  if (running) { again = true; return }
  running = true
  set({ state: 'syncing' })
  try {
    // A note still empty isn't sent (it may be one being started); one deleted before it ever reached
    // the server just goes.
    const dirtyNotes = await db.notes.where('dirty').equals(1).toArray()
    const unsent = dirtyNotes.filter((n) => n.deleted && n.rev === undefined).map((n) => n.id)
    if (unsent.length) await db.notes.bulkDelete(unsent)
    const notes = dirtyNotes.filter((n) => !unsent.includes(n.id) && (n.deleted || n.title || n.preview))
    const folders = await db.folders.where('dirty').equals(1).toArray()
    const sentAt = new Map<string, number>([...notes, ...folders].map((r) => [r.id, r.updatedAt]))
    // Compared whole: a pin, lock, move or trip to Trash doesn't touch updatedAt.
    const sent = new Map<string, string>([...notes, ...folders].map((r) => [r.id, JSON.stringify(r)]))
    const res = await api<{ cursor: number; notes: ServerNote[]; folders: ServerFolder[] }>('/sync', {
      cursor: cursor(),
      notes: notes.map(({ dirty: _, rev, ...n }) => ({ ...n, baseRev: rev ?? 0 })),
      folders: folders.map(({ dirty: _, rev, ...f }) => ({ ...f, baseRev: rev ?? 0 })),
    })
    await db.transaction('rw', db.notes, db.folders, async () => {
      // A record edited again while this request was out stays as it is (still dirty, goes up next time).
      // It only learns the new rev if the server took the version it sent; otherwise the next push is
      // a conflict again, which keeps both rather than overwriting.
      const apply = async <T extends { id: string; updatedAt: number; rev: number }>(table: typeof db.notes | typeof db.folders, rows: T[]) => {
        for (const s of rows) {
          const local = await table.get(s.id)
          const note = s as unknown as Note, isNote = (table as unknown) === db.notes
          if (local?.dirty && JSON.stringify(local) !== sent.get(s.id)) {
            if (s.updatedAt === sentAt.get(s.id)) await (table as typeof db.notes).update(s.id, { rev: s.rev, ...(isNote && { base: baseOf(note) }) })
            requestSync()
            continue
          }
          await (table as typeof db.notes).put({ ...note, ...(isNote && { base: baseOf(note) }), dirty: 0 })
        }
      }
      await apply(db.notes, res.notes)
      await apply(db.folders, res.folders)
    })
    try { localStorage.setItem(CURSOR, String(res.cursor)) } catch { /* ignore */ }
    const pending = await waiting()
    set({ state: 'idle', lastSynced: Date.now(), pending })
  } catch (e) {
    const pending = await waiting()
    if (e instanceof ApiError && e.status === 401) { set({ state: 'signedOut', pending }); enabled = false; onSignedOut() }
    else set({ state: e instanceof ApiError ? 'error' : 'offline', pending })
  } finally {
    running = false
    if (again) { again = false; requestSync(0) }
  }
}

// Any local change (dirty: 1) schedules a sync; the sync's own writes (dirty: 0) don't.
for (const table of [db.notes, db.folders] as const) {
  table.hook('creating', (_k, obj) => { if ((obj as { dirty: number }).dirty === 1) requestSync() })
  table.hook('updating', (mods) => { if ((mods as { dirty?: number }).dirty === 1) requestSync() })
}

let started = false
/** Turns syncing on after sign-in. */
export function startSync(signedOut: () => void) {
  onSignedOut = signedOut
  enabled = true
  // Notes from before `base` was kept: a clean one is the server's copy.
  void db.notes.filter((n) => !n.dirty && !n.base).modify((n) => { n.base = baseOf(n) }).finally(() => requestSync(0))
  if (started) return
  started = true
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') requestSync(0) })
  window.addEventListener('online', () => requestSync(0))
  window.addEventListener('focus', () => requestSync(0)) // PC: back from another window, which never hid this one
  window.setInterval(() => { if (document.visibilityState === 'visible') requestSync(0) }, 30_000)
}

/** Leaving a note or the app: what's waiting goes now, not in a few seconds. */
export const sendNow = () => { if (enabled) void run() }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && timer) sendNow() })

/** Signs out: syncs first, and clears this device's copy only when nothing is left unsent. */
export async function signOut() {
  await run()
  enabled = false
  await api('/auth/logout', {})
  if (!status.pending) {
    await db.transaction('rw', db.notes, db.folders, async () => { await db.notes.clear(); await db.folders.clear() })
    try { localStorage.removeItem(CURSOR) } catch { /* ignore */ }
  }
  set({ state: 'signedOut' })
}
