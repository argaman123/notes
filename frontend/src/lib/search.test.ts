import { describe, expect, it } from 'vitest'
import type { Note } from './db'
import { matchLine, ranges, searchNotes } from './search'

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const note = (title: string, ...body: string[]) => ({ id: title, title, locked: false, doc: { type: 'doc', content: [{ type: 'title', content: [{ type: 'text', text: title }] }, ...body.map(p)] } }) as unknown as Note
const NOTES = [
  note('סופ״ש בליסבון', 'טסים ביום שישי ב-06:10. המלון ב-Alfama.', 'להחזיר ל-Amazon'), note('קניות לשבוע', 'חלב, ביצים ו-2 לחם', 'עגבניות שרי'), note('Gym plan', 'Push / Pull / Legs'),
  note('מתכון שקשוקה', '4 עגבניות, 5 ביצים'), note('Q4 planning', 'Send deck to Noa'), note('1:1 with Dana', 'Promotion timeline, the API migration'),
]
const find = (q: string) => searchNotes(NOTES, q).map((n) => n.title)

describe('searchNotes', () => {
  it.each([['סופ"ש', 'סופ״ש בליסבון'], ['סופש', 'סופ״ש בליסבון'], ['לחם ביצים', 'קניות לשבוע'], ['migration dana', '1:1 with Dana'], ['AMAZON', 'סופ״ש בליסבון'],
    ['06:10', 'סופ״ש בליסבון'], ['1:1', '1:1 with Dana'], ['plannig', 'Q4 planning'], ['planing', 'Q4 planning'], ['חָלָב', 'קניות לשבוע']])('%s', (q, title) => expect(find(q)).toEqual([title]))
  it('finds a word in every note that has it', () => expect(find('עגבניות')).toEqual(['קניות לשבוע', 'מתכון שקשוקה']))
  it('forgives one letter in a long word', () => expect(find('עגבניה')).toEqual(['קניות לשבוע', 'מתכון שקשוקה']))
  it.each(['plane', 'קנאות', 'coffee', 'חלום', 'deck dana', 'ליסטים', 'motions', 'מתנה', 'holiday'])('nothing for %s', (q) => expect(find(q)).toEqual([]))
  it('finds a locked note by its title only', () => {
    const locked = [{ ...NOTES[5], locked: true }]
    expect(searchNotes(locked, 'migration')).toEqual([])
    expect(searchNotes(locked, 'dana')).toHaveLength(1)
  })
})
describe('marks', () => {
  it('covers the original letters, quotes included', () => expect(ranges('סופ״ש בליסבון', 'סופ"ש')).toEqual([[0, 5]]))
  it('marks each word', () => expect(ranges('חלב, ביצים ו-2 לחם', 'לחם ביצים').map(([a, b]) => 'חלב, ביצים ו-2 לחם'.slice(a, b))).toEqual(['ביצים', 'לחם']))
  it('shows the line with the match', () => expect(matchLine(NOTES[0], 'amazon')).toBe('להחזיר ל-Amazon'))
  it('needs no line when the title says it', () => expect(matchLine(NOTES[0], 'ליסבון')).toBeNull())
})
