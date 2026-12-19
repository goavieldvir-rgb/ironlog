import React from 'react'
import { Check, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { Card } from '../ui.jsx'
import { fmtDate } from '../../lib/dates.js'
import { weekdayName } from './insightText.js'

// This week, day by day. Each day says what happened with an icon and a
// caption, not just a colour: a check for a workout done, an X on a planned
// day that passed with no workout, a dashed outline with a dot for a workout
// still to come, and a quiet empty cell for rest.
export default function WeekStrip({ days, summary, onOpen }) {
  const { t, lang } = useLanguage()
  const w = (k) => t(`coachUi.week.${k}`)

  let headline
  if (summary.hasPlan) headline = w('headDone')(summary.done, summary.planned)
  else if (summary.planned) headline = w('headGoal')(summary.done, summary.planned)
  else headline = w('headFree')(summary.done)
  const nextDay = summary.next ? weekdayName(lang, summary.next.dow) : null

  const caption = (d) => {
    if (d.state === 'missed') return w('missed')
    // With no weekly plan an empty day is just empty, not a rest day.
    if (d.state === 'rest') return summary.hasPlan ? w('rest') : ''
    if (d.state === 'planned') return d.routineName || w('planned')
    // Done: the planned routine, "Extra" on an unplanned day of a planned week,
    // or the workout's own name when there is no plan to compare with.
    if (d.extra) return w('extra')
    if (d.planned) return d.routineName || d.sessionName || w('planned')
    return d.freestyle ? t('workout.freestyleSession') : d.sessionName || ''
  }

  return (
    <Card className="flex flex-col gap-3" data-shot="week">
      <div className="min-w-0">
        <h2 className="text-base text-chalk">{t('person.thisWeek')}</h2>
        <p className="text-[13px] leading-5 text-chalkdim mt-0.5">
          <span>{headline}</span>
          {summary.missed > 0 && <span className="font-semibold text-accent">{` \u00b7 ${w('missedCount')(summary.missed)}`}</span>}
          {nextDay && <span>{` \u00b7 ${w('next')(nextDay, summary.next.routineName)}`}</span>}
        </p>
      </div>
      <ul className="grid grid-cols-7 gap-1" aria-label={w('listAria')(headline)}>
        {days.map((d) => {
          const long = fmtDate(lang, new Date(d.iso + 'T00:00:00'), { weekday: 'long', month: 'short', day: 'numeric' })
          const stateWord = d.state === 'done' && d.extra ? w('state').extra : w('state')[d.state]
          const cap = caption(d)
          const label = w('dayAria')(long, stateWord, d.state === 'missed' || d.state === 'planned' ? d.routineName : cap, d.today) + (d.state === 'done' ? `. ${w('openHint')}` : '')
          const inner = (
            <>
              <span className={`block w-full truncate text-center text-[11px] leading-4 ${d.today ? 'text-accent font-semibold' : 'text-chalkdim'}`}>
                {d.today ? w('today') : fmtDate(lang, new Date(d.iso + 'T00:00:00'), { weekday: 'short' })}
              </span>
              <span
                aria-hidden="true"
                className={`flex items-center justify-center w-full h-11 rounded-[10px] ${
                  d.state === 'done'
                    ? 'bg-chalk text-ink'
                    : d.state === 'missed'
                      ? 'bg-accentsoft text-accent'
                      : d.state === 'planned'
                        ? 'border border-dashed border-chalkdim/60'
                        : 'bg-surface2'
                }`}
              >
                {d.state === 'done' && <Check size={18} strokeWidth={2.5} />}
                {d.state === 'missed' && <X size={18} strokeWidth={2.5} />}
                {d.state === 'planned' && <span className="w-1.5 h-1.5 rounded-full bg-chalkdim" />}
              </span>
              <span className="block w-full text-center text-[11px] leading-[14px] text-chalkdim break-words line-clamp-2">{cap}</span>
            </>
          )
          return (
            <li key={d.iso} data-day={d.iso} data-state={d.state} className="min-w-0">
              {d.state === 'done' && d.sessionId ? (
                <button type="button" onClick={() => onOpen(d.sessionId)} aria-label={label} className="press flex flex-col items-stretch gap-1 w-full min-w-0">
                  {inner}
                </button>
              ) : (
                <div role="img" aria-label={label} className="flex flex-col items-stretch gap-1 min-w-0">
                  {inner}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
