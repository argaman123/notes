import { db } from './db'

/** How long a note waits in Trash before it's deleted for good. */
export const TRASH_DAYS = 30
const DAY = 864e5

export const setPinned = (ids: string[], pinned: boolean) =>
  db.notes.where('id').anyOf(ids).modify({ pinned, dirty: 1 })

export const setLocked = (ids: string[], locked: boolean) =>
  db.notes.where('id').anyOf(ids).modify({ locked, dirty: 1 })

/** Moves notes to Trash; returns a function that puts them back (for Undo). */
export async function trash(ids: string[]) {
  await db.notes.where('id').anyOf(ids).modify({ trashedAt: Date.now(), dirty: 1 })
  return () => restore(ids)
}

export const restore = (ids: string[]) => db.notes.where('id').anyOf(ids).modify({ trashedAt: null, dirty: 1 })

/** Deletes for good (other devices learn of it through sync). */
export const deleteForever = (ids: string[]) =>
  db.notes.where('id').anyOf(ids).modify({ deleted: true, updatedAt: Date.now(), dirty: 1 })

/** Notes in Trash longer than 30 days go for good. Runs when the app opens. */
export const purgeTrash = (now = Date.now()) =>
  db.notes.filter((n) => !n.deleted && !!n.trashedAt && now - n.trashedAt > TRASH_DAYS * DAY)
    .modify({ deleted: true, updatedAt: now, dirty: 1 })

export const daysLeft = (trashedAt: number, now = Date.now()) => Math.max(0, TRASH_DAYS - Math.floor((now - trashedAt) / DAY))
