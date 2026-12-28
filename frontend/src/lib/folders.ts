import { db, newId, type Folder } from './db'

/** Folder colours: none, or one of these (no orange). */
export const FOLDER_COLORS = ['#FF453A', '#FF375F', '#FFD60A', '#30D158', '#64D2FF', '#0A84FF', '#BF5AF2']

/** The folders the home screen last showed, so an opening note has its folder's name and colour from its first frame. */
export const seenFolders = new Map<string, Folder>()

export type FolderDraft = Pick<Folder, 'name' | 'icon' | 'color'> & { id?: string; locked?: boolean }

/** Creates or updates a folder; returns its id. New folders go to the end of the list. */
export async function saveFolder(f: FolderDraft): Promise<string> {
  const now = Date.now()
  if (f.id) {
    await db.folders.update(f.id, { name: f.name, icon: f.icon, color: f.color, locked: !!f.locked, updatedAt: now, dirty: 1 })
    return f.id
  }
  const last = await db.folders.orderBy('sort').last()
  const id = newId()
  await db.folders.add({ id, name: f.name, icon: f.icon, color: f.color, locked: !!f.locked, sort: (last?.sort ?? 0) + 1, updatedAt: now, deleted: false, dirty: 1 })
  return id
}

/** Removes a folder; its notes stay, in Notes. */
export async function deleteFolder(id: string) {
  await db.transaction('rw', db.folders, db.notes, async () => {
    await db.folders.update(id, { deleted: true, updatedAt: Date.now(), dirty: 1 })
    await db.notes.where('folderId').equals(id).modify({ folderId: null, dirty: 1 })
  })
}

/** Moves a note into a folder (or out of any, with null). Its place in the list doesn't change. */
export const moveNote = (noteId: string, folderId: string | null) => db.notes.update(noteId, { folderId, dirty: 1 })

/** Puts the folders in this order (it syncs to the other devices). */
export async function reorderFolders(ids: string[]) {
  const now = Date.now()
  await db.transaction('rw', db.folders, async () => {
    for (const [i, id] of ids.entries()) {
      const f = await db.folders.get(id)
      if (f && f.sort !== i + 1) await db.folders.update(id, { sort: i + 1, updatedAt: now, dirty: 1 })
    }
  })
}
