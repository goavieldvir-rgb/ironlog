// A real time axis for the weight and measurement charts: a point sits where
// its date is, and the tick labels are a few evenly spaced dates that fit a
// 360px phone. Days are whole-day numbers counted from the epoch (UTC, so
// summer time cannot shift one).
import { fmtDate } from './dates.js'

const DAY_MS = 86400000
const MAX_TICKS = 4
const DAY_STEPS = [1, 2, 3, 5, 7, 10, 14, 21, 28, 35]
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60]

export const isoDayNum = (iso) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / DAY_MS
}
// The calendar day as a local Date (so toLocaleDateString shows that day).
export const dayNumDate = (n) => {
  const u = new Date(n * DAY_MS)
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate())
}

// days: the day numbers being plotted. Returns { domain, ticks, tickFormatter }.
export function timeAxis(days, lang) {
  if (!days.length) return { domain: [0, 1], ticks: [], tickFormatter: () => '' }
  const min = Math.min(...days)
  const max = Math.max(...days)
  const span = max - min
  const dayFmt = (n) => fmtDate(lang, dayNumDate(n), { month: 'short', day: 'numeric' })
  if (span === 0) return { domain: [min - 3, max + 3], ticks: [min], tickFormatter: dayFmt }
  let ticks = []
  let tickFormatter = dayFmt
  if (span <= 70) {
    // Hebrew day labels ("16 בדצמ׳") are wider, so they get one tick fewer.
    const most = lang === 'he' ? MAX_TICKS - 1 : MAX_TICKS
    const step = DAY_STEPS.find((s) => Math.floor(span / s) + 1 <= most) || DAY_STEPS[DAY_STEPS.length - 1]
    for (let d = min; d <= max; d += step) ticks.push(d)
  } else {
    const a = dayNumDate(min)
    const monthIndex = (d) => d.getFullYear() * 12 + d.getMonth()
    const firstMonth = monthIndex(a) + (a.getDate() === 1 ? 0 : 1)
    const build = (step) => {
      const out = []
      for (let m = firstMonth; ; m += step) {
        const d = Date.UTC(Math.floor(m / 12), m % 12, 1) / DAY_MS
        if (d > max) break
        out.push(d)
      }
      return out
    }
    const step = MONTH_STEPS.find((s) => build(s).length <= MAX_TICKS) || MONTH_STEPS[MONTH_STEPS.length - 1]
    ticks = build(step)
    const crossesYears = dayNumDate(min).getFullYear() !== dayNumDate(max).getFullYear()
    // The year goes on the first label and on each January, so it stays short
    // (and on every label when the labels are a year or more apart).
    tickFormatter = (n) => {
      const d = dayNumDate(n)
      return fmtDate(lang, d, crossesYears && (step >= 12 || n === ticks[0] || d.getMonth() === 0) ? { month: 'short', year: 'numeric' } : { month: 'short' })
    }
  }
  return { domain: [min, max], ticks, tickFormatter }
}
