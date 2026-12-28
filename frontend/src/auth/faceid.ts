import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { api } from '@/lib/api'

/** What this device calls its built-in sign-in: Face ID, Touch ID or Windows Hello. */
export function faceIdName() {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'Face ID'
  if (/Macintosh/.test(ua)) return 'Touch ID'
  if (/Windows/.test(ua)) return 'Windows Hello'
  return 'Face ID'
}

export const deviceName = () => /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Macintosh/.test(navigator.userAgent) ? 'Mac' : 'computer'

export async function faceIdAvailable() {
  try { return browserSupportsWebAuthn() && await platformAuthenticatorIsAvailable() } catch { return false }
}

/** Adds this device's Face ID (a passkey) to the account. Must start inside a tap. */
export async function turnOnFaceId() {
  const optionsJSON = await api<Parameters<typeof startRegistration>[0]['optionsJSON']>('/auth/passkey/register/options', {})
  const credential = await startRegistration({ optionsJSON })
  await api('/auth/passkey/register/verify', { credential, label: `${faceIdName()} · ${deviceName()}` })
}

export async function signInWithFaceId() {
  const optionsJSON = await api<Parameters<typeof startAuthentication>[0]['optionsJSON']>('/auth/passkey/login/options', {})
  const credential = await startAuthentication({ optionsJSON })
  await api('/auth/passkey/login/verify', { credential })
}

/** This device's Face ID is already on the account (iOS refuses to add it twice). */
export const alreadyAdded = (e: unknown) => e instanceof Error && e.name === 'InvalidStateError'

/** The person cancelled the system sheet (not an error worth showing). */
export const cancelled = (e: unknown) => e instanceof Error && (e.name === 'NotAllowedError' || e.name === 'AbortError')
