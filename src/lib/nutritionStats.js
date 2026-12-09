import { supabase } from '../supabase.js'
import { readAll } from './readAll.js'
import { toLocalISODate, weekStartOf } from './dates.js'
import { dayStreak } from './streak.js'

// Week and month averages for the nutrition diary. Only finished days count:
// today is still being eaten and later days are planned, so both stay out of
// averages and goal adherence.

// Calories count as on target within this share of the target, either way.
export const KCAL_BAND = 0.1

export const shiftDay = (iso, n) => {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + n)
  return toLocalISODate(d)
}

// Same week start as the Stats page (Sunday).
export function periodRange(kind, anchor) {
  const d = new Date(anchor + 'T00:00:00')
  if (kind === 'month') {
    const from = new Date(d.getFullYear(), d.getMonth(), 1)
    const to = new Date(d.getFullYear(), d.getMonth() + 1, 0)
    return { from: toLocalISODate(from), to: toLocalISODate(to) }
  }
  const from = weekStartOf(anchor)
  return { from, to: shiftDay(from, 6) }
}

// Any day inside the previous / next period.
export function shiftPeriod(kind, from, n) {
  if (kind === 'month') {
    const d = new Date(from + 'T00:00:00')
    return toLocalISODate(new Date(d.getFullYear(), d.getMonth() + n, 1))
  }
  return shiftDay(from, 7 * n)
}

export function daysBetween(from, to) {
  const out = []
  for (let d = from; d <= to; d = shiftDay(d, 1)) out.push(d)
  return out
}

function check({ data, error }) {
  if (error) throw error
  return data
}

// Sugar and saturated fat (g) and sodium (mg): null on a row whose food
// doesn't list them.
const EXTRAS = ['sugar', 'sat_fat', 'sodium']
const BASE_COLS = 'date, kcal, protein, carbs, fat, fiber'

export async function getLogTotalsRange(uid, from, to) {
  const ask = (cols) => readAll(() => supabase.from('food_logs').select(cols).eq('user_id', uid).gte('date', from).lte('date', to))
  let res = await ask(`${BASE_COLS}, ${EXTRAS.join(', ')}`)
  // The label nutrient columns arrive with their migration; until then read without them.
  if (res.error?.code === '42703') res = await ask(BASE_COLS)
  return check(res)
}

// band: the coach's on-target range in % (targets.kcal_band), 10 by default.
export function kcalOnTarget(kcal, target, band) {
  const b = band > 0 ? band / 100 : KCAL_BAND
  return target > 0 && Math.abs(kcal - target) <= target * b
}

// days: one row per calendar day of the period, with the day's totals.
// Averages are over finished days that have food logged; water over finished
// days with water logged.
export function periodStats({ from, to, today, foodRows, waterRows, targets, waterGoal }) {
  const byDay = new Map(daysBetween(from, to).map((d) => [d, { date: d, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sat_fat: 0, sodium: 0, has: {}, listedKcal: 0, n: 0, ml: 0, wn: 0 }]))
  for (const r of foodRows || []) {
    const d = byDay.get(r.date)
    if (!d) continue
    d.kcal += Number(r.kcal) || 0
    d.protein += Number(r.protein) || 0
    d.carbs += Number(r.carbs) || 0
    d.fat += Number(r.fat) || 0
    d.fiber += Number(r.fiber) || 0
    let listed = false
    for (const k of EXTRAS) {
      if (r[k] == null) continue
      d[k] += Number(r[k]) || 0
      d.has[k] = true
      listed = true
    }
    if (listed) d.listedKcal += Number(r.kcal) || 0
    d.n++
  }
  for (const r of waterRows || []) {
    const d = byDay.get(r.date)
    if (!d) continue
    d.ml += Number(r.ml) || 0
    d.wn++
  }
  const days = [...byDay.values()].map((d) => ({ ...d, finished: d.date < today, future: d.date > today }))
  const done = days.filter((d) => d.finished)
  const fed = done.filter((d) => d.n > 0)
  const watered = done.filter((d) => d.wn > 0)
  const avg = (rows, k) => (rows.length ? rows.reduce((s, d) => s + d[k], 0) / rows.length : 0)
  // null when nothing logged in the period lists that nutrient.
  const extra = Object.fromEntries(EXTRAS.map((k) => [k, fed.some((d) => d.has[k]) ? avg(fed, k) : null]))
  const fedKcal = fed.reduce((s, d) => s + d.kcal, 0)
  const tp = targets?.protein
  const tk = targets?.kcal
  return {
    days,
    finishedDays: done.length,
    loggedDays: fed.length,
    avg: { kcal: avg(fed, 'kcal'), protein: avg(fed, 'protein'), carbs: avg(fed, 'carbs'), fat: avg(fed, 'fat'), fiber: avg(fed, 'fiber'), ...extra },
    // Share of the logged calories that came from foods listing sugar, saturated fat or sodium.
    extrasCoverage: fedKcal > 0 ? fed.reduce((s, d) => s + d.listedKcal, 0) / fedKcal : 0,
    proteinHits: tp > 0 ? fed.filter((d) => d.protein >= tp).length : null,
    kcalHits: tk > 0 ? fed.filter((d) => kcalOnTarget(d.kcal, tk, targets?.kcal_band)).length : null,
    waterDays: watered.length,
    waterAvg: avg(watered, 'ml'),
    waterHits: waterGoal > 0 ? watered.filter((d) => d.ml >= waterGoal).length : null,
  }
}

// ---------------------------------------------------------------- streak

// The server answers with at most this many rows per request.
const PAGE = 1000

// The food streak for the home screen: { count, start, loggedToday, recent }.
// Reads only the dates, a few weeks at a time, and keeps going back only
// while the run of days reaches the edge of what was read, so a short streak
// is one small request. `recent` is whether anything was logged in the first
// window (three weeks), for hiding the counter from people who don't log.
export async function getFoodStreak(uid, today = toLocalISODate()) {
  const days = new Set()
  let to = today
  let span = 21
  let recent = false
  for (let i = 0; i < 40; i++) {
    const from = shiftDay(to, -(span - 1))
    const rows = check(
      await supabase
        .from('food_logs')
        .select('date')
        .eq('user_id', uid)
        .gte('date', from)
        .lte('date', to)
        .order('date', { ascending: false })
        .limit(PAGE),
    )
    for (const r of rows) days.add(r.date)
    if (i === 0) recent = rows.length > 0
    // A full page may have been cut short: only the days down to its oldest
    // row are known for sure.
    const covered = rows.length >= PAGE ? rows[rows.length - 1].date : from
    const streak = dayStreak(days, today)
    if (!streak.count || streak.start > covered) return { ...streak, recent }
    to = shiftDay(covered, -1)
    span = 60
  }
  return { ...dayStreak(days, today), recent }
}
