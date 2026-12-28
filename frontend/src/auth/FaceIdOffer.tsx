import { ScanFace } from 'lucide-react'
import { useState } from 'react'
import { SheetTitle } from '@/folders/Sheet'
import { Sheet } from '@/folders/Sheet'
import { ApiError } from '@/lib/api'
import { alreadyAdded, cancelled, deviceName, faceIdName, turnOnFaceId } from './faceid'

/** Asked once, right after the first password sign-in on a device. */
export function FaceIdOffer({ open, onClose, onTurnedOn }: { open: boolean; onClose: () => void; onTurnedOn: () => void }) {
  const [error, setError] = useState('')
  const on = async () => {
    setError('')
    try { await turnOnFaceId(); onTurnedOn(); onClose() } catch (e) {
      if (alreadyAdded(e)) { onTurnedOn(); onClose() } else if (!cancelled(e)) setError(e instanceof ApiError ? e.message : 'No connection')
    }
  }
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="flex flex-col items-center gap-2.5 px-[18px] pt-2 text-center">
        <div className="flex size-16 items-center justify-center rounded-[19px] bg-surface-2 text-primary"><ScanFace className="size-8" strokeWidth={1.8} /></div>
        <SheetTitle className="mt-1 text-[20px] font-bold">Use {faceIdName()} next time?</SheetTitle>
        <p className="text-[14px] text-muted-foreground">Sign in on this {deviceName()} with a glance.</p>
        {error && <p className="text-[13.5px] text-destructive">{error}</p>}
        <div className="mt-2.5 flex w-full gap-2">
          <button type="button" onClick={onClose} className="h-[50px] flex-1 rounded-2xl bg-surface font-medium transition-[scale] active:scale-[0.97]">Not now</button>
          <button type="button" onClick={on} className="h-[50px] flex-1 rounded-2xl bg-primary font-semibold text-primary-foreground transition-[scale] active:scale-[0.97]">Turn on</button>
        </div>
      </div>
    </Sheet>
  )
}
