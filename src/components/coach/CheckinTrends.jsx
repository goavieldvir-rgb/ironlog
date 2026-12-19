import React from 'react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { Card } from '../ui.jsx'
import { questionText } from '../../lib/checkins.js'
import { dateLocale } from '../../lib/dates.js'
import { signed } from './insightText.js'

const WEEKS = 8
const SLOT = 22 // px: room for the biggest dot

const numOf = (v) => (v === '' || v == null ? NaN : Number(v))

// How each answered scale or number question moved over the last check-ins:
// a row of dots, bigger for a higher answer, oldest first (right to left in
// Hebrew, like the app's charts), with the latest value beside it. Numbers
// are shown as asked: the page does not say whether higher is better.
export default function CheckinTrends({ checkins }) {
  const { t, lang } = useLanguage()
  const c = (k) => t(`coachUi.checkin.${k}`)
  const list = [...(checkins || [])].sort((a, b) => (a.week_start < b.week_start ? 1 : -1)).slice(0, WEEKS)
  const latest = list[0]
  if (!latest) return null
  const rows = (latest.questions || [])
    .filter((q) => q.type === 'scale' || q.type === 'number')
    .map((q) => {
      // Oldest first; a week without an answer is a gap.
      const series = [...list].reverse().map((ck) => numOf(ck.answers?.[q.id]))
      return { q, series }
    })
    .filter((r) => r.series.some((v) => isFinite(v)))
  if (rows.length === 0) return null

  return (
    <Card className="flex flex-col gap-2" data-shot="checkin-trends">
      <div>
        <h2 className="text-base text-chalk">{c('title')}</h2>
        <p className="text-xs text-chalkdim mt-0.5">{c('hint')}</p>
      </div>
      <ul className="flex flex-col">
        {rows.map(({ q, series }) => {
          const name = questionText(q, lang)
          const now = series[series.length - 1]
          const prevVals = series.slice(0, -1).filter((v) => isFinite(v))
          const prev = prevVals.length ? prevVals[prevVals.length - 1] : null
          const fmt = (n) => n.toLocaleString(dateLocale(lang))
          if (q.type === 'number') {
            const change = isFinite(now) && prev != null ? Math.round((now - prev) * 100) / 100 : null
            const changeText = change ? signed(change) : ''
            return (
              <li key={q.id} data-q={q.id} className="flex items-center gap-3 py-2.5 border-t border-line first:border-t-0" role="group" aria-label={c('numberAria')(name, isFinite(now) ? fmt(now) : c('skipped'), changeText)}>
                <p className="flex-1 min-w-0 text-sm line-clamp-2 break-words" dir="auto">{name}</p>
                <div className="shrink-0 text-end num">
                  <bdi dir="ltr" className="block text-base font-semibold text-chalk">{isFinite(now) ? fmt(now) : '\u2013'}</bdi>
                  {changeText && <bdi dir="ltr" className="block text-[11px] text-chalkdim">{changeText}</bdi>}
                </div>
              </li>
            )
          }
          // The question gets its own line so it never fights the dots for room at 320px.
          return (
            <li key={q.id} data-q={q.id} className="flex flex-col gap-1.5 py-2.5 border-t border-line first:border-t-0" role="group" aria-label={c('rowAria')(name, series.map((v) => (isFinite(v) ? v : c('skipped'))).join(', '), isFinite(now) ? now : c('skipped'))}>
              <p className="text-sm line-clamp-2 break-words" dir="auto" aria-hidden="true">{name}</p>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center" aria-hidden="true">
                  {series.map((v, i) => {
                    const last = i === series.length - 1
                    const size = isFinite(v) ? 6 + (Math.min(5, Math.max(1, v)) - 1) * 4 : 0
                    return (
                      <span key={i} className="inline-flex items-center justify-center" style={{ width: SLOT, height: SLOT }}>
                        {isFinite(v) ? (
                          <span className={`rounded-full ${last ? 'bg-chalk' : 'bg-chalkdim/60'}`} style={{ width: size, height: size }} />
                        ) : (
                          <span className="rounded-full border border-dashed border-chalkdim/60" style={{ width: 6, height: 6 }} />
                        )}
                      </span>
                    )
                  })}
                </div>
                <div className="shrink-0 text-end num" aria-hidden="true">
                  <bdi dir="ltr" className="text-base font-semibold text-chalk">{isFinite(now) ? c('latest')(now) : '\u2013'}</bdi>
                  {prev != null && <span className="text-[11px] text-chalkdim ms-1.5">{c('was')(prev)}</span>}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
