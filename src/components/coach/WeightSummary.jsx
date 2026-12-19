import React from 'react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { formatParams, shortDate, signed } from './insightText.js'

// Four numbers above the weight chart, each labelled in words: where weight
// is now, how fast it is moving, the change over the charted period, and the
// distance to the target. With fewer than two weigh-ins it says what is
// missing instead.
export default function WeightSummary({ trend }) {
  const { t, lang } = useLanguage()
  const w = (k) => t(`coachUi.weight.${k}`)
  const unit = t('insight.units')?.[trend.unit] ?? trend.unit
  // Numbers keep their own direction inside Hebrew text.
  const num = (v) => <bdi dir="ltr">{v}</bdi>

  if (trend.count === 0) {
    return (
      <p className="text-sm text-chalkdim" data-shot="weight-summary">
        {w('empty0')}
      </p>
    )
  }
  if (trend.count === 1) {
    return (
      <p className="text-sm text-chalkdim" data-shot="weight-summary">
        {w('empty1')(`\u2066${trend.now} ${unit}\u2069`, shortDate(lang, trend.lastDate))}
      </p>
    )
  }

  const cells = [
    { k: 'now', label: w('now'), value: num(`${trend.now} ${unit}`), note: trend.nowIsAverage ? w('nowAvg') : w('nowLatest') },
    trend.rate == null
      ? { k: 'rate', label: w('perWeek'), value: '\u2014', note: w('perWeekNone') }
      : trend.trend === 'flat'
        ? { k: 'rate', label: w('perWeek'), value: w('steady'), note: w('perWeekNote')(formatParams(t, lang, { weeks: trend.weeks }).weeks) }
        : { k: 'rate', label: w('perWeek'), value: num(`${signed(trend.rate)} ${unit}`), note: w('perWeekNote')(formatParams(t, lang, { weeks: trend.weeks }).weeks) },
    trend.changeTotal == null
      ? { k: 'since', label: w('change'), value: '\u2014', note: w('changeNone') }
      : { k: 'since', label: w('since')(shortDate(lang, trend.sinceDate)), value: num(`${signed(trend.changeTotal)} ${unit}`) },
    trend.target == null
      ? { k: 'goal', label: w('targetNone'), value: '\u2014', note: w('targetNoneNote') }
      : trend.reached
        ? { k: 'goal', label: w('toGo'), value: w('reached'), note: num(`${trend.target} ${unit}`) }
        : { k: 'goal', label: w('toGo'), value: num(`${trend.toGo} ${unit}`), note: w('toGoNote')(`\u2066${trend.target} ${unit}\u2069`) },
  ]

  return (
    <dl className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-2" data-shot="weight-summary">
      {cells.map((c) => (
        <div key={c.k} data-cell={c.k} className="rounded-[14px] bg-surface2 px-3 py-2.5 min-w-0">
          <dt className="text-[11px] leading-4 text-chalkdim">{c.label}</dt>
          <dd className="num text-lg leading-tight text-chalk font-semibold mt-0.5 break-words">{c.value}</dd>
          {c.note && <dd className="text-[11px] leading-4 text-chalkdim mt-0.5">{c.note}</dd>}
        </div>
      ))}
    </dl>
  )
}
