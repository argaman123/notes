import Dexie, { type EntityTable } from 'dexie'
import type { JSONContent } from '@tiptap/react'

/** What the server's copy looked like when this one was taken from it, so the server can tell what changed here. */
export type NoteBase = Pick<Note, 'updatedAt' | 'folderId' | 'pinned' | 'trashedAt' | 'locked'>
export const baseOf = (n: Note): NoteBase => ({ updatedAt: n.updatedAt, folderId: n.folderId, pinned: n.pinned, trashedAt: n.trashedAt ?? null, locked: !!n.locked })

export interface Note {
  id: string
  folderId: string | null
  doc: JSONContent
  title: string
  preview: string
  pinned: boolean
  createdAt: number
  updatedAt: number
  deleted: boolean
  /** 1 while the change has not been pushed to the server yet. */
  dirty: 0 | 1
  /** The server's revision of the copy this one is based on (absent until first synced). */
  rev?: number
  /** When it was moved to Trash (absent or null: not in Trash). Gone for good 30 days later. */
  trashedAt?: number | null
  /** Opens only with Face ID or the password (its card shows just the title). */
  locked?: boolean
  base?: NoteBase
}

export interface Folder {
  id: string
  name: string
  icon: string
  color: string | null
  sort: number
  updatedAt: number
  deleted: boolean
  dirty: 0 | 1
  rev?: number
  /** Opens only with Face ID or the password. */
  locked?: boolean
}

export const db = new Dexie('notes') as Dexie & {
  notes: EntityTable<Note, 'id'>
  folders: EntityTable<Folder, 'id'>
}

db.version(1).stores({
  notes: 'id, folderId, updatedAt, pinned, dirty',
  folders: 'id, sort, dirty',
})

/** UUID v4. Not crypto.randomUUID: that only exists on HTTPS, and the dev server is plain HTTP. */
export const newId = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
