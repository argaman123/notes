import { describe, expect, it } from 'vitest'
import { firstStrongDir, lastLineDir } from './bidi'

describe('firstStrongDir', () => {
  it('reads Hebrew first as rtl', () => expect(firstStrongDir('להחזיר ל-Amazon (עד 15/11)')).toBe('rtl'))
  it('reads English first as ltr', () => expect(firstStrongDir('Dinner with יוסי at 20:30')).toBe('ltr'))
  it('skips digits and punctuation', () => expect(firstStrongDir('412₪ - לשלם')).toBe('rtl'))
  it('returns null without letters', () => expect(firstStrongDir('15/11 — 20:30')).toBeNull())
})

describe('lastLineDir', () => {
  it('uses the last line that has letters', () => expect(lastLineDir('Hello\nשלום\n12:00')).toBe('rtl'))
})
