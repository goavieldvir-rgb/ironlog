import React, { useEffect, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext.jsx'

// A list row that slides aside to show a Delete button. A shortcut only: the
// row's own tap (open, then delete there) keeps working, which is also the
// way for a keyboard or screen reader.
//
// - The swipe goes toward the start of the line: left in English, right in
//   Hebrew, so the button appears at the end of the row either way.
// - It only reveals the button; nothing is deleted until that is tapped.
// - A touch that starts at the screen edge is left alone: on an iPhone that
//   is the system's "back" swipe.
// - Up-and-down movement stays the page's scroll (touch-action: pan-y).

const REVEAL = 88 // px, the Delete button's width
const EDGE = 24 // px from either screen edge that never starts a swipe
const SLOP = 10 // px before a touch counts as a swipe rather than a tap

// One row open at a time: opening one closes the last.
let closeOpenRow = null

export default function SwipeRow({ onDelete, deleteLabel, hint = false, children }) {
  const { t, dir } = useLanguage()
  const sign = dir === 'rtl' ? 1 : -1 // which way the content slides
  const [offset, setOffset] = useState(0) // 0 (closed) to REVEAL (open)
  const [dragging, setDragging] = useState(false)
  const drag = useRef(null)
  const moved = useRef(false)
  const rowRef = useRef(null)
  const open = offset >= REVEAL

  const close = () => setOffset(0)
  useEffect(() => {
    if (!open) return
    closeOpenRow?.()
    closeOpenRow = close
    // A tap anywhere else, or scrolling the page, puts the row back.
    const onDown = (e) => !rowRef.current?.contains(e.target) && close()
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('scroll', close, { passive: true })
    return () => {
      if (closeOpenRow === close) closeOpenRow = null
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('scroll', close)
    }
  }, [open])

  // Shown once per phone: the first row slides a little and back, so the
  // swipe can be found without reading about it.
  const [peek, setPeek] = useState(false)
  useEffect(() => {
    if (!hint) return
    let seen = true
    try {
      seen = localStorage.getItem('ironlog:swipeHint') === '1'
    } catch {
      /* storage blocked: no hint */
    }
    if (seen || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    // Marked as shown only once it has moved, so leaving the page before
    // then doesn't use it up.
    const on = setTimeout(() => {
      setPeek(true)
      try {
        localStorage.setItem('ironlog:swipeHint', '1')
      } catch {
        /* shown again next time */
      }
    }, 700)
    const off = setTimeout(() => setPeek(false), 1500)
    return () => {
      clearTimeout(on)
      clearTimeout(off)
    }
  }, [hint])

  function onPointerDown(e) {
    // A second finger never takes over a swipe that is under way.
    if (!e.isPrimary) return
    moved.current = false
    if (e.pointerType === 'mouse') return
    if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: offset, active: false }
  }
  function onPointerMove(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = (e.clientX - d.x) * sign // positive = toward open
    const dy = e.clientY - d.y
    if (!d.active) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) {
        drag.current = null // a scroll, not a swipe
        return
      }
      if (Math.abs(dx) < SLOP) return
      d.active = true
      moved.current = true
      setDragging(true)
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* the pointer is already gone */
      }
    }
    setOffset(Math.max(0, Math.min(REVEAL, d.from + dx)))
  }
  function endDrag(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!d.active) return
    setDragging(false)
    // Past halfway it opens; a cancelled touch goes back where it started.
    setOffset((o) => (e.type === 'pointercancel' ? d.from : o > REVEAL / 2 ? REVEAL : 0))
  }
  // The tap that ends a swipe must not also open the row; a tap on an open
  // row just closes it.
  function onClickCapture(e) {
    if (moved.current || open) {
      e.preventDefault()
      e.stopPropagation()
      if (!moved.current) close()
      moved.current = false
    }
  }

  const shift = offset || (peek ? 28 : 0)
  const shut = shift === 0 && !dragging
  return (
    <li ref={rowRef} className="relative overflow-hidden">
      <button
        type="button"
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        aria-label={deleteLabel}
        onClick={() => {
          close()
          onDelete()
        }}
        // Hidden while the row is shut (after it has slid back), so no red
        // shows through the list's rounded corners.
        style={{ width: REVEAL, opacity: shut ? 0 : 1, transition: shut ? 'opacity 0s linear 180ms' : 'none' }}
        className="absolute inset-y-0 end-0 flex flex-col items-center justify-center gap-0.5 bg-red-600 text-white text-[12px] font-semibold"
      >
        <Trash2 size={18} aria-hidden="true" />
        {t('nutrition.swipeDelete')}
      </button>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={onClickCapture}
        style={{ transform: `translateX(${sign * shift}px)`, touchAction: 'pan-y', transition: dragging ? 'none' : shut ? 'transform 180ms ease-out, background-color 0s linear 180ms' : 'transform 180ms ease-out' }}
        // See-through like its card while shut. Solid while it slides, and
        // until it has slid back, so the red never shows through the text.
        className={`relative ${shut ? 'bg-transparent' : 'bg-surface'}`}
      >
        {children}
      </div>
    </li>
  )
}
