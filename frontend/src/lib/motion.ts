// Motion tokens shared by every screen. Used tens of times a day, so short and quiet: strong ease-out,
// interruptible. Sheets and the drawer use the iOS drawer curve.
export const EASE = [0.23, 1, 0.32, 1] as const
export const DRAWER_EASE = [0.32, 0.72, 0, 1] as const
export const SIZE = { duration: 0.24, ease: EASE }
export const FADE = { duration: 0.16, ease: EASE }
