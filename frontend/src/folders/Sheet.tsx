import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { createContext, use, type CSSProperties, type ReactNode } from 'react'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import { useWide } from '@/lib/use-wide'
import { cn } from '@/lib/utils'

const AsDialog = createContext(false)

/**
 * The app's sheet. On the phone, a bottom sheet (Base UI drawer: swipe down to close); `lift` is the keyboard's
 * height while a field in it is typed in, so its contents sit above the keyboard. On the PC, a centred window
 * (Base UI dialog), as a desktop app would show it.
 */
export function Sheet({ open, onClose, children, lift = 0, onOpened, tall }: {
  open: boolean; onClose: () => void; children: ReactNode
  lift?: number
  /** Phone: as tall as a sheet goes (the screen less 6rem), so a growing part inside (the folder icons) shows more. */
  tall?: boolean
  /** Once it has fully arrived. */
  onOpened?: () => void
}) {
  const wide = useWide()
  if (wide) return (
    <AsDialog value>
      <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o) onClose() }} onOpenChangeComplete={(o) => { if (o) onOpened?.() }}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/60 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <DialogPrimitive.Popup initialFocus={false} finalFocus={false}
            className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-4rem)] w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-[22px] bg-background pt-4 pb-4 text-foreground outline-none transition-[opacity,scale] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0">
            {children}
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </AsDialog>
  )
  return (
    <Drawer open={open} onOpenChange={(o) => { if (!o) onClose() }} onOpenChangeComplete={(o) => { if (o) onOpened?.() }}
>
      <DrawerContent
        style={tall ? ({ '--drawer-content-height': 'calc(100dvh - 6rem)' } as CSSProperties) : undefined}
        initialFocus={false}
        finalFocus={false}
        className="rounded-t-[26px] border-t-0 bg-background text-foreground shadow-[0_-1px_0_var(--seam),0_-6px_18px_rgba(0,0,0,.2)] sm:mx-auto sm:max-w-[440px]"
      >
        <div className="mx-auto mt-2 mb-1 h-[5px] w-[38px] shrink-0 rounded-full bg-[#394049]" />
        {children}
        <div
          className="shrink-0"
          style={{ height: lift ? `${lift}px` : 'max(16px, env(safe-area-inset-bottom))', transition: 'height 0.35s cubic-bezier(0.32, 0.72, 0, 1)' }}
        />
      </DrawerContent>
    </Drawer>
  )
}

/** The sheet's title (the drawer's or the dialog's, whichever it is). */
export function SheetTitle({ className, children }: { className?: string; children: ReactNode }) {
  return use(AsDialog)
    ? <DialogPrimitive.Title className={cn(className)}>{children}</DialogPrimitive.Title>
    : <DrawerTitle className={className}>{children}</DrawerTitle>
}
