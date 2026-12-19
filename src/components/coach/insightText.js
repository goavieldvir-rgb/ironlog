import { fmtDate, dateLocale } from '../../lib/dates.js'
import { measurementLabel } from '../../lib/measurements.js'

// Turns an insight's plain params (see lib/coachInsights.js) into the display
// strings its sentence is written with: dates and weekdays in the app
// language, units by name, and numbers or free text isolated so they keep
// their own direction inside Hebrew sentences.
const LRI = '\u2066'
const FSI = '\u2068'
const PDI = '\u2069'

export const weekdayName = (lang, dow, style = 'long') => fmtDate(lang, new Date(2023, 0, 1 + Number(dow)), { weekday: style })
export const shortDate = (lang, iso) => fmtDate(lang, new Date(iso + 'T00:00:00'), { month: 'short', day: 'numeric' })

// "−2" with a real minus sign, "+0.4" for a rise.
export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : '0')

export function formatParams(t, lang, params = {}, { types, isolate = true } = {}) {
  const units = t('insight.units')
  const wrap = (s, mark) => (isolate && s !== '' ? `${mark}${s}${PDI}` : s)
  const out = {}
  for (const [k, v] of Object.entries(params)) {
    if (v == null) {
      out[k] = ''
    } else if (k === 'unit') {
      const u = units?.[v] ?? v
      // No space before a percent sign or when there is no unit at all.
      // A percent sign rides inside the number's own isolate (see 'change'),
      // or it would jump to the wrong side of the minus in Hebrew.
      out[k] = v === '%' && params.change != null ? '' : v === '%' || v === '' ? u : ` ${u}`
    } else if (k === 'dow') {
      out[k] = weekdayName(lang, v)
    } else if (k === 'date' || k.endsWith('Date')) {
      out[k] = wrap(shortDate(lang, v), FSI)
    } else if (k === 'kind') {
      out[k] = wrap(measurementLabel(v, types, t, lang), FSI)
    } else if (k === 'change') {
      out[k] = wrap(signed(v) + (params.unit === '%' ? '%' : ''), LRI)
    } else if (k === 'pct') {
      // The sign sits inside the isolate so it stays on the number's side in Hebrew.
      out[k] = wrap(`${v}%`, LRI)
    } else if (typeof v === 'number') {
      out[k] = wrap(v >= 1000 ? v.toLocaleString(dateLocale(lang)) : String(v), LRI)
    } else {
      out[k] = wrap(String(v), FSI)
    }
  }
  return out
}

// The sentence for one insight line.
export function insightText(t, lang, ins, opts) {
  const fn = t(ins.key)
  return typeof fn === 'function' ? fn(formatParams(t, lang, ins.params, opts), ins.params || {}) : String(fn)
}

// The message a "Message" button puts in the composer. Plain text: no
// isolates, the trainee's first name up front.
export function draftText(t, lang, action, { name = '', types } = {}) {
  const fn = t(`insight.draft.${action.draft}`)
  if (typeof fn !== 'function') return ''
  const first = String(name || '').trim().split(/\s+/)[0]
  const hi = lang === 'he' ? (first ? `היי ${first}, ` : 'היי, ') : first ? `Hi ${first}, ` : 'Hi, '
  const p = formatParams(t, lang, action.params, { types, isolate: false })
  return fn({ ...p, hi }, action.params || {})
}
