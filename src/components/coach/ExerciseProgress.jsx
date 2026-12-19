import React, { useState } from 'react'
import { ArrowRight, Minus, TrendingDown, TrendingUp } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { Card } from '../ui.jsx'
import { formatSeconds } from '../../lib/timed.js'

const SHOWN = 6

const CHIP = {
  up: { Icon: TrendingUp, tone: 'text-good', line: 'text-good' },
  stuck: { Icon: Minus, tone: 'text-accent', line: 'text-accent' },
  down: { Icon: TrendingDown, tone: 'text-accent', line: 'text-accent' },
  steady: { Icon: Minus, tone: 'text-chalkdim', line: 'text-chalkdim' },
}

// "60 kg × 8", "12 reps", "1:30", "25 min": the top set in plain words.
export function setText(t, kind, p, rawUnit) {
  const unit = t('insight.units')?.[rawUnit] ?? rawUnit
  const w = Number(p.weight) || 0
  if (kind === 'cardio') return t('person.minutes')(p.minutes)
  if (kind === 'timed') return `${formatSeconds(p.secs, t('dashboard.secShort'))}${w > 0 ? ` +${w} ${unit}` : ''}`
  if (kind === 'bodyweight') return `${t('coachUi.progress.reps')(p.reps)}${w > 0 ? ` +${w} ${unit}` : ''}`
  return `${w} ${unit} \u00d7 ${p.reps}`
}

// A 64x24 line of the top set over the last workouts. Decoration only: the
// numbers beside it say the same thing. Mirrored in RTL so time reads the
// way the app's charts do.
function Spark({ points, tone, rtl }) {
  const vals = points.map((p) => p.value)
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const span = hi - lo || 1
  const W = 64
  const H = 24
  const pad = 3
  const xy = vals.map((v, i) => {
    const x = pad + (i * (W - pad * 2)) / Math.max(1, vals.length - 1)
    const y = hi === lo ? H / 2 : H - pad - ((v - lo) / span) * (H - pad * 2)
    return [rtl ? W - x : x, y]
  })
  const last = xy[xy.length - 1]
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className={`shrink-0 ${tone}`}>
      <polyline points={xy.map((q) => q.join(',')).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.25" fill="currentColor" />
    </svg>
  )
}

// What changed in each lift, in the order a coach should look: drops and
// plateaus first, then what is going up. Tapping a row opens the latest
// workout that has it.
export default function ExerciseProgress({ items, loading, error, onOpen }) {
  const { t, lang } = useLanguage()
  const [all, setAll] = useState(false)
  const p = (k) => t(`coachUi.progress.${k}`)
  const list = items || []
  const shown = all ? list : list.slice(0, SHOWN)
  return (
    <Card className="flex flex-col gap-2" data-shot="exercise-progress">
      <div>
        <h2 className="text-base text-chalk">{p('title')}</h2>
        <p className="text-xs text-chalkdim mt-0.5">{p('hint')}</p>
      </div>
      {loading && !items ? (
        <p className="text-sm text-chalkdim">{p('loading')}</p>
      ) : error && !items ? (
        <p className="text-sm text-chalkdim">{p('error')}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-chalkdim">{p('empty')}</p>
      ) : (
        <>
          <ul className="flex flex-col -my-1">
            {shown.map((it) => {
              const chip = CHIP[it.status]
              const a = setText(t, it.kind, it.first, it.unit)
              const b = setText(t, it.kind, it.latest, it.unit)
              const same = a === b
              const word = p('status')[it.status]
              return (
                <li key={it.id} data-status={it.status} className="border-t border-line first:border-t-0">
                  <button
                    type="button"
                    onClick={() => onOpen(it.lastSessionId)}
                    aria-label={p('rowAria')(it.name, word, same ? `${b}, ${p('sameAs')(it.sessions)}` : `${a} \u2192 ${b}`)}
                    className="press-row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 w-full min-h-[56px] py-2 text-start"
                  >
                    <span className="truncate text-sm font-medium" dir="auto">{it.name}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-surface2 text-chalk text-xs font-medium px-2 py-1 justify-self-end">
                      <chip.Icon size={14} className={chip.tone} aria-hidden="true" />
                      {word}
                    </span>
                    <span className="min-w-0 text-xs text-chalkdim num inline-flex items-center flex-wrap gap-x-1.5">
                      {same ? (
                        <>
                          <bdi dir="ltr">{b}</bdi>
                          <span>{p('sameAs')(it.sessions)}</span>
                        </>
                      ) : (
                        <>
                          <bdi dir="ltr">{a}</bdi>
                          <ArrowRight size={12} className="shrink-0 rtl:-scale-x-100" aria-hidden="true" />
                          <bdi dir="ltr" className="text-chalk">{b}</bdi>
                        </>
                      )}
                    </span>
                    <Spark points={it.points} tone={chip.line} rtl={lang === 'he'} />
                  </button>
                </li>
              )
            })}
          </ul>
          {list.length > SHOWN && (
            <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="press self-start min-h-[44px] text-sm font-semibold text-chalk">
              {all ? p('showLess') : p('showAll')(list.length)}
            </button>
          )}
        </>
      )}
    </Card>
  )
}
