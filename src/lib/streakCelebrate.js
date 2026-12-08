import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { onSplashGone, splashShowing } from './splash.js'

// The little celebration on Home when a streak gets filled for the first
// time in its day (food) or week (workouts). It plays once per fill: what
// was last seen is kept per account in localStorage under
// `omes:streak-seen:<uid>`, as
//   { food: 'YYYY-MM-DD',  foodOpen: 'YYYY-MM-DD',  foodN: <count>,
//     week: '<week start>', weekOpen: '<week start>', weekN: <count> }
// `food` / `week`: the day or week already celebrated (or found filled on
// first sight); `...Open`: the day or week Home last showed the streak not
// filled yet; `...N`: the streak's number when last seen, to roll from.
//
// It never starts the moment Home appears: it waits for the launch screen
// to go, then a short pause (LAND) so the eye has settled on the page.
//
// `localStorage['omes:streak-demo'] === '1'` replays it on every Home
// visit, for trying it out; it leaves the stored marker alone.

// The pause between Home appearing and the celebration starting, and the
// beat between the two streaks when both were filled.
const LAND = 800
const BEAT = 450

const keyOf = (uid) => `omes:streak-seen:${uid}`

// What couldn't be saved (full storage): kept for as long as the app stays
// open, so a celebration still plays only once.
const unsaved = new Map()

function readMarker(uid) {
  if (unsaved.has(uid)) return unsaved.get(uid)
  try {
    const m = JSON.parse(localStorage.getItem(keyOf(uid)))
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {}
  } catch {
    return {}
  }
}

function writeMarker(uid, m) {
  try {
    localStorage.setItem(keyOf(uid), JSON.stringify(m))
    unsaved.delete(uid)
  } catch {
    unsaved.set(uid, m)
  }
}

// Pure rule, so it can be tested on its own. `period` is today's date (food)
// or this week's first day (workouts). Returns the new marker and, when the
// celebration should play, { from } (the number to roll from, or null).
export function decideCelebration(marker, kind, { filled, period, count }) {
  const done = marker[kind]
  const open = marker[kind + 'Open']
  const before = marker[kind + 'N']
  const next = { ...marker, [kind + 'N']: count }
  if (!filled) {
    next[kind + 'Open'] = period
    return { marker: next, play: null }
  }
  if (done === period) return { marker: next, play: null }
  next[kind] = period
  // Nothing remembered yet: it was filled before we looked. No surprise.
  if (done === undefined && open === undefined) return { marker: next, play: null }
  return { marker: next, play: { from: typeof before === 'number' && before < count ? before : null } }
}

const reducedMotion = () => {
  try {
    return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
const demoOn = () => {
  try {
    return localStorage.getItem('omes:streak-demo') === '1'
  } catch {
    return false
  }
}

// kinds: { food, week }, each { ready, filled, period, count }. `ready` is
// false while the numbers are still loading, so nothing is judged early.
// Returns { food, week, done }: `food` / `week` are null, or { from, delay } while
// that streak should play; `done(kind)` is called when it has finished.
// Layout effect: the decision lands before the first paint, so the icon is
// never drawn filled just before it animates.
export function useStreakCelebration({ uid, enabled, food, week }) {
  const [play, setPlay] = useState({ food: null, week: null })
  // Nothing is judged while the launch screen still covers Home, so the
  // celebration is never spent where nobody can see it.
  const [covered, setCovered] = useState(splashShowing)
  useEffect(() => (covered ? onSplashGone(() => setCovered(false)) : undefined), [covered])
  const demoShown = useRef({})
  // The account the numbers on screen are known to belong to. Right after the
  // account changes (a coach going back to their own), the render still
  // carries the previous account's numbers: nothing is judged until the
  // effects that swap those numbers have run. This effect comes after them
  // (the page's data hooks are called first), and its update lands in the
  // same render as theirs.
  const [settledUid, setSettledUid] = useState(uid)
  useEffect(() => {
    setSettledUid(uid)
  }, [uid])
  // When each streak last started playing, to keep a beat between the two.
  const startedAt = useRef({})
  const kinds = { food, week }
  // A celebration counts as seen only once it starts, not while it waits out
  // its pause: leaving Home during the pause keeps it for the next visit.
  // `queued[kind]` is the timer that marks it seen at its start.
  const queued = useRef({})
  const kindsNow = useRef(kinds)
  kindsNow.current = kinds
  const unqueue = () => {
    Object.values(queued.current).forEach(clearTimeout)
    queued.current = {}
  }
  useEffect(() => unqueue, [uid])
  const markSeenAt = (kind, delay) => {
    queued.current[kind] = setTimeout(() => {
      delete queued.current[kind]
      const k = kindsNow.current[kind]
      if (!k.ready || !k.filled) return
      const marker = readMarker(uid)
      const res = decideCelebration(marker, kind, k)
      if (JSON.stringify(res.marker) !== JSON.stringify(marker)) writeMarker(uid, res.marker)
    }, delay)
  }

  const run = (kind) => {
    const k = kinds[kind]
    if (!k.ready) return null
    if (demoOn()) {
      if (!k.filled || demoShown.current[kind + uid]) return null
      demoShown.current[kind + uid] = true
      return reducedMotion() ? null : { from: k.count > 1 ? k.count - 1 : null }
    }
    // Already waiting to start: leave it be.
    if (queued.current[kind]) return null
    const marker = readMarker(uid)
    const res = decideCelebration(marker, kind, k)
    // About to play: saved when it starts (markSeenAt), not now.
    if (res.play && !reducedMotion()) return res.play
    if (JSON.stringify(res.marker) !== JSON.stringify(marker)) writeMarker(uid, res.marker)
    return null
  }

  useLayoutEffect(() => {
    if (settledUid !== uid) {
      setPlay((p) => (p.food || p.week ? { food: null, week: null } : p))
      return
    }
    if (!enabled || !uid || covered) return
    let w = run('week')
    let f = run('food')
    // Each waits LAND after it was found. The second one follows the first
    // a beat later, whether both were ready together or one arrived a moment
    // after the other.
    const now = Date.now()
    const since = (kind) => now - (startedAt.current[kind] ?? -Infinity)
    if (w) w = { ...w, delay: LAND }
    if (f) f = { ...f, delay: LAND }
    if (f && w) f.delay = LAND + BEAT
    else if (f) f.delay = Math.max(LAND, Math.round(BEAT - since('week')))
    else if (w) w.delay = Math.max(LAND, Math.round(BEAT - since('food')))
    if (w) startedAt.current.week = now + (w.delay || 0)
    if (f) startedAt.current.food = now + (f.delay || 0)
    if (!demoOn()) {
      if (w) markSeenAt('week', w.delay)
      if (f) markSeenAt('food', f.delay)
    }
    if (f || w) setPlay((p) => ({ food: f || p.food, week: w || p.week }))
    // run reads the values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, uid, settledUid, covered, food.ready, food.filled, food.period, food.count, week.ready, week.filled, week.period, week.count])

  const done = useCallback((kind) => setPlay((p) => (p[kind] ? { ...p, [kind]: null } : p)), [])
  return enabled ? { food: play.food, week: play.week, done } : { food: null, week: null, done }
}
