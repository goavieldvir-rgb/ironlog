// Swipe down to close, for a bottom sheet on a phone.
//
//   const drag = useSheetDrag(onClose)
//   <div ref={drag.panelRef} ...>            the sheet panel (moves with the finger)
//     <SheetGrabber drag={drag} />            or spread {...drag.handleProps} on a header
//
// Only the handle zone (grabber, header) starts a drag, never the scrolling
// content or a control, so vertical scrolling is never fought. Past ~90px, or
// a quick flick, the sheet slides away and onClose() runs; otherwise it
// springs back. With reduced motion it closes or snaps back without animation.
// `canClose` (optional) can refuse the close, for a form with unsaved edits;
// the sheet then springs back. Not active from the `sm` breakpoint up, where
// sheets are centred dialogs.
import { useEffect, useMemo, useRef } from 'react'

const DISTANCE = 90 // px dragged down that closes
const FLICK = 0.5 // px per ms that closes after a short drag
const MS = 220
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)' // --ease-sheet
const SKIP = 'button,a,input,textarea,select,label,[role="button"],[data-no-sheet-drag]'

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const phone = () => !window.matchMedia?.('(min-width: 640px)').matches

export function useSheetDrag(onClose, { canClose } = {}) {
  const panelRef = useRef(null)
  const cb = useRef({ onClose, canClose })
  cb.current = { onClose, canClose }
  const st = useRef(null)
  const timers = useRef(new Set())
  // A sheet that goes away mid-animation must not close a second time later.
  useEffect(() => () => {
    timers.current.forEach((id) => window.clearTimeout(id))
    timers.current.clear()
  }, [])

  return useMemo(() => {
    const later = (fn, ms) => {
      const id = window.setTimeout(() => {
        timers.current.delete(id)
        fn()
      }, ms)
      timers.current.add(id)
    }
    const animate = (el, to, done) => {
      if (reduced()) {
        el.style.transition = 'none'
        el.style.transform = to
        done?.()
        return
      }
      el.style.transition = `transform ${MS}ms ${EASE}`
      el.style.transform = to
      if (done) later(done, MS)
    }
    const reset = (el) => {
      if (!el.isConnected) return
      animate(el, '', () => {
        el.style.transition = ''
        el.style.transform = ''
      })
    }

    const onTouchStart = (e) => {
      const el = panelRef.current
      if (!el || !phone() || e.touches.length !== 1 || st.current?.closing) return
      if (e.target.closest?.(SKIP)) return
      const y = e.touches[0].clientY
      st.current = { y0: y, dy: 0, last: y, lastT: e.timeStamp, v: 0 }
    }
    const onTouchMove = (e) => {
      const s = st.current
      const el = panelRef.current
      if (!s || !el || s.closing) return
      const y = e.touches[0].clientY
      const dt = e.timeStamp - s.lastT
      if (dt > 0) s.v = (y - s.last) / dt
      s.last = y
      s.lastT = e.timeStamp
      // Dragging up never lifts the sheet; a little resistance keeps it alive.
      s.dy = Math.max(0, y - s.y0)
      // The opening animation would otherwise hold the sheet in place.
      el.style.animation = 'none'
      el.style.transition = 'none'
      el.style.transform = `translateY(${s.dy}px)`
    }
    const onTouchEnd = (e) => {
      const s = st.current
      const el = panelRef.current
      if (!s || !el || s.closing) return
      const { onClose: close, canClose: can } = cb.current
      // A touch the phone took away (a call, a system gesture) never closes.
      const cancelled = e?.type === 'touchcancel'
      if (!cancelled && (s.dy > DISTANCE || (s.dy > 12 && s.v > FLICK))) {
        if (can && !can()) {
          st.current = null
          reset(el)
          return
        }
        s.closing = true
        animate(el, 'translateY(100%)', () => {
          // If the sheet refused to go (a guard in onClose) or closing
          // failed, bring it back.
          later(() => {
            st.current = null
            if (el.isConnected) reset(el)
          }, 60)
          close()
        })
      } else {
        st.current = null
        if (s.dy > 0) reset(el)
      }
    }

    return {
      panelRef,
      handleProps: {
        onTouchStart,
        onTouchMove,
        onTouchEnd,
        onTouchCancel: onTouchEnd,
        // The browser must not take the gesture for scrolling or pull-to-refresh.
        style: { touchAction: 'none' },
      },
    }
  }, [])
}
