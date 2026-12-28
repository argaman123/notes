import { useEffect, useState } from 'react'

/** Diagnostics for keyboard/viewport issues. ?debug=1 turns it on (remembered, so it also shows
 *  in the Home Screen app), ?debug=0 turns it off. */
export const DEBUG = (() => {
  const q = new URLSearchParams(location.search).get('debug')
  try {
    if (q !== null) localStorage.setItem('debug', q)
    return localStorage.getItem('debug') === '1'
  } catch { return q === '1' }
})()

const log: string[] = []
export function dlog(msg: string) {
  if (!DEBUG) return
  const t = (performance.now() / 1000).toFixed(2)
  log.unshift(`${t} ${msg}`)
  log.length = Math.min(log.length, 14)
}

export function DebugOverlay({ extra }: { extra: Record<string, unknown> }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!DEBUG) return
    const vv = window.visualViewport
    const ev = (name: string) => (e: Event) => {
      const t = e.target as HTMLElement | null
      dlog(`${name} ${t?.tagName ?? ''}${t?.getAttribute?.('aria-label') ? `[${t.getAttribute('aria-label')}]` : ''}`)
    }
    const onVv = (e: Event) => dlog(`vv.${e.type} h=${Math.round(vv!.height)} top=${Math.round(vv!.offsetTop)}`)
    const handlers: [EventTarget, string, EventListener][] = [
      [document, 'pointerdown', ev('pdown')], [document, 'pointerup', ev('pup')],
      [document, 'focusin', ev('focus')], [document, 'focusout', ev('blur')],
      [window, 'scroll', () => dlog(`win.scroll y=${window.scrollY}`)],
    ]
    if (vv) handlers.push([vv, 'resize', onVv], [vv, 'scroll', onVv])
    handlers.forEach(([t, n, h]) => t.addEventListener(n, h, true))
    const id = window.setInterval(() => tick((n) => n + 1), 100)
    return () => { handlers.forEach(([t, n, h]) => t.removeEventListener(n, h, true)); window.clearInterval(id) }
  }, [])
  if (!DEBUG) return null
  const vv = window.visualViewport
  const lines = [
    `inner=${window.innerHeight} vv.h=${Math.round(vv?.height ?? 0)} vv.top=${Math.round(vv?.offsetTop ?? 0)} scrollY=${window.scrollY}`,
    `standalone=${(navigator as unknown as { standalone?: boolean }).standalone ?? matchMedia('(display-mode: standalone)').matches}`,
    `active=${document.activeElement?.className?.toString().slice(0, 24) || document.activeElement?.tagName}`,
    ...Object.entries(extra).map(([k, v]) => `${k}=${String(v)}`),
    '—',
    ...log,
  ]
  return (
    <pre className="pointer-events-none fixed top-[48px] left-1 z-[100] m-0 max-w-[70vw] rounded bg-black/80 p-1 font-mono text-[9px] leading-tight text-lime-300">
      {lines.join('\n')}
    </pre>
  )
}
