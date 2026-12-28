import { firstStrongDir } from '@/lib/bidi'

/**
 * A note opens out of its card and closes back into it ("Grow"): the card and the note's page are
 * the same surface, so the page is shown through a hole the size of the card that opens up, while the title travels
 * from its place on the card to its place on the page, taking the text along.
 *
 * Everything is a function of `p` (0: the card, 1: the open note), so it can turn around midway, follow a finger, and
 * aim at a card that has moved. Playing hands those frames to the browser (Web Animations: transform, opacity and
 * clip-path only), so it doesn't wait for the page's own work.
 */
export interface GrowParts {
  /** What opens up: the note's page on the phone, the whole window on the PC. */
  box: HTMLElement
  /** What's in the page (moves with the title), and the bar over it. */
  inner: HTMLElement
  header: HTMLElement
  /** The layer that dims or hides the notes behind. */
  veil: HTMLElement
  shell: HTMLElement
}

const EASE_OPEN = 'cubic-bezier(0.32, 0.72, 0, 1)', EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const STEPS = 24
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** How far `p` is between `a` and `b`. */
const part = (p: number, a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)))

type Styles = { transform?: string; opacity?: string; clipPath?: string }
type Frame = [HTMLElement, Styles][]

/** The words of an element as they're drawn: where its first line starts (on its language's side) and how many lines. */
function words(el: Element | null | undefined) {
  const text = el?.textContent?.trim()
  if (!el || !text) return null
  // The text itself, not the boxes around it
  const rects: DOMRect[] = [], range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) { range.selectNodeContents(walk.currentNode); rects.push(...[...range.getClientRects()].filter((r) => r.width > 1)) }
  if (!rects.length) return null
  const first = rects[0], line = rects.filter((r) => r.top < first.bottom && r.bottom > first.top)
  const rtl = firstStrongDir(text) === 'rtl'
  return {
    rtl, size: parseFloat(getComputedStyle(el).fontSize),
    x: rtl ? Math.max(...line.map((r) => r.right)) : Math.min(...line.map((r) => r.left)),
    y: (first.top + first.bottom) / 2,
    lines: new Set(rects.map((r) => Math.round(r.top / 8))).size,
  }
}

/** The bottom of the home screen's cover, which cards scroll under (phone). */
function coverBottom() {
  const el = document.querySelector<HTMLElement>('[data-cover]')
  return el ? el.getBoundingClientRect().bottom - (parseFloat(el.style.clipPath.split(/[\s(]+/)[3]) || 0) : 0
}

export class Grow {
  p = 1
  private run: { from: number; to: number; anims: Animation[] } | null = null
  private extras: HTMLElement[] = []
  private styled = new Set<HTMLElement>()
  private hidden: HTMLElement | null = null
  private frame: (p: number) => Frame = () => []

  private parts: GrowParts
  private pane: boolean
  constructor(parts: GrowParts, pane: boolean) { this.parts = parts; this.pane = pane }

  private now() {
    const r = this.run
    return r ? mix(r.from, r.to, r.anims[0]?.effect?.getComputedTiming().progress ?? 1) : this.p
  }

  private stop() {
    if (!this.run) return
    this.p = this.now()
    const { anims } = this.run
    this.run = null
    for (const a of anims) a.cancel()
  }

  /** The card behind shows again. */
  showCard() { if (this.hidden) this.hidden.style.visibility = ''; this.hidden = null }

  /** Back to a plain open note, with nothing of the animation left on it. */
  clear() {
    this.stop()
    for (const el of this.styled) { el.style.transform = ''; el.style.opacity = ''; el.style.clipPath = '' }
    for (const el of this.extras) el.remove()
    this.extras = []; this.styled.clear()
    delete this.parts.shell.dataset.growing
    delete this.parts.shell.dataset.flying
  }

  /**
   * Measures the way between the open note and `card` (a card, the new-note button, or nothing: the note then just
   * fades away). Keeps where it is on that way.
   */
  aim(card: HTMLElement | null, { round = 22 } = {}) {
    const p = this.now()
    this.clear()
    this.showCard()
    this.p = p
    const { box, inner, header, veil, shell } = this.parts, pane = this.pane
    const P = box.getBoundingClientRect()
    const add = (el: HTMLElement, z: number, parent: HTMLElement = box) => {
      Object.assign(el.style, { position: 'absolute', pointerEvents: 'none', zIndex: String(z) })
      el.setAttribute('aria-hidden', 'true'); el.inert = true
      parent.appendChild(el); this.extras.push(el)
      return el
    }
    // The clip cuts the window's own shadow off, so a stand-in carries it and comes in at the end.
    let shade: HTMLElement | null = null
    if (pane) {
      shade = add(document.createElement('div'), 30, shell.parentElement!)
      Object.assign(shade.style, { position: 'fixed', left: `${P.left}px`, top: `${P.top}px`, width: `${P.width}px`, height: `${P.height}px`,
        borderRadius: getComputedStyle(box).borderRadius, boxShadow: getComputedStyle(box).boxShadow })
      shell.before(shade)
    }
    const topR = parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0, endR = pane ? topR : 0
    const veiled = (p: number) => String(pane ? p : part(p, 0, 0.75))
    shell.dataset.growing = pane ? 'pc' : 'phone'

    const src = card?.getBoundingClientRect()
    if (!card || !src?.width) {
      this.frame = (p) => {
        const i = mix(28, 0, p)
        return [[box, { opacity: String(part(p, 0, 0.7)), clipPath: `inset(${i}px ${i}px ${i}px ${i}px round ${topR}px ${topR}px ${endR}px ${endR}px)` }],
          [header, { opacity: String(part(p, 0.3, 0.9)) }], [veil, { opacity: veiled(p) }], ...(shade ? [[shade, { opacity: String(part(p, 0.6, 1)) }] as [HTMLElement, Styles]] : [])]
      }
      return this.set(p)
    }

    // The part of the card that's in sight: on the phone it may be under the cover or past the screen's end
    const cover = pane ? -Infinity : coverBottom()
    const top = Math.min(Math.max(src.top, cover), src.bottom - 8), bottom = pane ? src.bottom : Math.max(top + 8, Math.min(src.bottom, P.bottom))
    const cutTop = top > src.top + 1, cutEnd = bottom < src.bottom - 1
    // A card outside the note's own box (the PC's window): the box starts moved over it
    const over = (from: number, to: number, a: number, b: number) => (from < a ? from - a : to > b ? Math.max(to - b, 0) : 0)
    const ox = over(src.left, src.right, P.left, P.right), oy = over(top, bottom, P.top, P.bottom)
    const r = { x: src.left - P.left - ox, y: top - P.top - oy, w: src.width, h: bottom - top }

    // The card's colour, over everything in the box, going as the box opens (on the phone they're the same)
    const face = card.querySelector<HTMLElement>('.card-press') ?? card
    const skin = add(document.createElement('div'), 21)
    Object.assign(skin.style, { inset: '0', background: getComputedStyle(face).backgroundColor })

    // What's on the card, as it was drawn, fading as the note's own text comes in
    const ghost = add(document.createElement('div'), 22), copy = face.cloneNode(true) as HTMLElement
    delete copy.dataset.pressed; delete copy.dataset.touch; delete copy.dataset.pen; copy.removeAttribute('aria-label')
    Object.assign(ghost.style, { left: `${r.x}px`, top: `${src.top - P.top - oy}px`, width: `${src.width}px`, height: `${src.height}px` })
    for (const v of ['--primary', '--fc']) ghost.style.setProperty(v, getComputedStyle(face).getPropertyValue(v))
    Object.assign(copy.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', margin: '0', background: 'none', boxShadow: 'none', scale: '1', transform: 'none', transition: 'none', animation: 'none', visibility: 'visible' })
    ghost.appendChild(copy)

    // The title
    const cardTitle = copy.querySelector<HTMLElement>('[data-card-title]')
    const from = words(face.querySelector('[data-card-title]')), pageTitle = inner.querySelector<HTMLElement>('.ProseMirror > .note-title'), to = words(pageTitle)
    let fly: HTMLElement | null = null, dx = 0, dy = 0, lift = 0, small = 1, sameLines = false
    if (from && to && pageTitle) {
      const t = pageTitle.getBoundingClientRect(), css = getComputedStyle(pageTitle)
      dx = from.x - ox - to.x; dy = from.y - oy - to.y; small = from.size / to.size
      // Scrolled away: it goes to (or comes from) just over the page's top
      lift = Math.max(0, inner.getBoundingClientRect().top - t.height - to.y)
      sameLines = from.lines === 1 && to.lines === 1
      fly = add(document.createElement('div'), 23)
      fly.innerHTML = pageTitle.innerHTML
      fly.dir = 'auto'
      Object.assign(fly.style, { left: `${t.left - P.left}px`, top: `${t.top - P.top}px`, width: `${t.width}px`, fontFamily: css.fontFamily, fontSize: css.fontSize, fontWeight: css.fontWeight, lineHeight: css.lineHeight, letterSpacing: css.letterSpacing, color: css.color, textAlign: 'start',
        unicodeBidi: 'plaintext', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', transformOrigin: `${to.x - t.left}px ${to.y - t.top}px` })
      if (cardTitle && sameLines) cardTitle.style.visibility = 'hidden' // the one travelling is drawn right over it
      shell.dataset.flying = ''
    } else if (card.matches('[data-note-card]')) { dx = r.x; dy = r.y - (inner.getBoundingClientRect().top - P.top) }
    const scrolled = lift > 0
    const textY = scrolled ? r.y - (inner.getBoundingClientRect().top - P.top) : dy

    this.hidden = card.matches('[data-note-card]') ? card : null
    if (this.hidden) this.hidden.style.visibility = 'hidden'

    this.frame = (p) => {
      const L = mix(r.x, 0, p), T = mix(r.y, 0, p), R = mix(P.width - r.x - r.w, 0, p), B = mix(P.height - r.y - r.h, 0, p)
      const a = mix(cutTop ? 0 : round, topR, p), b = mix(cutEnd ? 0 : round, endR, part(p, 0.6, 1))
      const out: Frame = [
        [box, { clipPath: `inset(${T}px ${R}px ${B}px ${L}px round ${a}px ${a}px ${b}px ${b}px)`, ...(pane && { transform: `translate(${mix(ox, 0, p)}px, ${mix(oy, 0, p)}px)` }) }],
        [veil, { opacity: veiled(p) }],
        [header, { opacity: String(part(p, 0.45, 0.95)) }],
        [inner, { opacity: String(part(p, 0.36, 0.85)), transform: `translate(${mix(dx, 0, p)}px, ${mix(textY, 0, p)}px)` }],
        [skin, { opacity: String(1 - part(p, 0.15, 0.6)) }],
        [ghost, { opacity: String(1 - part(p, 0.03, 0.32)), transform: `translate(${mix(0, -dx, p)}px, ${mix(0, lift - dy, p)}px)` }],
      ]
      if (fly) out.push([fly, { transform: `translate(${mix(dx, 0, p)}px, ${mix(dy, lift, p)}px) scale(${mix(small, 1, p)})`, opacity: String(sameLines ? 1 : part(p, 0.03, 0.32)) }])
      if (shade) out.push([shade, { opacity: String(part(p, 0.6, 1)) }])
      return out
    }
    this.set(p)
  }

  /** Right there, with no motion (a finger is moving it). */
  set(p: number) {
    this.stop()
    this.p = p
    for (const [el, s] of this.frame(p)) { Object.assign(el.style, s); this.styled.add(el) }
  }

  /** From wherever it is to `to`. True once there; false if something else took over. */
  async play(to: number, duration: number, { settle = false } = {}) {
    this.stop()
    const from = this.p, frames = Array.from({ length: STEPS + 1 }, (_, i) => this.frame(mix(from, to, i / STEPS)))
    const anims = frames[0].map(([el], i) => el.animate(frames.map((f) => f[i][1] as Keyframe), { duration, easing: settle ? EASE_OUT : EASE_OPEN, fill: 'both' }))
    const run = this.run = { from, to, anims }
    try { await Promise.all(anims.map((a) => a.finished)) } catch { return false }
    if (this.run !== run) return false
    this.set(to)
    return true
  }
}

/** PC: the cards around the note, so that those which move as it closes glide there instead of jumping. */
export function watchCards() {
  const cards = () => [...document.querySelectorAll<HTMLElement>('[data-note-card]')]
  const was = new Map(cards().map((el) => [el, el.getBoundingClientRect()]))
  return () => {
    for (const el of cards()) {
      const a = was.get(el), b = el.getBoundingClientRect()
      if (!a || (Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1)) continue
      el.animate({ translate: [`${a.left - b.left}px ${a.top - b.top}px`, '0px 0px'] }, { duration: 340, easing: EASE_OPEN })
    }
  }
}
