import React from 'react'

// The handle at the top of a bottom sheet. It is also the generous touch zone
// that starts a swipe-down (see useSheetDrag). `always` keeps it on desktop
// too; by default it is a phone-only affordance.
export default function SheetGrabber({ drag, always = false, className = '' }) {
  return (
    <div {...(drag?.handleProps || {})} className={`flex justify-center pt-2.5 pb-2 shrink-0 ${always ? '' : 'sm:hidden'} ${className}`} aria-hidden="true">
      <div className="h-1 w-9 rounded-full bg-overlay/20" />
    </div>
  )
}
