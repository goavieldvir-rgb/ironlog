// What the coach's trainee page says in plain words: what changed, what is
// going well, what needs a look. Pure functions on the data PersonDetail has
// already loaded: no React, no supabase, and `today` is always passed in, so
// every result is deterministic and testable with `node --test`.
//
// An insight is { id, tone, key, params, action? }:
//   tone    'attention' | 'good' | 'info' (the card also shows an icon, never colour alone)
//   key     translation key under `insight.` (the sentence is built from params there)
//   params  plain values: numbers, ISO dates (keys ending in `Date`), weekday
//           numbers (`dow`), units (`unit`), measurement kinds (`kind`) and
//           names. The UI formats them for the language.
//   action  { kind: 'message', draft, params } | { kind: 'tab', tab, anchor? }
//         | { kind: 'review', sessionId } | { kind: 'settings', focus }
//         | { kind: 'account', path }

import { toLocalISODate, weekStartOf } from './dates.js'
import { workingSets } from './warmup.js'
import { entryName, exerciseMap } from './names.js'
import { convertWeight, usesBodyWeight } from './bodyweight.js'

// ---- Thresholds (change the rule here, not in the functions) ----
export const MAX_LINES = 5
export const PLAN_WEEKS = 4 // full weeks the plan is judged on
export const PLAN_GOOD_PCT = 85
export const PLAN_BEHIND_PCT = 60 // default; the coach's own `behind_pct` wins
export const MISSED_PATTERN_MIN = 3 // same weekday missed in this many of the last PLAN_WEEKS
export const QUIET_DAYS = 5 // default; the trainee's inactivity_alert_days wins
export const NEVER_TRAINED_DAYS = 3 // account older than this and no workout yet
export const LENGTH_MIN_SESSIONS = 3
export const LENGTH_CHANGE = 0.2
export const PROGRESS_WEEKS = 8
export const STUCK_SESSIONS = 3
export const RECORDS_DAYS = 30
export const NO_RECORD_WEEKS = 6
export const REVIEW_DAYS = 14
export const WEIGHT_WEEKS = 5 // weekly averages the pace is fitted on
export const WEIGHT_MIN_SPAN_DAYS = 14
export const WEIGHT_FLAT_KG = 0.1 // per week
export const WEIGHT_FLAT_LB = 0.2
export const WEIGHT_AWAY_WEEKS = 3
export const WEIGHT_REACHED_KG = 0.5
export const WEIGHT_REACHED_LB = 1.1
export const WEIGHT_TOO_FAST = 0.01 // share of body weight lost per week
export const WEIGHT_ETA_MAX_WEEKS = 104
export const WEIGH_IN_STALE_DAYS = 10
export const WEIGHT_CHART_WEEKS = 12
export const MEASURE_RECENT_DAYS = 60
export const MEASURE_SPAN_DAYS = 28
export const MEASURE_MAX_LINES = 2
// Mirrors KCAL_BAND in nutritionStats.js (that file needs supabase, so it
// can't load in node): on target is within this share of the target.
export const KCAL_BAND = 0.1
export const KCAL_FAR = 0.2
export const FOOD_LOW_DAYS = 4
export const FOOD_GOOD_DAYS = 6
export const FOOD_MIN_DAYS = 3
export const PROTEIN_LOW = 0.8
export const WEEKEND_DOW = [5, 6] // Friday, Saturday (the app's week is Sunday first)
export const WEEKEND_MIN_DAYS = 2
export const WEEKEND_RATIO = 1.15
export const EARLIER_CHANGE = 0.1
export const CHECKIN_STALE_DAYS = 14
export const CHECKIN_MOVE = 2
export const CHECKIN_TEXT_MAX = 140
export const STALLED_WEEKS = 3
export const STALLED_LOGGED_DAYS = 5
export const STALLED_KCAL_BAND = 0.05
export const STALLED_KG = 1
export const STALLED_LB = 2.2

// ---- Small helpers ----
const DAY = 86400000
const parse = (iso) => new Date(iso + 'T00:00:00')
export const shiftDay = (iso, n) => {
  const d = parse(iso)
  d.setDate(d.getDate() + n)
  return toLocalISODate(d)
}
export const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / DAY)
const dayOfStamp = (ts) => {
  const d = new Date(ts)
  return isNaN(d) ? null : toLocalISODate(d)
}
const num = (v) => (v === '' || v == null ? NaN : Number(v))
const round1 = (n) => Math.round(n * 10) / 10
const round2 = (n) => Math.round(n * 100) / 100
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const dowOf = (iso) => parse(iso).getDay()
const byDateAsc = (a, b) => (a.date === b.date ? (a.created_at || '').localeCompare(b.created_at || '') : a.date < b.date ? -1 : 1)

const TONE_RANK = { attention: 0, good: 1, info: 2 }

const make = (id, tone, params = {}, action) => ({ id, tone, key: `insight.${id}`, params, ...(action ? { action } : {}) })
const msg = (draft, params = {}) => ({ kind: 'message', draft, params })

// Attention first, then good, then info; the order the rules listed them in
// holds inside a tone. At most `max` lines.
export function rankInsights(list, max = MAX_LINES) {
  return list
    .map((x, i) => [x, i])
    .sort((a, b) => TONE_RANK[a[0].tone] - TONE_RANK[b[0].tone] || a[1] - b[1])
    .map(([x]) => x)
    .slice(0, max)
}

const validDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)

// ---- Plan: weeks, schedule, adherence ----

// The last full weeks (this one is still running), oldest first, leaving out
// weeks before the account existed (and the week they joined, unless they
// joined on its first day) so nobody is judged on days they weren't here.
export function fullWeeks(today, createdAt, n = PLAN_WEEKS) {
  const thisWeek = weekStartOf(today)
  let weeks = []
  for (let i = n; i >= 1; i--) weeks.push(shiftDay(thisWeek, -7 * i))
  const created = createdAt ? dayOfStamp(createdAt) : null
  if (created) {
    const joinedWeek = weekStartOf(created)
    const first = created > joinedWeek ? shiftDay(joinedWeek, 7) : joinedWeek
    weeks = weeks.filter((w) => w >= first)
  }
  return weeks
}

const scheduledSlots = (schedule) => (schedule || []).filter((s) => s.routine_id)

export function plannedPerWeek({ schedule, goal }) {
  const n = scheduledSlots(schedule).length
  if (n) return n
  const g = Number(goal?.sessions_per_week)
  return g > 0 ? g : null
}

// Done vs planned over the last full weeks, or null with no plan or no full
// week yet.
export function planKept({ sessions, schedule, goal, profile, today }) {
  const planned = plannedPerWeek({ schedule, goal })
  const weeks = fullWeeks(today, profile?.created_at)
  if (!planned || weeks.length === 0) return null
  const set = new Set(weeks)
  let done = 0
  for (const s of sessions || []) if (set.has(weekStartOf(s.date))) done += 1
  const total = planned * weeks.length
  return { done: Math.min(done, total), total, pct: Math.min(100, Math.round((done / total) * 100)), weeks: weeks.length, planned }
}

// The weekday plan missed most often in the last full weeks (null when no day
// reaches MISSED_PATTERN_MIN).
function missedPattern({ sessions, schedule, routines, profile, today }) {
  // The last four times each planned weekday came round, before today and
  // since they joined. This week's days count once they have passed.
  const trained = new Set((sessions || []).map((s) => s.date))
  const slots = scheduledSlots(schedule)
  const joined = profile?.created_at ? dayOfStamp(profile.created_at) : null
  let worst = null
  for (const dow of [...new Set(slots.map((s) => Number(s.day_of_week)))].sort((a, b) => a - b)) {
    let day = shiftDay(weekStartOf(today), dow)
    if (day >= today) day = shiftDay(day, -7)
    let seen = 0
    let missed = 0
    for (; seen < 4 && (!joined || day > joined); day = shiftDay(day, -7)) {
      seen += 1
      if (!trained.has(day)) missed += 1
    }
    if (seen === 4 && missed >= MISSED_PATTERN_MIN && (!worst || missed > worst.missed)) {
      const slot = slots.filter((s) => Number(s.day_of_week) === dow).sort((a, b) => Number(a.slot) - Number(b.slot))[0]
      const routine = (routines || []).find((r) => r.id === slot?.routine_id)
      worst = { dow, missed, weeks: seen, routine: routine?.name || '' }
    }
  }
  return worst
}

// ---- Week strip ----

// Seven days from Sunday: done (trained), missed (planned, already past, no
// workout), planned (still to come) or rest. `extra` marks a workout on a day
// with nothing planned, when the trainee does have a weekly plan.
export function weekDays({ sessions, schedule, routines, today }) {
  const start = weekStartOf(today)
  const slots = scheduledSlots(schedule)
  const hasPlan = slots.length > 0
  const days = []
  for (let i = 0; i < 7; i++) {
    const iso = shiftDay(start, i)
    const dow = i
    const done = (sessions || []).filter((s) => s.date === iso).sort(byDateAsc)
    const slot = slots.filter((s) => Number(s.day_of_week) === dow).sort((a, b) => Number(a.slot) - Number(b.slot))[0]
    const planned = !!slot
    const routine = planned ? (routines || []).find((r) => r.id === slot.routine_id) : null
    const first = done[0] || null
    let state = 'rest'
    if (first) state = 'done'
    else if (planned) state = iso < today ? 'missed' : 'planned'
    days.push({
      iso,
      dow,
      today: iso === today,
      state,
      planned,
      extra: !!first && hasPlan && !planned,
      routineName: routine?.name || '',
      sessionId: first?.id || null,
      sessionName: first ? first.routine_name || '' : '',
      freestyle: !!first && !first.routine_id,
      count: done.length,
    })
  }
  return days
}

// The sentence above the strip: workouts done against planned, what was
// missed and what is still to come.
export function weekSummary({ days, sessions, schedule, goal, today }) {
  const start = weekStartOf(today)
  const end = shiftDay(start, 6)
  const done = (sessions || []).filter((s) => s.date >= start && s.date <= end).length
  const planned = plannedPerWeek({ schedule, goal })
  const missed = days.filter((d) => d.state === 'missed').length
  const next = days.find((d) => d.state === 'planned') || null
  return { done, planned, hasPlan: scheduledSlots(schedule).length > 0, missed, next: next ? { iso: next.iso, dow: next.dow, routineName: next.routineName } : null }
}

// ---- Exercise progress ----

const cmpFor = (kind) => {
  if (kind === 'cardio') return (a, b) => a.minutes - b.minutes
  if (kind === 'timed') return (a, b) => a.secs - b.secs || a.weight - b.weight
  if (kind === 'bodyweight') return (a, b) => a.reps - b.reps || a.weight - b.weight
  return (a, b) => a.weight - b.weight || a.reps - b.reps
}

// A drop worth a coach's eye: lighter weight, or clearly less (not one rep, a
// few seconds or a minute, which is ordinary day-to-day wobble).
const TARGET_SANE_SHARE = 0.4

const clearlyBelow = (kind, a, b) => {
  if (kind === 'cardio') return a.minutes <= b.minutes * 0.85
  if (kind === 'timed') return a.secs <= b.secs * 0.85
  if (kind === 'bodyweight') return a.reps <= b.reps - 2
  return a.weight < b.weight || (a.weight === b.weight && a.reps <= b.reps - 2)
}

const valueOf = (kind, p) => (kind === 'cardio' ? p.minutes : kind === 'timed' ? p.secs : kind === 'bodyweight' ? p.reps : p.weight)

// The exercise's best working set of one workout, or null when no set has
// usable numbers. Weighted: heaviest (ties: more reps). Bodyweight: most reps
// (ties: more added weight). Timed: longest hold. Cardio: longest interval.
function topSet(entry) {
  const sets = workingSets(entry.sets)
  let kind = 'weighted'
  if (entry.category === 'cardio') kind = 'cardio'
  else if (entry.timed) kind = 'timed'
  else if (usesBodyWeight(entry)) kind = 'bodyweight'
  const cmp = cmpFor(kind)
  let best = null
  for (const s of sets) {
    const w = num(s.weight)
    const r = num(s.reps)
    const d = num(s.duration)
    let cand = null
    if (kind === 'cardio') {
      if (d > 0) cand = { minutes: d, weight: 0, reps: 0, secs: 0 }
    } else if (kind === 'timed') {
      if (r > 0) cand = { secs: r, weight: w > 0 ? w : 0, reps: 0, minutes: 0 }
    } else if (kind === 'bodyweight') {
      if (r > 0) cand = { reps: r, weight: w > 0 ? w : 0, secs: 0, minutes: 0 }
    } else if (w > 0 && r > 0) {
      cand = { weight: w, reps: r, secs: 0, minutes: 0 }
    }
    if (cand && (!best || cmp(cand, best) > 0)) best = cand
  }
  return best ? { kind, ...best } : null
}

const STATUS_RANK = { down: 0, stuck: 1, up: 2, steady: 3 }

// Coach's reading order: what needs a look first, then what is going well.
export function sortProgress(list) {
  return [...list].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.sessions - a.sessions || a.name.localeCompare(b.name))
}

// Per exercise over the last PROGRESS_WEEKS weeks: the top set of each workout
// and where it is heading. Needs two workouts with the exercise. A drop beats
// a plateau beats a rise when more than one is true, since the coach should
// see the problem first.
export function exerciseProgress({ fullSessions, exercises, today, lang = 'en' }) {
  const since = shiftDay(today, -7 * PROGRESS_WEEKS)
  const exById = exerciseMap(exercises)
  const sessions = (fullSessions || []).filter((s) => s.date >= since && s.date <= today).sort(byDateAsc)
  const groups = new Map()
  for (const s of sessions) {
    const inSession = new Map()
    for (const e of s.entries || []) {
      const top = topSet(e)
      if (!top) continue
      const key = e.exerciseId || `n:${String(e.nameEn || e.name || '').trim().toLowerCase()}`
      if (key === 'n:') continue
      const prev = inSession.get(key)
      if (!prev || (prev.top.kind === top.kind && cmpFor(top.kind)(top, prev.top) > 0)) inSession.set(key, { top, entry: e })
    }
    for (const [key, { top, entry }] of inSession) {
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push({ date: s.date, sessionId: s.id, entry, unit: entry.unit || 'kg', ...top })
    }
  }
  const out = []
  for (const [key, all] of groups) {
    const last = all[all.length - 1]
    const kind = last.kind
    const unit = last.unit
    // A move that switched type (reps to timed) is only compared with itself.
    const pts = all
      .filter((p) => p.kind === kind)
      .map((p) => {
        const conv = kind === 'weighted' || kind === 'bodyweight' ? (w) => round1(convertWeight(w, p.unit, unit) ?? w) : (w) => w
        return { date: p.date, sessionId: p.sessionId, weight: conv(p.weight), reps: p.reps, secs: p.secs, minutes: p.minutes }
      })
    if (pts.length < 2) continue
    const cmp = cmpFor(kind)
    const n = pts.length
    const first = pts[0]
    const latest = pts[n - 1]
    const best = pts.reduce((b, p) => (cmp(p, b) > 0 ? p : b), pts[0])
    let status = 'steady'
    // Two workouts in a row clearly below the one before them: a single light
    // day (a deload, a bad night) is not a drop.
    if (n >= 3 && clearlyBelow(kind, latest, pts[n - 3]) && clearlyBelow(kind, pts[n - 2], pts[n - 3])) status = 'down'
    else if (n >= STUCK_SESSIONS) {
      const ref = pts[Math.max(0, n - STUCK_SESSIONS - 1)]
      const group = pts.slice(Math.max(0, n - STUCK_SESSIONS - 1) + 1)
      const groupBest = group.reduce((b, p) => (cmp(p, b) > 0 ? p : b), group[0])
      if (cmp(groupBest, ref) <= 0) status = 'stuck'
    }
    if (status === 'steady' && cmp(latest, first) > 0) status = 'up'
    out.push({
      id: key,
      name: entryName(last.entry, exById, lang) || '',
      kind,
      unit,
      status,
      first,
      latest,
      best,
      points: pts.map((p) => ({ date: p.date, value: valueOf(kind, p) })),
      sessions: n,
      lastSessionId: latest.sessionId,
    })
  }
  return sortProgress(out)
}

// ---- Training ----

const needsReview = (s, today) => !s.reviewed_at && !s.trainer_comment && s.date >= shiftDay(today, -REVIEW_DAYS)

export function trainingInsights({ sessions = [], fullSessions = null, exercises = [], schedule = [], routines = [], goal = null, profile = {}, prs = [], behindPct = PLAN_BEHIND_PCT, lang = 'en', today }) {
  const out = []
  const dates = sessions.map((s) => s.date).filter(Boolean)
  const last = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null
  const createdDay = profile?.created_at ? dayOfStamp(profile.created_at) : null

  if (!last) {
    const age = createdDay ? daysBetween(createdDay, today) : 0
    if (age > NEVER_TRAINED_DAYS) out.push(make('training.never', 'attention', { n: age }, msg('never')))
    else out.push(make('training.none', 'info'))
    return rankInsights(out, Infinity)
  }

  const quietAt = Number(profile?.inactivity_alert_days) || QUIET_DAYS
  const since = daysBetween(last, today)
  if (since >= quietAt) out.push(make('training.quiet', 'attention', { n: since, date: last }, msg('quiet', { n: since })))

  const plan = planKept({ sessions, schedule, goal, profile, today })
  if (plan) {
    const tone = plan.pct >= PLAN_GOOD_PCT ? 'good' : plan.pct < behindPct ? 'attention' : 'info'
    out.push(make('training.planKept', tone, { done: plan.done, total: plan.total, pct: plan.pct, weeks: plan.weeks }, tone === 'attention' ? msg('behind') : undefined))
  } else if (!plannedPerWeek({ schedule, goal })) {
    out.push(make('training.noPlan', 'info', {}, { kind: 'tab', tab: 'training', anchor: 'weekly-plan', label: 'openPlan' }))
  }

  const pattern = missedPattern({ sessions, schedule, routines, profile, today })
  if (pattern) out.push(make('training.missedDay', 'attention', { dow: pattern.dow, routine: pattern.routine, n: pattern.missed, weeks: pattern.weeks }, msg('missedDay', { dow: pattern.dow })))

  // Workout length: last four weeks against the four before.
  const lengths = (from, to) => sessions.filter((s) => s.date > from && s.date <= to && Number(s.duration_minutes) > 0).map((s) => Number(s.duration_minutes))
  const recent = lengths(shiftDay(today, -28), today)
  const before = lengths(shiftDay(today, -56), shiftDay(today, -28))
  if (recent.length >= LENGTH_MIN_SESSIONS && before.length >= LENGTH_MIN_SESSIONS) {
    const a = mean(recent)
    const b = mean(before)
    if (b > 0 && Math.abs(a - b) / b >= LENGTH_CHANGE) out.push(make(a < b ? 'training.shorter' : 'training.longer', 'info', { now: Math.round(a), was: Math.round(b) }))
  }

  if (fullSessions) {
    const progress = exerciseProgress({ fullSessions, exercises, today, lang })
    const names = (status) => progress.filter((p) => p.status === status).map((p) => p.name).filter(Boolean)
    const listParams = (arr) => ({ n: arr.length, names: arr.slice(0, 3).join(', '), more: Math.max(0, arr.length - 3) })
    const down = names('down')
    const stuck = names('stuck')
    const up = names('up')
    if (down.length) out.push(make('training.down', 'attention', listParams(down)))
    if (stuck.length) out.push(make('training.stuck', 'attention', listParams(stuck), { kind: 'tab', tab: 'training', anchor: 'exercise-progress', label: 'seeProgress' }))
    if (up.length) out.push(make('training.up', 'good', listParams(up)))
  }

  // Records come from the PR notifications the app already sent the coach.
  const recDay = shiftDay(today, -RECORDS_DAYS)
  const recN = (prs || []).filter((r) => {
    const d = r.sent_at ? dayOfStamp(r.sent_at) : null
    return d && d >= recDay && d <= today
  }).length
  if (recN > 0) out.push(make('training.records', 'good', { n: recN }))
  else {
    const weeks = fullWeeks(today, profile?.created_at, NO_RECORD_WEEKS)
    const counts = new Set(sessions.map((s) => weekStartOf(s.date)))
    const everyWeek = weeks.length === NO_RECORD_WEEKS && weeks.every((w) => counts.has(w))
    const lastPr = (prs || []).map((r) => (r.sent_at ? dayOfStamp(r.sent_at) : null)).filter(Boolean)
    if (everyWeek && !lastPr.some((d) => d >= shiftDay(today, -7 * NO_RECORD_WEEKS))) out.push(make('training.noRecords', 'info', { weeks: NO_RECORD_WEEKS }))
  }

  const waiting = sessions.filter((s) => needsReview(s, today)).sort(byDateAsc)
  if (waiting.length) out.push(make('training.notReviewed', 'attention', { n: waiting.length }, { kind: 'review', sessionId: waiting[0].id }))

  return rankInsights(out, Infinity)
}

// ---- Body weight ----

const flatLimit = (unit) => (unit === 'lb' ? WEIGHT_FLAT_LB : WEIGHT_FLAT_KG)
const reachedLimit = (unit) => (unit === 'lb' ? WEIGHT_REACHED_LB : WEIGHT_REACHED_KG)

// Weigh-ins in the unit of the latest one, oldest first.
function weightSeries(weights, today) {
  const valid = (weights || []).filter((w) => Number(w.weight) > 0 && validDate(w.date) && w.date <= today)
  if (!valid.length) return { unit: 'kg', series: [] }
  const sorted = [...valid].sort(byDateAsc)
  const unit = sorted[sorted.length - 1].unit === 'lb' ? 'lb' : 'kg'
  return { unit, series: sorted.map((w) => ({ date: w.date, value: convertWeight(w.weight, w.unit || 'kg', unit) })) }
}

// Where weight is heading: weekly averages for the last five weeks (7-day
// windows back from today), a least-squares pace through them, and how far
// the target is. Values are in the unit of the latest weigh-in.
export function weightTrend({ weights, goal, today }) {
  const { unit, series } = weightSeries(weights, today)
  const base = { unit, count: 0, count14: 0, now: null, nowIsAverage: false, rate: null, weeks: 0, trend: null, direction: null, changeTotal: null, sinceDate: null, lastDate: null, daysAgo: null, target: null, toGo: null, toGoDir: null, reached: false, etaWeeks: null, etaDate: null, pctPerWeek: null }
  if (!series.length) return base
  const lastP = series[series.length - 1]
  const out = { ...base, count: series.length, lastDate: lastP.date, daysAgo: daysBetween(lastP.date, today) }
  out.count14 = series.filter((p) => p.date > shiftDay(today, -14)).length

  // Weekly averages, newest window first; x is the window's middle in days before today.
  const windows = []
  for (let i = 0; i < WEIGHT_WEEKS; i++) {
    const hi = shiftDay(today, -7 * i)
    const lo = shiftDay(today, -7 * i - 6)
    const pts = series.filter((p) => p.date >= lo && p.date <= hi)
    if (pts.length) windows.push({ i, x: -(7 * i + 3), y: mean(pts.map((p) => p.value)) })
  }
  const w0 = windows.find((w) => w.i === 0)
  out.now = round1(w0 ? w0.y : lastP.value)
  out.nowIsAverage = !!w0
  if (windows.length >= 2) {
    const span = windows[windows.length - 1].i * 7 - windows[0].i * 7
    if (span >= WEIGHT_MIN_SPAN_DAYS) {
      const mx = mean(windows.map((w) => w.x))
      const my = mean(windows.map((w) => w.y))
      const sxx = windows.reduce((a, w) => a + (w.x - mx) ** 2, 0)
      const sxy = windows.reduce((a, w) => a + (w.x - mx) * (w.y - my), 0)
      out.rate = round2((sxy / sxx) * 7)
      out.weeks = windows[windows.length - 1].i + 1
    }
  }
  const firstIn = series.find((p) => p.date >= shiftDay(today, -7 * WEIGHT_CHART_WEEKS))
  if (firstIn && firstIn !== lastP) {
    out.changeTotal = round1(lastP.value - firstIn.value)
    out.sinceDate = firstIn.date
  }

  const target = Number(goal?.target_weight)
  // The target has no unit of its own. One that is far from the current
  // weight was most likely typed in the other unit, so say nothing about it.
  if (target > 0 && Math.abs(target - out.now) <= out.now * TARGET_SANE_SHARE) {
    out.target = target
    const gap = target - out.now
    out.reached = Math.abs(gap) <= reachedLimit(unit)
    out.toGo = round1(Math.abs(gap))
    out.toGoDir = gap < 0 ? 'down' : 'up'
  }
  if (out.rate != null) {
    const r = out.rate
    out.trend = Math.abs(r) < flatLimit(unit) ? 'flat' : r < 0 ? 'down' : 'up'
    out.pctPerWeek = out.now > 0 ? Math.abs(r) / out.now : null
    if (out.trend === 'flat') out.direction = 'flat'
    else if (out.target != null && !out.reached) out.direction = (r < 0) === (out.toGoDir === 'down') ? 'toward' : 'away'
    if (out.direction === 'toward' && out.toGo > 0) {
      const weeksLeft = out.toGo / Math.abs(r)
      if (weeksLeft <= WEIGHT_ETA_MAX_WEEKS) {
        out.etaWeeks = Math.max(1, Math.round(weeksLeft))
        out.etaDate = shiftDay(today, Math.round(weeksLeft * 7))
      }
    }
  }
  return out
}

// 7-day rolling average at each weigh-in, for the dashed line on the chart.
// `points` are { date, weight } in one unit; returns the same length.
export function rollingAverage(points) {
  return (points || []).map((p) => {
    const lo = shiftDay(p.date, -6)
    const win = points.filter((q) => q.date >= lo && q.date <= p.date)
    return round1(mean(win.map((q) => Number(q.weight))))
  })
}

const BUILT_IN_KINDS = ['waist', 'hips', 'chest', 'upper_arm', 'thigh', 'calf', 'neck', 'body_fat']
const knownKind = (kind, types) => BUILT_IN_KINDS.includes(kind) || (types || []).some((t) => `c_${t.id}` === kind)

// The biggest recent moves among the measurements the coach tracks: newest
// entry against the one nearest four weeks before it. No judgement either way.
function measurementInsights({ measurements, measurementTypes, today }) {
  const byKind = new Map()
  for (const m of measurements || []) {
    if (!knownKind(m.kind, measurementTypes) || !validDate(m.date) || !isFinite(Number(m.value))) continue
    if (!byKind.has(m.kind)) byKind.set(m.kind, [])
    byKind.get(m.kind).push(m)
  }
  const found = []
  for (const [kind, list] of byKind) {
    const sorted = [...list].sort(byDateAsc)
    const newest = sorted[sorted.length - 1]
    if (sorted.length < 2 || newest.date < shiftDay(today, -MEASURE_RECENT_DAYS)) continue
    const unit = newest.unit || ''
    const older = sorted.filter((m) => m.date < newest.date)
    if (!older.length) continue
    const ref = older.reduce((b, m) => (Math.abs(daysBetween(m.date, newest.date) - MEASURE_SPAN_DAYS) < Math.abs(daysBetween(b.date, newest.date) - MEASURE_SPAN_DAYS) ? m : b), older[0])
    const conv = (m) => (m.unit === 'in' && unit === 'cm' ? Number(m.value) * 2.54 : m.unit === 'cm' && unit === 'in' ? Number(m.value) / 2.54 : Number(m.value))
    const from = round1(conv(ref))
    const to = round1(Number(newest.value))
    const change = round1(to - from)
    if (change === 0 || from === 0) continue
    found.push({ kind, unit, from, to, change, days: daysBetween(ref.date, newest.date), rel: Math.abs(change) / Math.abs(from) })
  }
  return found
    .sort((a, b) => b.rel - a.rel)
    .slice(0, MEASURE_MAX_LINES)
    .map((f) => make('body.measure', 'info', { kind: f.kind, change: f.change, from: f.from, to: f.to, unit: f.unit, days: f.days }))
}

export function bodyInsights({ weights, measurements, measurementTypes, goal, today }) {
  const out = []
  const tr = weightTrend({ weights, goal, today })
  const { unit } = tr
  if (tr.count === 0) {
    out.push(make('body.noWeights', 'info'))
  } else if (tr.count === 1) {
    out.push(make('body.oneWeight', 'info', { w: round1(tr.now), unit, date: tr.lastDate }))
  } else if (tr.rate == null) {
    out.push(make('body.noPace', 'info', { w: tr.now, unit }))
  } else if (tr.trend === 'flat') {
    out.push(make('body.steady', 'info', { w: tr.now, unit, weeks: tr.weeks }))
  } else {
    const tone = tr.direction === 'toward' ? 'good' : tr.direction === 'away' && tr.weeks >= WEIGHT_AWAY_WEEKS ? 'attention' : 'info'
    out.push(make(tr.trend === 'down' ? 'body.losing' : 'body.gaining', tone, { rate: round2(Math.abs(tr.rate)), unit, weeks: tr.weeks }))
  }

  if (tr.count > 0 && tr.target != null) {
    if (tr.reached) out.push(make('body.atTarget', 'good', { target: tr.target, unit }))
    else if (tr.etaWeeks != null) out.push(make('body.toGoEta', 'info', { toGo: tr.toGo, unit, target: tr.target, weeks: tr.etaWeeks, etaDate: tr.etaDate }))
    else out.push(make('body.toGo', 'info', { toGo: tr.toGo, unit, target: tr.target }))
  } else if (tr.count > 0) {
    out.push(make('body.noTarget', 'info', {}, { kind: 'settings', focus: 'targets', label: 'setTarget' }))
  }

  if (tr.pctPerWeek != null && tr.trend === 'down' && tr.pctPerWeek > WEIGHT_TOO_FAST) out.push(make('body.tooFast', 'attention', { rate: round2(Math.abs(tr.rate)), unit }))

  if (tr.count > 0) {
    if (tr.daysAgo >= WEIGH_IN_STALE_DAYS) out.push(make('body.lastWeighIn', 'attention', { n: tr.daysAgo, date: tr.lastDate }, msg('weighIn')))
    else out.push(make('body.weighedIn', 'info', { n: tr.count14 }))
  }

  out.push(...measurementInsights({ measurements, measurementTypes, today }))
  return rankInsights(out, Infinity)
}

// ---- Food ----

function dayTotals(food) {
  const byDate = new Map()
  for (const f of food || []) {
    if (!validDate(f.date)) continue
    const d = byDate.get(f.date) || { kcal: 0, protein: 0 }
    d.kcal += Number(f.kcal) || 0
    d.protein += Number(f.protein) || 0
    byDate.set(f.date, d)
  }
  return byDate
}

// The last seven finished days (yesterday back), oldest first. status: on /
// over / under the calorie target (within KCAL_BAND is on), none when
// nothing was logged, logged when there is no target to compare with.
export function foodDays({ food, targets, today }) {
  const totals = dayTotals(food)
  const target = Number(targets?.kcal) > 0 ? Number(targets.kcal) : null
  const pTarget = Number(targets?.protein) > 0 ? Number(targets.protein) : null
  const days = []
  for (let i = 7; i >= 1; i--) {
    const date = shiftDay(today, -i)
    const tot = totals.get(date)
    const logged = !!tot && tot.kcal > 0
    const kcal = logged ? Math.round(tot.kcal) : 0
    const protein = logged ? Math.round(tot.protein) : 0
    let status = 'none'
    if (logged) status = target == null ? 'logged' : Math.abs(kcal - target) <= target * KCAL_BAND ? 'on' : kcal > target ? 'over' : 'under'
    days.push({ date, dow: dowOf(date), kcal, protein, logged, status, proteinHit: logged && pTarget != null ? protein >= pTarget : null })
  }
  return days
}

export function foodInsights({ food, targets, profile = null, today }) {
  const out = []
  const totals = dayTotals(food)
  const anyFood = [...totals.values()].some((d) => d.kcal > 0)
  if (!anyFood) return [make('food.none', 'info')]
  const days = foodDays({ food, targets, today })
  const logged = days.filter((d) => d.logged)
  const n = logged.length
  const kcalT = Number(targets?.kcal) > 0 ? Number(targets.kcal) : null
  const protT = Number(targets?.protein) > 0 ? Number(targets.protein) : null

  // Days before they joined can't count against them.
  const joined = profile?.created_at ? dayOfStamp(profile.created_at) : null
  const of = Math.max(n, Math.min(7, joined ? daysBetween(joined, today) : 7))
  const low = of === 7 && n < FOOD_LOW_DAYS
  out.push(make('food.logged', low ? 'attention' : n >= Math.min(of, FOOD_GOOD_DAYS) ? 'good' : 'info', { n, of }, low ? msg('food') : undefined))

  if (kcalT && n >= FOOD_MIN_DAYS) {
    const avg = Math.round(mean(logged.map((d) => d.kcal)))
    const diff = avg - kcalT
    const pct = Math.round((Math.abs(diff) / kcalT) * 100)
    const onDays = logged.filter((d) => d.status === 'on').length
    const share = Math.abs(diff) / kcalT
    const tone = share <= KCAL_BAND ? 'good' : share > KCAL_FAR ? 'attention' : 'info'
    const id = share <= KCAL_BAND ? 'food.avgOn' : diff > 0 ? 'food.avgOver' : 'food.avgUnder'
    out.push(make(id, tone, { avg, diff: Math.abs(diff), target: kcalT, pct, on: onDays, of: n }))
  }

  if (protT && n >= FOOD_MIN_DAYS) {
    const avg = Math.round(mean(logged.map((d) => d.protein)))
    const hit = logged.filter((d) => d.proteinHit).length
    out.push(make('food.protein', avg < protT * PROTEIN_LOW ? 'attention' : 'info', { hit, of: n, avg, target: protT }))
  }

  // Weekends against weekdays over the last 28 days.
  const window = []
  for (let i = 28; i >= 1; i--) {
    const date = shiftDay(today, -i)
    const tot = totals.get(date)
    if (tot && tot.kcal > 0) window.push({ date, dow: dowOf(date), kcal: tot.kcal })
  }
  const wkend = window.filter((d) => WEEKEND_DOW.includes(d.dow))
  const wkday = window.filter((d) => !WEEKEND_DOW.includes(d.dow))
  if (wkend.length >= WEEKEND_MIN_DAYS && wkday.length >= 3) {
    const a = mean(wkend.map((d) => d.kcal))
    const b = mean(wkday.map((d) => d.kcal))
    if (b > 0 && a >= b * WEEKEND_RATIO) out.push(make('food.weekend', 'info', { n: Math.round(a - b) }))
  }

  // The last 7 days against the 21 before them.
  const recent = window.filter((d) => d.date >= shiftDay(today, -7))
  const earlier = window.filter((d) => d.date < shiftDay(today, -7))
  if (recent.length >= FOOD_MIN_DAYS && earlier.length >= FOOD_MIN_DAYS) {
    const a = mean(recent.map((d) => d.kcal))
    const b = mean(earlier.map((d) => d.kcal))
    if (b > 0 && Math.abs(a - b) / b >= EARLIER_CHANGE) out.push(make(a > b ? 'food.moreThanBefore' : 'food.lessThanBefore', 'info', { n: Math.round(Math.abs(a - b)) }))
  }

  if (!kcalT) out.push(make('food.noTarget', 'info', {}, { kind: 'account', path: '/nutrition', label: 'setTarget' }))
  return rankInsights(out, Infinity)
}

// ---- Check-ins ----

const sortCheckins = (list) => [...(list || [])].filter((c) => c && validDate(c.week_start)).sort((a, b) => (a.week_start < b.week_start ? 1 : a.week_start > b.week_start ? -1 : 0))

const qText = (q, lang) => {
  const en = String(q?.en || '').trim()
  const he = String(q?.he || '').trim()
  // Used inside a sentence, so the question's own closing mark goes.
  return (lang === 'he' ? he || en : en || he).replace(/[?:.!\s]+$/u, '')
}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s)

export function checkinInsights({ checkins, today, lang = 'en' }) {
  const list = sortCheckins(checkins)
  if (!list.length) return [make('checkin.none', 'info')]
  const out = []
  const latest = list[0]
  const prev = list[1] || null
  const age = daysBetween(latest.week_start, today)
  if (age > CHECKIN_STALE_DAYS) out.push(make('checkin.stale', 'attention', { date: latest.week_start, n: age }, msg('checkin')))

  const answers = latest.answers || {}
  const questions = latest.questions || []
  const moved = []
  const extremes = []
  for (const q of questions) {
    if (q.type !== 'scale') continue
    const v = num(answers[q.id])
    if (!isFinite(v)) continue
    const p = prev ? num(prev.answers?.[q.id]) : NaN
    if (isFinite(p) && Math.abs(v - p) >= CHECKIN_MOVE) moved.push({ q, from: p, to: v })
    else if (v === 1 || v === 5) extremes.push({ q, v })
  }
  for (const m of moved.slice(0, 3)) out.push(make('checkin.moved', 'info', { q: clip(qText(m.q, lang), 60), from: m.from, to: m.to }))
  for (const e of extremes.slice(0, 2)) out.push(make('checkin.extreme', 'info', { q: clip(qText(e.q, lang), 60), v: e.v }))

  for (const q of questions) {
    if (q.type !== 'text') continue
    const v = String(answers[q.id] ?? '').trim()
    if (v) {
      out.push(make('checkin.wrote', 'info', { text: clip(v.replace(/\s+/g, ' '), CHECKIN_TEXT_MAX) }))
      break
    }
  }
  return rankInsights(out, Infinity)
}

// ---- Across areas ----

export function crossInsights({ weights, goal, food, targets, sessions, schedule, profile, today }) {
  const out = []
  const tr = weightTrend({ weights, goal, today })
  if (tr.count < 2 || tr.rate == null) return out
  const days = foodDays({ food, targets, today })
  const logged = days.filter((d) => d.logged)
  const kcalT = Number(targets?.kcal) > 0 ? Number(targets.kcal) : null
  const gap = tr.target != null ? tr.target - tr.now : 0
  const tol = tr.unit === 'lb' ? STALLED_LB : STALLED_KG
  if (kcalT && logged.length >= STALLED_LOGGED_DAYS && tr.weeks >= STALLED_WEEKS) {
    const avg = mean(logged.map((d) => d.kcal))
    if (gap < -tol && (tr.trend === 'flat' || tr.trend === 'up') && avg <= kcalT * (1 + STALLED_KCAL_BAND)) out.push(make('cross.stalledLose', 'attention', { weeks: tr.weeks }, { kind: 'account', path: '/nutrition', label: 'setTarget' }))
    else if (gap > tol && (tr.trend === 'flat' || tr.trend === 'down') && avg >= kcalT * (1 - STALLED_KCAL_BAND)) out.push(make('cross.stalledGain', 'attention', { weeks: tr.weeks }, { kind: 'account', path: '/nutrition', label: 'setTarget' }))
  }
  const plan = planKept({ sessions, schedule, goal, profile, today })
  if (tr.direction === 'toward' && plan && plan.pct >= PLAN_GOOD_PCT) out.push(make('cross.onTrack', 'good'))
  return out
}

// ---- Overview ----

// The few lines that matter most across every area: attention first, at most
// two from one area so one noisy tab can't crowd out the rest. The workouts
// waiting for review are left out: the "Waiting for you" card shows them.
export function overviewInsights(args) {
  const { nutritionEnabled = false, ...rest } = args
  const areas = [
    trainingInsights(rest).filter((x) => x.id !== 'training.notReviewed'),
    bodyInsights(rest),
    nutritionEnabled ? foodInsights(rest) : [],
    checkinInsights(rest),
    crossInsights(rest),
  ]
  const picked = []
  areas.forEach((list, area) => {
    list.slice(0, 2).forEach((x, i) => picked.push({ x, area, i }))
  })
  // Quiet "nothing yet" lines only fill space when nothing else is said.
  const real = picked.filter(({ x }) => !/\.(none|noWeights|noTarget|noPlan)$/.test(x.id))
  const pool = real.length ? real : picked
  return rankInsights(
    pool.sort((a, b) => a.area - b.area || a.i - b.i).map(({ x }) => x),
    MAX_LINES,
  )
}
