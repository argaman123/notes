import { ArrowRight, ScanFace } from 'lucide-react'
import { motion, useAnimate } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, api, type AuthState } from '@/lib/api'
import { primeKeyboard } from '@/lib/keyboard'
import { EASE } from '@/lib/motion'
import { useVisualViewport } from '@/lib/use-visual-viewport'
import { cancelled, faceIdAvailable, faceIdName, signInWithFaceId } from './faceid'

const message = (e: unknown) => e instanceof ApiError ? e.message : 'No connection'

/** The password field: one bubble, the field joined to a teal arrow (like search joined to its ✕). */
export function PasswordField({ placeholder, autoComplete, onSubmit, inputRef }: {
  placeholder: string; autoComplete: string; onSubmit: (pw: string) => Promise<void>
  inputRef?: React.RefObject<HTMLInputElement | null>
}) {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [scope, animate] = useAnimate<HTMLFormElement>()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pw || busy) return
    setBusy(true)
    try { await onSubmit(pw) } catch { void animate(scope.current, { transform: ['translateX(0px)', 'translateX(-7px)', 'translateX(6px)', 'translateX(-3px)', 'translateX(0px)'] }, { duration: 0.32, ease: EASE }) }
    setBusy(false)
  }
  return (
    <form ref={scope} onSubmit={submit} className="relative flex h-[54px] w-full overflow-hidden rounded-2xl bg-surface-2">
      {/* So the Passwords app saves it under a name instead of asking for one */}
      <input type="text" name="username" autoComplete="username" value="Notes" readOnly tabIndex={-1} aria-hidden className="pointer-events-none absolute size-px opacity-0" />
      <input
        ref={inputRef}
        type="password"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete={autoComplete}
        enterKeyHint="go"
        className="h-full min-w-0 flex-1 bg-transparent px-4 text-[16px] text-foreground caret-primary outline-none placeholder:text-muted-foreground"
      />
      <button type="submit" aria-label="Sign in" disabled={!pw || busy} onPointerDown={(e) => e.preventDefault()}
        className="flex size-[54px] shrink-0 items-center justify-center bg-primary text-primary-foreground transition-[opacity,scale] duration-150 active:scale-[0.94] disabled:opacity-40">
        <ArrowRight className="size-[22px]" strokeWidth={2.4} />
      </button>
    </form>
  )
}

/**
 * Signing in on a device: Face ID first; the password field opens only on
 * request. The first time ever, it asks for a new password instead.
 */
export function SignIn({ state, onSignedIn }: { state: AuthState | null; onSignedIn: (via: 'password' | 'faceid' | 'setup') => void }) {
  const vp = useVisualViewport()
  const [canFaceId, setCanFaceId] = useState(false)
  useEffect(() => { void faceIdAvailable().then(setCanFaceId) }, [])
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const first = state !== null && !state.hasPassword
  const faceFirst = !first && canFaceId && (state?.passkeys ?? 0) > 0

  const password = async (pw: string) => {
    setError('')
    try {
      await api(first ? '/auth/setup' : '/auth/login', { password: pw })
      onSignedIn(first ? 'setup' : 'password')
    } catch (e) { setError(message(e)); throw e }
  }
  const faceId = async () => {
    setError('')
    try { await signInWithFaceId(); onSignedIn('faceid') } catch (e) { if (!cancelled(e)) setError(message(e)) }
  }

  return (
    <div className="fixed inset-x-0 top-0 flex flex-col items-center justify-center bg-background px-[22px]"
      style={{ height: vp.height, transform: `translateY(${vp.offsetTop}px)` }}>
      <div className="flex w-full max-w-[380px] flex-col items-center gap-2.5">
        {/* The app icon's mark (Lines), on a dark tile */}
        <div className="flex size-16 flex-col justify-center gap-[5px] rounded-[19px] bg-surface px-[15px]">
          <span className="h-[6.5px] w-full rounded-full bg-primary" /><span className="h-[5px] w-full rounded-full bg-[#d9d9d9]" /><span className="h-[5px] w-[65%] rounded-full bg-[#d9d9d9]" />
        </div>
        <h1 className="text-[34px] font-bold tracking-[-0.6px]">Notes</h1>
        <p className="text-[14px] text-muted-foreground">{first ? 'Choose a password for your notes' : 'Welcome back'}</p>
        <div className="mt-[18px] flex w-full flex-col items-center gap-2.5">
          {first ? (
            state?.canSetup
              ? <PasswordField placeholder="New password" autoComplete="new-password" onSubmit={password} />
              : <p className="text-center text-[14px] text-muted-foreground">Open Notes from home or over Tailscale the first time.</p>
          ) : faceFirst ? (
            <>
              <button type="button" onClick={faceId}
                className="flex h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-primary text-[16px] font-semibold text-primary-foreground transition-[scale] duration-150 active:scale-[0.97]">
                <ScanFace className="size-[22px]" />Sign in with {faceIdName()}
              </button>
              {/* It opens first, then takes the focus: iOS drops the keyboard for a field that isn't visible yet */}
              <motion.div className="w-full overflow-hidden" initial={false} animate={{ height: showPw ? 54 : 0 }} transition={{ duration: 0.32, ease: EASE }}
                onAnimationComplete={() => { if (showPw) field.current?.focus({ preventScroll: true }) }}>
                <PasswordField placeholder="Password" autoComplete="current-password" onSubmit={password} inputRef={field} />
              </motion.div>
              {!showPw && (
                <button type="button" onClick={() => { primeKeyboard(); setShowPw(true) }}
                  className="h-11 text-[15px] font-medium text-primary">Use password instead</button>
              )}
            </>
          ) : (
            <PasswordField placeholder="Password" autoComplete="current-password" onSubmit={password} />
          )}
          <p className="min-h-[18px] text-[13.5px] text-destructive" role="alert">{error}</p>
        </div>
      </div>
    </div>
  )
}
