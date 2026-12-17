import React, { useEffect, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { dateLocale, fmtDate } from '../../lib/dates.js'
import { fmt } from '../../lib/nutrition.js'
import { getLogTotalsRange, kcalOnTarget, periodRange, periodStats, shiftDay, shiftPeriod } from '../../lib/nutritionStats.js'
import { getWaterGoal, getWaterLogs, litres } from '../../lib/water.js'
import { LoadError } from '../ui.jsx'
import { Backward, Forward, N, SheetHeader, ToneLabel, Track } from './parts.jsx'
import { useAdmin } from '../../context/AdminContext.jsx'
import { ACCENT_FILL, CHALK, CHALKDIM, MUTED, GRID, SURFACE } from '../../theme.js'

// Week and month averages against the targets, as a view in the diary's
// sheet. Only finished days count (see nutritionStats.js).

const COLORS = { protein: 'rgb(var(--c-muted))', kcal: 'rgb(var(--c-muted))', get hit() { return ACCENT_FILL }, chalkdim: CHALKDIM, grid: GRID }

export default function Trends({ uid, today, targets, onBack, onClose, onPickDay }) {
  const { t, lang } = useLanguage()
  const [kind, setKind] = useState('week')
  // Opens on the period holding yesterday, the last finished day, so a
  // Sunday (or the 1st) shows the week (or month) that just ended.
  const yesterday = shiftDay(today, -1)
  const [anchor, setAnchor] = useState(yesterday)
  const [metric, setMetric] = useState('kcal')
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [reloadN, setReloadN] = useState(0)
  const { from, to } = periodRange(kind, anchor)
  const current = periodRange(kind, today).from === from

  useEffect(() => {
    if (!uid) return
    let off = false
    setData(null)
    Promise.all([getLogTotalsRange(uid, from, to), getWaterLogs(uid, from, to).catch(() => []), getWaterGoal(uid).catch(() => null)])
      .then(([foodRows, waterRows, waterGoal]) => {
        if (off) return
        setData({ foodRows, waterRows, waterGoal })
        setError(null)
      })
      .catch((err) => {
        if (off) return
        console.error(err)
        setError(err)
      })
    return () => {
      off = true
    }
  }, [uid, from, to, reloadN])

  const stats = useMemo(
    () => data && periodStats({ from, to, today, foodRows: data.foodRows, waterRows: data.waterRows, targets, waterGoal: data.waterGoal }),
    [data, from, to, today, targets],
  )

  const d = (iso, opts) => fmtDate(lang, new Date(iso + 'T00:00:00'), opts)
  const prevFrom = periodRange(kind, shiftPeriod(kind, periodRange(kind, today).from, -1)).from
  const relative = current ? t(kind === 'week' ? 'nutrition.thisWeek' : 'nutrition.thisMonth') : from === prevFrom ? t(kind === 'week' ? 'nutrition.lastWeek' : 'nutrition.lastMonth') : null
  const rangeLabel = kind === 'month' ? d(from, { month: 'long', year: 'numeric' }) : `${d(from, { day: 'numeric', month: 'short' })} – ${d(to, { day: 'numeric', month: 'short' })}`

  function pickKind(k) {
    setKind(k)
    setAnchor(yesterday)
  }

  return (
    <>
      <SheetHeader title={t('nutrition.averages')} onBack={onBack} onClose={onClose} />
      <div className="flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] flex flex-col gap-4">
        <div role="radiogroup" aria-label={t('nutrition.period')} className="grid grid-cols-2 gap-1 p-1 mt-2 rounded-[14px] bg-surface2">
          {['week', 'month'].map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => pickKind(k)}
              className={`hit min-h-[40px] rounded-[11px] text-sm font-medium press transition-colors ${kind === k ? 'bg-chalk text-ink' : 'text-chalkdim hover:text-chalk'}`}
            >
              {t(k === 'week' ? 'nutrition.week' : 'nutrition.month')}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => setAnchor(shiftPeriod(kind, from, -1))} aria-label={t('nutrition.prevPeriod')} className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-surface2 hover:bg-overlay/10 press shrink-0">
            <Backward size={22} />
          </button>
          <div className="text-center min-w-0">
            {relative && <div className="eyebrow">{relative}</div>}
            <div className="text-lg truncate">
              <bdi>{rangeLabel}</bdi>
            </div>
          </div>
          <button type="button" disabled={current} onClick={() => setAnchor(shiftPeriod(kind, from, 1))} aria-label={t('nutrition.nextPeriod')} className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-surface2 hover:bg-overlay/10 press shrink-0 disabled:opacity-30 disabled:pointer-events-none">
            <Forward size={22} />
          </button>
        </div>

        {error && <LoadError onRetry={() => setReloadN((n) => n + 1)} />}
        {!error && !stats && <p className="eyebrow animate-pulse">{t('common.loading')}</p>}
        {stats && (
          <>
            {stats.loggedDays === 0 ? (
              <div className="bg-surface2 rounded-[20px] p-5">
                <p className="text-sm text-chalkdim">{t('nutrition.noFinishedDays')}</p>
              </div>
            ) : (
              <>
                <Averages stats={stats} targets={targets} waterGoal={data.waterGoal} />
                <OnTarget stats={stats} targets={targets} waterGoal={data.waterGoal} />
              </>
            )}
            {stats.loggedDays > 0 && <DailyChart stats={stats} kind={kind} targets={targets} metric={metric} setMetric={setMetric} onPickDay={onPickDay} />}
            <p className="text-chalkdim text-xs">{t('nutrition.averagesNote')}</p>
          </>
        )}
      </div>
    </>
  )
}

function Averages({ stats, targets, waterGoal }) {
  const { t } = useLanguage()
  const g = t('nutrition.g')
  const k = t('nutrition.kcalUnit')
  const { avg } = stats
  // Fiber and what else a label lists stay folded away under the macros.
  const [open, setOpen] = useState(false)
  const mg = t('nutrition.mg')
  const more = [
    ['fiber', t('nutrition.fiber'), avg.fiber, g, targets?.fiber],
    ['sugar', t('nutrition.sugar'), avg.sugar, g],
    ['sat_fat', t('nutrition.satFat'), avg.sat_fat, g],
    ['sodium', t('nutrition.sodium'), avg.sodium, mg],
  ]
  const covered = Math.round(stats.extrasCoverage * 100)
  return (
    <div className="bg-surface2 rounded-[20px] p-5 flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="eyebrow">{t('nutrition.dailyAverage')}</h3>
        <span className="text-chalkdim text-xs whitespace-nowrap">{t('nutrition.daysLogged', { n: stats.loggedDays, total: stats.finishedDays })}</span>
      </div>

      <AvgRow tone="protein" label={t('nutrition.protein')} value={avg.protein} target={targets?.protein} unit={g} big targetDigits={1} />
      <AvgRow tone="kcal" label={t('nutrition.calories')} value={avg.kcal} target={targets?.kcal} unit={k} />

      {/* A div, not a button: it holds the macro cells and their bars. */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          setOpen((o) => !o)
        }}
        aria-expanded={open}
        className="relative grid grid-cols-2 gap-4 border-t border-overlay/[0.06] pt-4 pb-5 cursor-pointer press"
      >
        {[
          ['carbs', t('nutrition.carbs'), avg.carbs, targets?.carbs],
          ['fat', t('nutrition.fat'), avg.fat, targets?.fat],
        ].map(([tone, label, v, target]) => (
          <div key={tone}>
            <div className="flex items-baseline justify-between gap-2">
              <ToneLabel>{label}</ToneLabel>
              <span className="text-chalkdim text-sm whitespace-nowrap">
                <N mono className="text-chalk">{fmt(v, 0)}</N>
                {target != null && (
                  <>
                    {' / '}
                    <N mono>{fmt(target, 1)}</N>
                  </>
                )}{' '}
                {g}
              </span>
            </div>
            {target > 0 && (
              <div className="mt-2">
                <Track value={v} max={target} size="sm" tone={tone} />
              </div>
            )}
          </div>
        ))}
        <ChevronDown size={16} aria-hidden="true" className={`absolute bottom-0 inset-x-0 mx-auto text-chalkdim transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
        <span className="sr-only">{t('nutrition.moreNutrients')}</span>
      </div>

      {open && (
        <div className="flex flex-col gap-2.5 -mt-1">
          {more.map(([key, label, v, unit, target]) => (
            <div key={key} className="flex items-baseline justify-between gap-3">
              <ToneLabel>{label}</ToneLabel>
              <span className="text-chalkdim text-sm whitespace-nowrap">
                {v == null ? (
                  '—'
                ) : (
                  <>
                    <N mono className="text-chalk">{fmt(v, 0)}</N>
                    {target > 0 && (
                      <>
                        {' / '}
                        <N mono>{fmt(target, 0)}</N>
                      </>
                    )}{' '}
                    {unit}
                  </>
                )}
              </span>
            </div>
          ))}
          {covered < 100 && <p className="text-chalkdim text-xs">{t('nutrition.moreNutrientsNote', { n: covered })}</p>}
        </div>
      )}

      {stats.waterDays > 0 && (
        <AvgRow tone="water" label={t('water.title')} value={Number(litres(stats.waterAvg))} target={waterGoal ? Number(litres(waterGoal)) : null} unit={t('water.litres')} digits={1} />
      )}
    </div>
  )
}

function AvgRow({ tone, label, value, target, unit, big = false, digits = 0, targetDigits = digits }) {
  const { t } = useLanguage()
  return (
    <div className={big ? '' : 'border-t border-overlay/[0.06] pt-4'}>
      <ToneLabel>{label}</ToneLabel>
      <div className="flex items-baseline gap-2 mt-1">
        <N mono className={`${big ? 'text-3xl' : 'text-xl'} leading-none`}>{fmt(value, digits)}</N>
        <span className="text-chalkdim text-sm whitespace-nowrap">
          {target != null ? (
            <>
              {t('nutrition.of')} <N mono>{fmt(target, targetDigits)}</N> {unit}
            </>
          ) : (
            unit
          )}
        </span>
      </div>
      {target > 0 && (
        <div className={big ? 'mt-3' : 'mt-2.5'}>
          <Track value={value} max={target} tone={tone} />
        </div>
      )}
    </div>
  )
}

function OnTarget({ stats, targets, waterGoal }) {
  const { t } = useLanguage()
  const rows = [
    ['protein', t('nutrition.protein'), t('nutrition.ruleProtein'), stats.proteinHits, stats.loggedDays],
    ['kcal', t('nutrition.calories'), t('nutrition.ruleKcal', { n: targets?.kcal_band > 0 ? targets.kcal_band : 10 }), stats.kcalHits, stats.loggedDays],
  ]
  if (stats.waterDays > 0) rows.push(['water', t('water.title'), t('nutrition.ruleWater'), waterGoal ? stats.waterHits : null, stats.waterDays])
  return (
    <div className="bg-surface2 rounded-[20px] p-5 flex flex-col gap-3">
      <h3 className="eyebrow">{t('nutrition.daysOnTarget')}</h3>
      {rows.map(([tone, label, rule, hits, total]) => (
        <div key={tone} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <ToneLabel plain>
              <span className="text-chalk text-sm">{label}</span>
            </ToneLabel>
            <p className="text-chalkdim text-xs mt-0.5">{hits == null ? t('nutrition.noTargetSet') : rule}</p>
          </div>
          {hits != null && (
            <span className={`text-sm whitespace-nowrap shrink-0 ${hits === total ? 'text-chalk' : 'text-chalkdim'}`}>
              {t('nutrition.hitsOf', { n: hits, total })}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

function DailyChart({ stats, kind, targets, metric, setMetric, onPickDay }) {
  useAdmin() // redraw in the coach's color once it loads
  const { t, lang } = useLanguage()
  const target = metric === 'kcal' ? targets?.kcal : targets?.protein
  const isHit = (day) => (metric === 'kcal' ? kcalOnTarget(day.kcal, target, targets?.kcal_band) : target > 0 && day.protein >= target)
  const rows = stats.days.map((day) => {
    const date = new Date(day.date + 'T00:00:00')
    return {
      date: day.date,
      label: kind === 'week' ? date.toLocaleDateString(dateLocale(lang), { weekday: 'short' }) : String(date.getDate()),
      value: day.finished && day.n > 0 ? Math.round(day[metric]) : null,
      pickable: day.finished && !day.future,
      hit: day.finished && day.n > 0 && isHit(day),
    }
  })
  const unit = metric === 'kcal' ? t('nutrition.kcalUnit') : t('nutrition.g')
  return (
    <div className="bg-surface2 rounded-[20px] p-5 flex flex-col gap-3">
      <h3 className="eyebrow">{t('nutrition.perDay')}</h3>
      <div className="flex gap-1.5" role="group" aria-label={t('nutrition.chartShows')}>
        {[
          ['kcal', t('nutrition.calories')],
          ['protein', t('nutrition.protein')],
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMetric(k)}
            aria-pressed={metric === k}
            className={`min-h-[44px] px-4 rounded-full text-sm press ${metric === k ? 'bg-chalk text-ink font-medium' : 'bg-surface2 text-chalkdim hover:text-chalk'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div dir="ltr">
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={COLORS.grid} vertical={false} />
            <XAxis dataKey="label" stroke={COLORS.chalkdim} fontSize={12} tickLine={false} axisLine={false} interval={kind === 'week' ? 0 : 'preserveStartEnd'} minTickGap={8} />
            <YAxis stroke={COLORS.chalkdim} fontSize={12} tickLine={false} axisLine={false} width={40} />
            <Tooltip
              cursor={{ fill: 'rgb(var(--overlay) / 0.04)' }}
              contentStyle={{ background: SURFACE, border: 0, borderRadius: 12, fontSize: 13 }}
              labelStyle={{ color: CHALK }}
              formatter={(v) => [`${v} ${unit}`, metric === 'kcal' ? t('nutrition.calories') : t('nutrition.protein')]}
            />
            {target > 0 && <ReferenceLine y={target} stroke={COLORS.chalkdim} strokeDasharray="4 4" ifOverflow="extendDomain" />}
            <Bar
              dataKey="value"
              radius={[3, 3, 0, 0]}
              onClick={(row) => onPickDay && row?.pickable && onPickDay(row.date)}
              style={onPickDay ? { cursor: 'pointer' } : undefined}
            >
              {rows.map((r, i) => (
                <Cell key={i} fill={r.hit ? COLORS.hit : COLORS[metric]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {target > 0 && (
        <p className="text-chalkdim text-xs flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-accent shrink-0" aria-hidden="true" />
          {metric === 'kcal' ? t('nutrition.legendKcal') : t('nutrition.legendProtein')}
        </p>
      )}
    </div>
  )
}
