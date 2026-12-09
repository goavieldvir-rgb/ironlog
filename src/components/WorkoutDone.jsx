import React, { useMemo } from 'react'
import { Trophy, Check, CloudOff } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { Button, Card } from './ui.jsx'
import { dateLocale } from '../lib/dates.js'
import SharePanel from './SharePanel.jsx'

// Left-to-right mark after a Hebrew unit, so what follows (" × 8") keeps its order.
const LRM = '\u200E'
const iso = (s) => `⁦${s}⁩`

// The summary is built with Latin units (kg, km, 45s). In Hebrew show them the
// way History and the routine list do, on the screen and on the share picture.
function localizeUnits(summary, lang, t) {
  if (lang !== 'he') return summary
  const kg = t('dashboard.unitKg')
  const km = t('sessionCard.kmUnit')
  const mi = t('sessionCard.miUnit')
  const unit = (u) => (u === 'kg' ? kg : u === 'km' ? km : u === 'mi' ? mi : u)
  const text = (s) =>
    s
      .replace(/ ?\/(km|mi)\b/g, (_, u) => ` ${u === 'mi' ? t('sessionCard.paceMi') : t('sessionCard.paceKm')}${LRM}`)
      .replace(/(\d) ?(km|mi)\b/g, (_, n, u) => `${n} ${unit(u)}${LRM}`)
      .replace(/(\d) ?kg\b/g, (_, n) => `${n} ${kg}${LRM}`)
      .replace(/(\d)s\b/g, (_, n) => `${n}${t('dashboard.secShort')}${LRM}`)
  return {
    ...summary,
    volumeUnit: unit(summary.volumeUnit),
    cardioUnit: unit(summary.cardioUnit),
    rows: summary.rows.map((r) => ({ ...r, text: text(r.text) })),
  }
}

function formatDate(date, lang) {
  if (!date) return ''
  const d = new Date(date + 'T00:00:00')
  return d.toLocaleDateString(dateLocale(lang), { day: 'numeric', month: 'long', year: 'numeric' })
}

// Shown right after a workout is saved: a recap only the trainee sees, and
// a way to share a trimmed-down picture (name, big total, time, streak) as
// a plain card, over their own photo, or as a see-through sticker.
// fromHistory: opened later from a saved workout, not right after Finish.
// `pending`: saved on this phone only, waiting for a connection to sync.
export default function WorkoutDone({ summary: rawSummary, onDone, fromHistory = false, pending = false }) {
  const { t, lang } = useLanguage()
  const summary = useMemo(() => localizeUnits(rawSummary, lang, t), [rawSummary, lang]) // eslint-disable-line react-hooks/exhaustive-deps
  const dateText = formatDate(summary.date, lang)

  const labels = {
    eyebrow: t('share.cardEyebrow'),
    totalVolume: t('share.totalVolume'),
    duration: t('share.duration'),
    volume: t('share.volume'),
    distance: t('share.distance'),
    sets: t('share.sets'),
    streak: t('share.streak'),
    weekUnit: t('share.weekUnit'),
    min: t('share.min'),
    records: t('share.records'),
    poweredBy: t('share.poweredBy'),
  }
  // the photo version is a JPEG, the others PNG (the sticker needs see-through)
  const fileName = (v) => `omes-${summary.date || 'workout'}${v === 'sticker' ? '-sticker' : ''}.${v === 'photo' ? 'jpg' : 'png'}`

  const stats = [
    summary.durationMinutes && [t('share.duration'), `${summary.durationMinutes} ${t('share.min')}`],
    summary.volume > 0 && [t('share.volume'), `${summary.volume.toLocaleString('en-US')} ${summary.volumeUnit}`],
    summary.cardioMinutes > 0 && [t('share.cardio'), `${summary.cardioMinutes} ${t('share.min')}`],
    summary.cardioDistance != null && [t('share.distance'), `${Math.round(summary.cardioDistance * 100) / 100} ${summary.cardioUnit}`],
    [t('share.sets'), String(summary.setCount)],
  ].filter(Boolean)

  return (
    <div className="flex flex-col gap-5 max-w-2xl" data-testid="workout-done">
      <div>
        {!fromHistory && !pending && (
          <div className="inline-flex items-center gap-2 text-good">
            <Check size={18} /> <span className="eyebrow">{t('share.subtitle')}</span>
          </div>
        )}
        {!fromHistory && pending && (
          <div className="inline-flex items-center gap-2 text-chalkdim">
            <CloudOff size={18} /> <span className="eyebrow">{t('share.subtitlePending')}</span>
          </div>
        )}
        <h1 className="text-3xl mt-1">{fromHistory ? t('share.historyTitle') : t('share.title')}</h1>
        <p className="text-chalkdim text-sm mt-1">
          <bdi>{summary.routineName}</bdi> · <bdi>{dateText}</bdi>
        </p>
      </div>

      <div className="flex gap-3">
        {stats.slice(0, 3).map(([label, value]) => (
          <Card key={label} className="text-center !p-3 flex-1 min-w-0">
            <div className="num text-base font-semibold whitespace-nowrap">{iso(value)}</div>
            <div className="text-chalkdim text-xs mt-0.5">{label}</div>
          </Card>
        ))}
      </div>

      {summary.prCount > 0 && (
        <p className="inline-flex items-center gap-2 text-brass text-sm">
          <Trophy size={16} /> {t('share.records')}: <span className="num">{iso(String(summary.prCount))}</span>
        </p>
      )}

      <SharePanel
        summary={summary}
        labels={labels}
        fileName={fileName}
        caption={t('share.cardCaption', { name: summary.routineName, date: dateText })}
        title={t('share.cardTitle')}
        failedText={t('share.cardFailed')}
        trailing={
          <Button variant="ghost" className="flex-1" onClick={onDone}>
            {fromHistory ? t('share.back') : t('share.done')}
          </Button>
        }
      />

      <Card className="flex flex-col gap-2">
        {summary.rows.map((r, i) => (
          <div key={i} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 flex items-center gap-2">
              <span className="truncate">{r.name}</span>
              {r.prKind && (
                <span className="shrink-0 text-xs bg-brass text-onaccent rounded-full px-2 py-0.5 font-semibold">
                  {r.prKind === 'reps' ? t('sessionCard.repsPrBadge') : r.single ? t('sessionCard.prBadge') : t('sessionCard.weightPrBadge')}
                </span>
              )}
            </span>
            <span className="num text-chalkdim shrink-0">{iso(r.text)}</span>
          </div>
        ))}
      </Card>
    </div>
  )
}
