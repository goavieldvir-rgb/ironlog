import React from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { Card } from '../ui.jsx'
import { dateLocale, fmtDate } from '../../lib/dates.js'

const BAR_H = 112 // px for the tallest bar; labels sit above it

// The last seven finished days as bars against the calorie target. Colour is
// never the only signal: a bar on target is green, above or below gets an
// arrow over it, and a day with nothing logged is a dashed empty slot.
export default function FoodWeek({ days, targets }) {
  const { t, lang } = useLanguage()
  const f = (k) => t(`coachUi.food.${k}`)
  const target = Number(targets?.kcal) > 0 ? Number(targets.kcal) : null
  const maxKcal = Math.max(0, ...days.map((d) => d.kcal))
  const scale = Math.max(target ? target * 1.3 : 0, maxKcal) || 1
  const fmt = (n) => n.toLocaleString(dateLocale(lang))
  const anyLogged = days.some((d) => d.logged)

  return (
    <Card className="flex flex-col gap-3" data-shot="food-week">
      <div>
        <h2 className="text-base text-chalk">{f('title')}</h2>
        <p className="text-xs text-chalkdim mt-0.5 num">{target ? `${f('hint')} \u00b7 ${f('targetLine')(fmt(target))}` : f('hintNoTarget')}</p>
      </div>

      <div className="relative" style={{ height: BAR_H + 36 }}>
        {target && (
          <div className="absolute inset-x-0 border-t border-dashed border-chalkdim/70 pointer-events-none" style={{ bottom: Math.round((target / scale) * BAR_H) }} />
        )}
        <ul className="absolute inset-0 grid grid-cols-7 gap-1.5">
          {days.map((d) => {
            const day = fmtDate(lang, new Date(d.date + 'T00:00:00'), { weekday: 'long', month: 'short', day: 'numeric' })
            const note = d.proteinHit == null ? '' : d.proteinHit ? f('proteinHit') : f('proteinMiss')
            return (
              <li key={d.date} data-day={d.date} data-status={d.status} aria-label={f('dayAria')(day, f('status')[d.status], d.kcal ? fmt(d.kcal) : 0, d.protein, note)} className="flex flex-col justify-end items-center min-w-0">
                {d.logged ? (
                  <>
                    <span aria-hidden="true" className="flex flex-col items-center">
                      {(d.status === 'over' || d.status === 'under') &&
                        (d.status === 'over' ? <ArrowUp size={11} className="text-accent" strokeWidth={3} /> : <ArrowDown size={11} className="text-accent" strokeWidth={3} />)}
                      <span className="num text-[10px] leading-4 text-chalk">{fmt(d.kcal)}</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={`w-full max-w-[28px] rounded-t-[6px] ${d.status === 'on' ? 'bg-good' : d.status === 'logged' ? 'bg-chalkdim' : 'bg-accent'}`}
                      style={{ height: Math.max(4, Math.round((d.kcal / scale) * BAR_H)) }}
                    />
                  </>
                ) : (
                  <span aria-hidden="true" className="w-full max-w-[28px] h-8 rounded-[6px] border border-dashed border-chalkdim/50" />
                )}
              </li>
            )
          })}
        </ul>
      </div>

      <ul className="grid grid-cols-7 gap-1.5 border-t border-line pt-1.5" aria-hidden="true">
        {days.map((d) => (
          <li key={d.date} className="text-center text-[11px] leading-4 text-chalkdim truncate">
            {fmtDate(lang, new Date(d.date + 'T00:00:00'), { weekday: 'short' })}
          </li>
        ))}
      </ul>

      {!anyLogged ? (
        <p className="text-sm text-chalkdim">{f('empty')}</p>
      ) : (
        <div>
          <p className="text-[11px] leading-4 text-chalkdim">{f('protein')}</p>
          <ul className="grid grid-cols-7 gap-1.5 mt-0.5" aria-hidden="true">
            {days.map((d) => (
              <li key={d.date} className={`text-center text-[12px] leading-5 num ${d.logged ? (d.proteinHit === false ? 'text-chalkdim' : 'text-chalk') : 'text-chalkdim'}`}>
                {d.logged ? d.protein : '\u2013'}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
