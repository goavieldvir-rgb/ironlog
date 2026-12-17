import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { ForwardChevron } from './DirectionalIcon.jsx'

// A first-run walkthrough: dims the screen, cuts a lit window around one real
// element at a time (marked with data-tour="key"), and shows a short card
// with a Next button. No library: the spotlight is one fixed box whose huge
// shadow is the dimmed backdrop, so it can glide from target to target.
//
// steps: [{ target, eyebrow, title, body }]. A step whose target isn't on
// screen (no weigh-in card today, desktop has no More button) is skipped, so
// the same list works for every account and screen size. A step with no
// target at all is a plain card in the middle of the dimmed screen, for
// things that have no button to point at.

const PAD = 8 // space between the element and the edge of the lit window
const GAP = 14 // space between the lit window and the card
const EDGE = 16 // the card keeps this far from the screen edges

// One flag per tour ('home', 'workout'), per account, on this device.
const TOUR_KEY = (uid, name) => `ironlog:tour:${name}:${uid}`

// `lapsed`: a trainee who hasn't logged a workout lately (see the home
// screen), who gets the walkthrough once more under its own name.
// A new account: under two weeks old. Older accounts never get the tours
// on their own; Help can still replay the home one.
export function isNewAccount(user) {
  return !!user?.createdAt && Date.now() - new Date(user.createdAt).getTime() < 14 * 864e5
}

// The coach "what's new" tour. Bump the name when there is something new
// to show coaches who already had the coach walkthrough.
export const COACH_NEW_TOUR = 'coach-new-2026-11'

export function tourSeen(uid, name) {
  try { return localStorage.getItem(TOUR_KEY(uid, name)) === 'done' } catch { return true }
}

export function markTourSeen(uid, name) {
  try { localStorage.setItem(TOUR_KEY(uid, name), 'done') } catch { /* private mode: it shows again next time */ }
}

// Only one tour on screen at a time (the home tour and the week editor's
// could otherwise both be due at once).
let activeTours = 0

// Someone typing in a box shouldn't have the cursor pulled into a tour.
function typing() {
  const el = document.activeElement
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

// Opens the named tour once, the first time `ready` turns true, for a new
// trainee's own account (not the coach, not while managing someone).
// `force` opens it anyway (the replay from Help). Returns [open, close];
// closing marks it seen.
//
// With { coach: true } it is for a coach other than the owner instead, of
// any account age: someone the owner has just made a coach is usually an
// existing trainee.
export function useFirstTour(name, ready, force = false, { coach = false, lapsed = false } = {}) {
  const { user } = useAuth()
  const { isAdmin, isCoach, isOwner, actingAs } = useAdmin()
  const [open, setOpen] = useState(false)
  const [retry, setRetry] = useState(0)
  // A tour that found nothing to point at closes without being marked seen,
  // and doesn't try again until the screen is opened again.
  const gaveUp = useRef(false)
  const who = coach ? isCoach && !isOwner : !isAdmin
  const want =
    !!ready && !!user && who && !actingAs && !gaveUp.current && (force || ((coach || lapsed || isNewAccount(user)) && !tourSeen(user.uid, name)))
  useEffect(() => {
    if (!want || open) return
    const id = setTimeout(() => {
      if (activeTours > 0 || typing()) setRetry((n) => n + 1)
      else setOpen(true)
    }, retry ? 1000 : 500)
    return () => clearTimeout(id)
  }, [want, open, retry])
  const close = useCallback(
    (completed, empty) => {
      if (empty) gaveUp.current = true
      else if (user) markTourSeen(user.uid, name)
      setOpen(false)
    },
    [user, name],
  )
  return [open, close]
}

function findTarget(key) {
  // Phone tab bar and desktop header both carry the key; use the one that's shown.
  for (const node of document.querySelectorAll(`[data-tour="${key}"]`)) {
    // A display:contents wrapper has no box of its own; use what it wraps.
    const el = getComputedStyle(node).display === 'contents' ? node.firstElementChild : node
    const r = el?.getBoundingClientRect()
    if (r && r.width > 0 && r.height > 0) return el
  }
  return null
}

function isFixed(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (getComputedStyle(n).position === 'fixed') return true
  }
  return false
}

export default function Tour({ steps, onClose }) {
  const { t, dir } = useLanguage()
  // Steps are checked once, when the tour opens.
  const [shown] = useState(() => steps.filter((s) => !s.target || findTarget(s.target)))
  const [i, setI] = useState(0)
  const [rect, setRect] = useState(null)
  const [cardH, setCardH] = useState(180)
  const cardRef = useRef(null)

  // Count this tour as on screen, and give focus back to wherever it was
  // when the tour closes.
  useEffect(() => {
    activeTours += 1
    const before = document.activeElement
    return () => {
      activeTours -= 1
      if (before && before !== document.body && document.contains(before)) before.focus?.({ preventScroll: true })
    }
  }, [])
  const step = shown[i]
  const last = i === shown.length - 1
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const measure = useCallback(() => {
    const el = step?.target && findTarget(step.target)
    if (!el) return setRect(null)
    const r = el.getBoundingClientRect()
    // Keep the lit window on screen, e.g. for a button in the corner.
    const left = Math.max(4, r.left - PAD)
    const right = Math.min(window.innerWidth - 4, r.right + PAD)
    const top = Math.max(4, r.top - PAD)
    setRect({ top, left, width: right - left, height: r.bottom + PAD - top })
  }, [step])

  // Bring the target on screen, then light it.
  useLayoutEffect(() => {
    const el = step?.target && findTarget(step.target)
    if (!el) return setRect(null)
    if (!isFixed(el)) {
      const r = el.getBoundingClientRect()
      const room = window.innerHeight - cardH - GAP * 2 - 120 // leave space for the card and tab bar
      if (r.top < 24 || r.bottom > room) el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    }
    measure()
  }, [step, measure, cardH, reduce])

  useEffect(() => {
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    // The target can also move or change size on its own (an image loading,
    // a banner appearing above it).
    const el = step?.target && findTarget(step.target)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null
    if (ro) {
      if (el) ro.observe(el)
      ro.observe(document.body)
    }
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      ro?.disconnect()
    }
  }, [measure, step])

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight)
  }, [i, rect?.width])

  // Focus moves into the card so screen readers read the new step and
  // Tab lands on its buttons; the card itself shows no focus ring.
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true })
  }, [i])

  const finish = useCallback((completed, empty = false) => onClose?.(completed, empty), [onClose])
  const next = useCallback(() => (last ? finish(true) : setI((n) => n + 1)), [last, finish])
  const back = useCallback(() => setI((n) => Math.max(0, n - 1)), [])

  // Keys are caught on the way down (capture), before a dialog underneath
  // (the week editor) can act on them: Escape closes only the tour, and Tab
  // stays inside the card.
  useEffect(() => {
    function onKey(e) {
      const fwd = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
      const bwd = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft'
      if (e.key === 'Escape') finish(false)
      else if (e.key === fwd) next()
      else if (e.key === bwd) back()
      else if (e.key === 'Tab') {
        const card = cardRef.current
        const buttons = card ? [...card.querySelectorAll('button')] : []
        if (buttons.length) {
          const at = buttons.indexOf(document.activeElement)
          const to = e.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : at === -1 || at === buttons.length - 1 ? 0 : at + 1
          buttons[to].focus()
        }
        e.preventDefault()
      } else return
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [dir, next, back, finish])

  // Nothing to point at (an empty or failed screen): don't show an empty tour.
  useEffect(() => {
    if (shown.length === 0) finish(false, true)
  }, [shown.length, finish])
  if (!step) return null

  // Card goes below the lit window when it fits, otherwise above it. A
  // target too tall for either gets the card on its roomier side, against
  // the screen edge.
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  let cardTop = vh / 2 - cardH / 2
  if (rect) {
    const below = rect.top + rect.height + GAP
    const above = rect.top - GAP - cardH
    if (below + cardH <= vh - EDGE) cardTop = below
    else if (above >= EDGE) cardTop = above
    else cardTop = vh - (rect.top + rect.height) > rect.top ? vh - cardH - EDGE : EDGE
  }
  const glide = reduce ? 'none' : 'top var(--dur-slow) cubic-bezier(.2,.8,.2,1), left var(--dur-slow) cubic-bezier(.2,.8,.2,1), width var(--dur-slow) cubic-bezier(.2,.8,.2,1), height var(--dur-slow) cubic-bezier(.2,.8,.2,1)'
  const radius = rect && rect.height < 90 ? 20 : 26

  return createPortal(
    <div className="fixed inset-0 z-[70]">
      {/* Catches taps so the app underneath can't be used mid-tour. */}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />
      <div
        aria-hidden="true"
        className="absolute pointer-events-none"
        style={
          rect
            ? {
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
                borderRadius: radius,
                boxShadow: '0 0 0 2px rgb(var(--accent) / 0.55), 0 0 0 200vmax rgb(var(--scrim) / 0.74)',
                transition: glide,
              }
            : { inset: 0, background: 'rgb(var(--scrim) / 0.74)' }
        }
      />
      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        className="outline-none absolute inset-x-4 mx-auto max-w-[380px] rounded-[22px] bg-surface2 p-5 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12),0_18px_48px_rgb(0_0_0/calc(0.55*var(--shadow-k)))]"
        style={{ top: cardTop, transition: reduce ? 'none' : 'top var(--dur-slow) cubic-bezier(.2,.8,.2,1)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="eyebrow !text-accent">{step.eyebrow}</div>
          <button
            type="button"
            onClick={() => finish(false)}
            className="press hit -mt-2 -me-2 inline-flex items-center gap-1 rounded-full px-3 min-h-9 text-[0.8125rem] text-chalkdim hover:text-chalk"
          >
            {t('tour.skip')}
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <h2 id="tour-title" className="text-[1.3125rem] leading-[1.625rem] font-semibold tracking-[-0.01em] mt-1">
          {step.title}
        </h2>
        <p id="tour-body" className="text-[0.875rem] leading-5 text-chalkdim mt-2">
          {step.body}
        </p>
        <div className="flex items-center justify-between gap-3 mt-5">
          <div className="flex items-center gap-1.5" role="img" aria-label={t('tour.stepOf', { n: i + 1, total: shown.length })}>
            {shown.map((_, n) => (
              <span
                key={n}
                className={`h-1.5 rounded-full transition-all duration-slow ${n === i ? 'w-5 bg-accent' : 'w-1.5 bg-overlay/20'}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-1">
            {i > 0 && (
              <button type="button" onClick={back} className="press rounded-full px-4 min-h-11 text-[0.875rem] text-chalkdim hover:text-chalk">
                {t('tour.back')}
              </button>
            )}
            <button
              type="button"
              onClick={next}
              className="press inline-flex items-center gap-1.5 rounded-full bg-accent text-onaccent font-semibold px-5 min-h-11 text-[0.9375rem] hover:bg-accent/90"
            >
              {last ? t('tour.done') : t('tour.next')}
              {!last && <ForwardChevron size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
