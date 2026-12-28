import { Lock, ScanFace } from 'lucide-react'
import { useState } from 'react'
import { PasswordField } from '@/auth/SignIn'
import { faceIdName } from '@/auth/faceid'
import { ApiError } from '@/lib/api'
import { faceIdHere, unlockWithFaceId, unlockWithPassword } from '@/lib/lock'

/**
 * In place of a locked folder's cards, or a locked note's text: Face ID (already asked for on the tap that
 * opened it), or the password.
 */
export function LockScreen({ id, name, hint }: { id: string; name: string; hint?: string }) {
  const [usePassword, setUsePassword] = useState(!faceIdHere())
  const [error, setError] = useState('')
  const password = async (pw: string) => {
    setError('')
    try { await unlockWithPassword(id, pw) } catch (e) { setError(e instanceof ApiError ? e.message : 'No connection'); throw e }
  }
  return (
    <div className="anim-rise flex flex-col items-center gap-3 px-6 pt-[14vh] text-center">
      <div className="flex size-16 items-center justify-center rounded-[19px] bg-surface-2 text-primary"><Lock className="size-[30px]" /></div>
      {name && <bdi className="text-[20px] font-bold">{name}</bdi>}
      {hint && <p className="-mt-1 text-[14px] text-muted-foreground">{hint}</p>}
      <div className="mt-2 flex w-full max-w-[340px] flex-col items-center gap-2.5">
        {!usePassword && (
          <>
            <button type="button" onClick={() => void unlockWithFaceId(id)}
              className="flex h-[50px] items-center gap-2 rounded-2xl bg-primary px-[22px] font-semibold text-primary-foreground transition-[scale] duration-150 active:scale-[0.97]">
              <ScanFace className="size-5" />Unlock with {faceIdName()}
            </button>
            <button type="button" onClick={() => setUsePassword(true)} className="h-11 text-[15px] font-medium text-primary transition-[scale,opacity] duration-150 active:scale-[0.97] active:opacity-70">Use password instead</button>
          </>
        )}
        {usePassword && <div className="anim-rise w-full"><PasswordField placeholder="Password" autoComplete="current-password" onSubmit={password} /></div>}
        <p className="min-h-[18px] text-[13.5px] text-destructive" role="alert">{error}</p>
      </div>
    </div>
  )
}
