import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Droplet, Scale, Check } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { toLocalISODate } from '../lib/dates.js'
import { getLogs, getTargets, sumLogs, fmt, LOGS_EVENT } from '../lib/nutrition.js'
import { getWaterLogs, getWaterGoal, sumMl, litres } from '../lib/water.js'
import { N, Track } from './nutrition/parts.jsx'
import { HomeFoodSkeleton } from './Skeletons.jsx'

// The food and water half of the home card: the same protein-first summary the
// Nutrition page opens with, plus today's water and the latest weight. Every
// part links to where it is edited.

const cache = new Map() // `${uid}|${date}` -> { totals, targets, waterMl, goalMl }

// Water and targets are optional features (their tables may not exist for an
// account yet): a failure there leaves that part out instead of the whole card.
const soft = (p) => p.catch((err) => {
  console.error(err)
  return undefined
})

function useToday(uid) {
  const today = toLocalISODate()
  const key = `${uid}|${today}`
  const [data, setData] = useState(() => cache.get(key) || null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!uid) return undefined
    let off = false
    setData(cache.get(key) || null)
    setFailed(false)
    const load = () =>
      Promise.all([getLogs(uid, today), soft(getTargets(uid)), soft(getWaterLogs(uid, today, today)), soft(getWaterGoal(uid))])
        .then(([logs, targets, water, goalMl]) => {
          const next = { totals: sumLogs(logs), targets: targets || null, waterMl: water ? sumMl(water) : null, goalMl: goalMl ?? null }
          cache.set(key, next)
          if (!off) {
            setData(next)
            setFailed(false)
          }
        })
        .catch((err) => {
          console.error(err)
          if (!off) setFailed(true)
        })
    load()
    window.addEventListener(LOGS_EVENT, load)
    return () => {
      off = true
      window.removeEventListener(LOGS_EVENT, load)
    }
  }, [uid, key, today])
  return { data, failed }
}

export default function HomeToday({ uid, weight }) {
  const { t } = useLanguage()
  const { data, failed } = useToday(uid)
  const g = t('nutrition.g')
  const k = t('nutrition.kcalUnit')
  const totals = data?.totals
  const targets = data?.targets
  const pLeft = targets?.protein != null && totals ? targets.protein - totals.protein : null
  const kLeft = targets?.kcal != null && totals ? targets.kcal - totals.kcal : null
  const hasWater = data?.waterMl != null
  const hasWeight = !!weight
  return (
    <section className="bg-surface rounded-[22px] overflow-hidden">
      {totals && (
        <Link to="/nutrition" className="press-row p-5 flex flex-col gap-2.5 hover:bg-surface2 transition-colors" aria-label={t('nutrition.protein')}>
          <div className="flex items-baseline flex-wrap gap-x-2">
            <N mono className="text-[2.125rem] leading-9 font-semibold">{fmt(totals.protein, 0)}</N>
            <span className="text-chalkdim text-[0.875rem]">
              {targets?.protein != null ? (
                <>{t('nutrition.of')} <N mono>{fmt(targets.protein, 1)}</N> {g} {t('nutrition.proteinWord')}</>
              ) : (
                <>{g} {t('nutrition.proteinWord')}</>
              )}
            </span>
          </div>
          {targets?.protein > 0 && <Track value={totals.protein} max={targets.protein} tone="protein" />}
          {pLeft != null && pLeft <= 0 && (
            <p className="inline-flex items-center gap-1 text-chalk text-[0.875rem]">
              <Check size={16} aria-hidden="true" /> {t('nutrition.targetReached')}
            </p>
          )}
          <div className="flex justify-between gap-3 text-[0.875rem] mt-1">
            <span className="whitespace-nowrap">
              <N mono className="font-semibold">{fmt(totals.kcal, 0)}</N>{' '}
              <span className="text-chalkdim">
                {targets?.kcal != null ? (
                  <>{t('nutrition.of')} <N mono>{fmt(targets.kcal, 0)}</N> {k}</>
                ) : (
                  k
                )}
              </span>
            </span>
            {kLeft != null && (
              <span className="text-chalkdim whitespace-nowrap">
                <N mono>{fmt(Math.abs(kLeft), 0)}</N> {kLeft >= 0 ? t('nutrition.left') : t('nutrition.overTarget')}
              </span>
            )}
          </div>
          {targets?.kcal > 0 && <Track value={totals.kcal} max={targets.kcal} tone="kcal" />}
        </Link>
      )}
      {!totals && !failed && <HomeFoodSkeleton />}
      {failed && !totals && <p className="px-5 pt-5 text-[0.875rem] text-chalkdim">{t('nutrition.loadFailed')}</p>}
      <div className="px-5 pb-5 pt-1">
        <Link to="/nutrition" className="press h-[44px] rounded-[14px] bg-overlay/[0.09] text-chalk hover:bg-overlay/[0.14] text-[0.9375rem] font-semibold flex items-center justify-center gap-2">
          <Plus size={18} aria-hidden="true" />
          {t('nutrition.addFood')}
        </Link>
      </div>
      {(hasWater || hasWeight) && (
        <div className={`grid border-t border-overlay/[0.07] ${hasWater && hasWeight ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {hasWater && (
            <Link to="/nutrition" state={{ focus: 'water' }} className="press-row px-3 py-2 min-h-11 flex items-center justify-center gap-2 hover:bg-surface2 transition-colors">
              <Droplet size={18} className="text-accent shrink-0" aria-hidden="true" />
              <N mono className="text-[1.25rem] font-semibold">{litres(data.waterMl)}</N>
              <span className="text-[0.8125rem] text-chalkdim">
                {data.goalMl ? <>{t('nutrition.of')} <N mono>{litres(data.goalMl)}</N> </> : null}
                {t('water.litres')}
              </span>
              <span className="sr-only">{t('water.title')}</span>
            </Link>
          )}
          {hasWeight && (
            <Link to="/weight" className={`press-row px-3 py-2 min-h-11 flex items-center justify-center gap-2 hover:bg-surface2 transition-colors ${hasWater ? 'border-s border-overlay/[0.07]' : ''}`}>
              <Scale size={18} className="text-chalkdim/70 shrink-0" aria-hidden="true" />
              <N mono className="text-[1.25rem] font-semibold">{weight.weight}</N>
              <span className="text-[0.8125rem] text-chalkdim">{weight.unit === 'kg' ? t('dashboard.unitKg') : weight.unit}</span>
            </Link>
          )}
        </div>
      )}
    </section>
  )
}
