import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GripVertical, Link2 } from 'lucide-react'

// Press and hold an exercise card, then drag, to change the order of the
// workout.
//
// The cards themselves are tall (a row per set), so dragging one past the
// others would mean pushing it through several screens. Instead, holding a
// card opens a short list of just the exercise names over the page; the held
// one follows the finger and the others step aside. Letting go drops it.
//
// What keeps it from firing by accident:
//   - the finger has to rest for HOLD_MS without moving more than SLOP, so a
//     scroll (which moves at once) never starts a drag;
//   - a press that starts on something with its own job (a number box, a
//     button, the three-dot menu, a link) is left alone.
const HOLD_MS = 420
const SLOP = 10
const ROW = 56
const PITCH = 64
const TOP_PAD = 76 // plus the phone's notch, see safeTop()
const BOTTOM_PAD = 28
const EDGE = 56 // how close to the top/bottom the finger scrolls a long list
const INTERACTIVE =
  'input,textarea,select,button,a,label,summary,video,[role="button"],[role="menu"],[role="menuitem"],[role="dialog"],[contenteditable="true"],[data-no-reorder]'

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

// Where the list of names may sit on the screen. A short list stays put; a
// list taller than the screen can slide between `lo` and `hi`.
function bounds(count, top) {
  const total = count * PITCH - (PITCH - ROW)
  const a = top
  const b = window.innerHeight - BOTTOM_PAD - total
  return { lo: Math.min(a, b), hi: Math.max(a, b), scrolls: b < a, total }
}

// The held row's top edge inside the list, and the slot it is over.
function place(d, count) {
  const { total } = bounds(count, d.top)
  const screenY = d.listTop0 + d.from * PITCH + (d.y - d.startY)
  const rowY = clamp(screenY - d.listTop, 0, total - ROW)
  return { rowY, over: clamp(Math.round(rowY / PITCH), 0, count - 1) }
}

// The height of the phone's notch / status bar, which the hint sits below.
function safeTop() {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;top:0;visibility:hidden;padding-top:env(safe-area-inset-top)'
  document.body.appendChild(probe)
  const px = parseFloat(getComputedStyle(probe).paddingTop) || 0
  probe.remove()
  return px
}

// The list itself. It keeps the drag's position in its own state, so a moving
// finger redraws these few rows and not the whole workout behind them.
function ReorderLayer({ items, hint, bind }) {
  const [drag, setDrag] = useState(null)
  useLayoutEffect(() => {
    bind.current = setDrag
    return () => {
      bind.current = null
    }
  }, [bind])
  if (!drag || drag.from >= items.length) return null
  const { rowY, over } = place(drag, items.length)
  return createPortal(
    <div className="reorder-overlay fixed inset-0 z-[60] bg-ink/95 backdrop-blur-sm touch-none select-none" data-reorder-overlay>
      <p className="absolute z-20 top-0 inset-x-0 px-6 pt-[calc(env(safe-area-inset-top)+22px)] pb-3 bg-ink text-center text-[13px] leading-[18px] text-chalkdim">{hint}</p>
      <div className="absolute inset-0 mx-auto max-w-md">
        {items.map((it, i) => {
          const held = i === drag.from
          // Everyone else keeps their order and steps around the held row.
          const j = i < drag.from ? i : i - 1
          const y = held ? rowY : (j >= over ? j + 1 : j) * PITCH
          return (
            <div
              key={it.key}
              data-reorder-row={held ? 'held' : ''}
              className={`reorder-row absolute inset-x-4 top-0 flex items-center gap-2.5 rounded-2xl ps-3 pe-4 ${
                held ? 'reorder-held z-10 bg-surface2 ring-2 ring-accent shadow-2xl' : 'bg-surface'
              }`}
              style={{ height: ROW, transform: `translateY(${drag.listTop + y}px)${held ? ' scale(1.03)' : ''}` }}
            >
              <GripVertical size={18} className={`shrink-0 ${held ? 'text-accent' : 'text-chalkdim'}`} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">{it.name}</span>
              {it.linked && <Link2 size={14} className="shrink-0 text-chalkdim" aria-hidden="true" />}
            </div>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}

// items: [{ key, name, linked }] in workout order.
// onMove(from, to) is called once, on drop, and only when the place changed.
export function useEntryReorder({ items, onMove, enabled = true, hint }) {
  const layer = useRef(null)
  const dragRef = useRef(null)
  const gesture = useRef(null)
  const live = useRef({})
  live.current = { items, onMove, enabled }

  function update(next) {
    dragRef.current = next
    layer.current?.(next)
  }

  function endGesture() {
    const g = gesture.current
    if (!g) return
    gesture.current = null
    clearTimeout(g.timer)
    cancelAnimationFrame(g.raf)
    g.off.forEach((off) => off())
  }

  function finish(commit) {
    const d = dragRef.current
    endGesture()
    if (!d) return
    update(null)
    const count = live.current.items.length
    if (!commit || d.from >= count) return
    const { over } = place(d, count)
    if (over !== d.from) live.current.onMove(d.from, over)
  }

  function begin(index) {
    const g = gesture.current
    const count = live.current.items.length
    if (!g || !live.current.enabled || index >= count) return endGesture()
    // Put the keyboard away: the list covers the page.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    window.getSelection?.()?.removeAllRanges?.()
    if (navigator.vibrate) navigator.vibrate(12)
    const top = TOP_PAD + safeTop()
    const { lo, hi, scrolls } = bounds(count, top)
    const listTop = clamp(g.y - index * PITCH - ROW / 2, lo, hi)
    update({ from: index, startY: g.y, y: g.y, listTop0: listTop, listTop, top })
    if (!scrolls) return
    // A list longer than the screen slides while the finger rests near an edge.
    const step = () => {
      const d = dragRef.current
      if (!d || !gesture.current) return
      const b = bounds(live.current.items.length, d.top)
      let dy = 0
      if (d.y < d.top + EDGE) dy = 7
      else if (d.y > window.innerHeight - BOTTOM_PAD - EDGE) dy = -7
      const next = clamp(d.listTop + dy, b.lo, b.hi)
      if (next !== d.listTop) update({ ...d, listTop: next })
      gesture.current.raf = requestAnimationFrame(step)
    }
    g.raf = requestAnimationFrame(step)
  }

  function onPointerDown(index, e) {
    if (!live.current.enabled || live.current.items.length < 2) return
    if (gesture.current || dragRef.current) return
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
    // Pop-ups opened from a card (a tip, the clip player) are drawn elsewhere
    // on the page but still report their presses to the card. Not ours.
    if (!e.currentTarget.contains(e.target)) return
    if (e.target.closest?.(INTERACTIVE)) return

    const id = e.pointerId
    const g = { x: e.clientX, y: e.clientY, off: [], timer: null, raf: 0 }
    gesture.current = g
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts)
      g.off.push(() => target.removeEventListener(type, fn, opts))
    }
    on(window, 'pointermove', (ev) => {
      if (ev.pointerId !== id) return
      const d = dragRef.current
      if (d) return update({ ...d, y: ev.clientY })
      // Moving before the hold is up is a scroll or a swipe, not a drag.
      if (Math.hypot(ev.clientX - g.x, ev.clientY - g.y) > SLOP) endGesture()
    })
    on(window, 'pointerup', (ev) => ev.pointerId === id && finish(true))
    on(window, 'pointercancel', (ev) => ev.pointerId === id && finish(false))
    on(window, 'blur', () => finish(false))
    on(window, 'keydown', (ev) => ev.key === 'Escape' && finish(false))
    // The page scrolling under a resting finger also calls the hold off.
    on(window, 'scroll', () => !dragRef.current && endGesture(), { passive: true, capture: true })
    // Android's long-press menu would otherwise open on top of the list.
    on(window, 'contextmenu', (ev) => ev.preventDefault(), { capture: true })
    g.timer = setTimeout(() => begin(index), HOLD_MS)
  }

  // Leaving the screen, or the list changing under the drag, calls it off.
  useEffect(() => () => {
    endGesture()
    dragRef.current = null
  }, [])
  // Once the list is open the finger moves the row, not the page. This has to
  // be a real (non-passive) listener to be allowed to stop the scroll, and it
  // is in place before the finger lands: some phones decide at the first touch
  // whether a page may be held still.
  useEffect(() => {
    const hold = (ev) => dragRef.current && ev.cancelable && ev.preventDefault()
    document.addEventListener('touchmove', hold, { passive: false })
    return () => document.removeEventListener('touchmove', hold, { passive: false })
  }, [])
  const keys = items.map((it) => it.key).join()
  useEffect(() => {
    if (dragRef.current) finish(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, enabled])

  const pressProps = (index) => ({ onPointerDown: (e) => onPointerDown(index, e) })

  const overlay = <ReorderLayer items={items} hint={hint} bind={layer} />

  return { pressProps, overlay }
}
