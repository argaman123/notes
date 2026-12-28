export type Dir = 'rtl' | 'ltr'

const STRONG = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ֐-׿؀-ۿיִ-﷿ﹰ-﻿]/
const RTL = /[֐-׿؀-ۿיִ-﷿ﹰ-﻿]/

/** Direction of the first strong character, or null when the text has none. */
export function firstStrongDir(text: string): Dir | null {
  const m = text.match(STRONG)
  if (!m) return null
  return RTL.test(m[0]) ? 'rtl' : 'ltr'
}

/** Direction of the last line in `text` that has a strong character. */
export function lastLineDir(text: string): Dir | null {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const d = firstStrongDir(lines[i])
    if (d) return d
  }
  return null
}
