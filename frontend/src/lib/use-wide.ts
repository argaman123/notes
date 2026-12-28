import { useSyncExternalStore } from 'react'

/** The PC layout (sidebar, three columns, notes as a centred panel) from this width up. */
const query = typeof matchMedia !== 'undefined' ? matchMedia('(min-width: 900px)') : null
export const useWide = () => useSyncExternalStore(
  (l) => { query?.addEventListener('change', l); return () => query?.removeEventListener('change', l) },
  () => !!query?.matches,
)
