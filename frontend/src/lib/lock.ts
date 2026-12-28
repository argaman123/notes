import { startAuthentication } from '@simplewebauthn/browser'
import { useSyncExternalStore } from 'react'
import { api } from './api'
import { setLocked } from './notes'

/**
 * Locked folders and notes (by id) open with Face ID (a local check against this device's passkey) or, where Face ID isn't
 * set up, the account password. They lock again whenever the app goes to the background.
 */
let open = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => { open = new Set(open); listeners.forEach((l) => l()) }
export const useUnlocked = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => open)
export const markUnlocked = (id: string) => {
  open.add(id); emit()
  if (unlockToRemove.delete(id)) void setLocked([id], false)
}
/** "Remove lock" without Face ID here: the lock comes off once the note is unlocked with the password. */
const unlockToRemove = new Set<string>()
export const removeLockOnUnlock = (id: string) => { unlockToRemove.add(id) }

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && open.size) { open.clear(); emit() }
})

/** Face ID was added on this device (so it can be asked for here). */
export const faceIdHere = () => { try { return localStorage.getItem('faceIdAdded') === '1' } catch { return false } }

const challenge = () => {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Asks for Face ID; true when it confirmed it's you. Must start inside a tap. */
export async function unlockWithFaceId(id: string) {
  try {
    await startAuthentication({ optionsJSON: { challenge: challenge(), rpId: location.hostname, userVerification: 'required', allowCredentials: [] } })
    markUnlocked(id)
    return true
  } catch {
    return false
  }
}

/** Checks the password with the server (throws with its message when wrong). */
export async function unlockWithPassword(id: string, password: string) {
  await api('/auth/check', { password })
  markUnlocked(id)
}
