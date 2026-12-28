import type { JSONContent } from '@tiptap/react'
import { db, newId, type Note } from './db'
import { titleAndPreview } from './note-text'

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const h1 = (text: string): JSONContent => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] })
const tasks = (items: [string, boolean?][]): JSONContent => ({
  type: 'taskList',
  content: items.map(([text, checked]) => ({ type: 'taskItem', attrs: { checked: !!checked }, content: [p(text)] })),
})
const bullets = (items: string[]): JSONContent => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [p(t)] })) })

const LISBON: JSONContent = {
  type: 'doc',
  content: [
    h1('סופ״ש בליסבון'),
    p('טסים ביום שישי ב-06:10, חוזרים ביום שני. המלון ב-Alfama.'),
    p('Tram 28 gets packed after 10am, go early.'),
    tasks([['לקנות מתאם חשמל ו-2 סוללות'], ['Call Dana about Saturday', true], ['Pay electricity bill: 412₪'], ['להחזיר ל-Amazon (עד 15/11)']]),
    bullets(['Pack charger + adapter', 'להביא את המסמכים של הביטוח', 'Dinner with יוסי at 20:30']),
  ],
}

// More notes for trying the home screen (only with ?demo in the address).
const MORE: [JSONContent, boolean, number][] = [
  [{ type: 'doc', content: [h1('קניות לשבוע'), tasks([['חלב, ביצים ו-2 לחם'], ['Coke Zero x6'], ['עגבניות שרי (500 גר׳)', true], ['שמן זית']])] }, true, 1],
  [{ type: 'doc', content: [h1('רעיונות לאפליקציה'), p('תיקיות, נעיצה, ו-RTL שעובד באמת.'), p('Undo that never moves.')] }, false, 3],
  [{ type: 'doc', content: [h1('Gym plan'), p('Push / Pull / Legs, 3x a week.')] }, false, 4],
  [{ type: 'doc', content: [h1('מתכון שקשוקה'), p('4 עגבניות, 2 פלפלים, 5 ביצים, כמון ופפריקה.'), p('לבשל 20 דקות על אש קטנה.')] }, false, 5],
  [{ type: 'doc', content: [h1('Q4 planning'), tasks([['Send deck to Noa'], ['לסגור תקציב', true], ['Hiring plan']])] }, false, 6],
  [{ type: 'doc', content: [h1('1:1 with Dana'), p('Promotion timeline, the API migration, and the offsite.')] }, false, 8],
  [{ type: 'doc', content: [h1('ספרים לקרוא'), tasks([['Project Hail Mary', true], ['סיפור על אהבה וחושך'], ['The Overstory']])] }, false, 10],
]

const make = (doc: JSONContent, pinned: boolean, ago: number): Note => {
  const t = Date.now() - ago * 864e5
  return { id: newId(), folderId: null, doc, ...titleAndPreview(doc), pinned, createdAt: t, updatedAt: t, deleted: false, dirty: 1 }
}

/** Empty notes left behind are deleted; with ?demo and an empty database, sample notes are added. */
let seeding: Promise<void> | null = null
export const seedDemo = () => (seeding ??= seed())

async function seed() {
  // A new note that was never written in (the app was closed while it was open) isn't kept.
  await db.notes.filter((n) => !n.deleted && !n.title && !n.preview).modify({ deleted: true, updatedAt: Date.now(), dirty: 1 })
  if (!new URLSearchParams(location.search).has('demo') || await db.notes.count()) return
  await db.notes.bulkAdd([make(LISBON, true, 0), ...MORE.map(([d, pin, ago]) => make(d, pin, ago))])
}
