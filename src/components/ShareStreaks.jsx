import React, { useMemo } from 'react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { dateLocale } from '../lib/dates.js'
import SharePanel from './SharePanel.jsx'
import { Sheet, SheetHeader } from './nutrition/parts.jsx'

// Share the Home streaks as a picture (card, over your own photo, or a
// see-through sticker), in the same small shape as a shared meal.
// streaks: one or two of { label, value, unit }; date: today, YYYY-MM-DD.
export default function ShareStreaks({ streaks, date, onClose }) {
  const { t, lang } = useLanguage()
  const title = t('dashboard.shareStreaksCard')
  const summary = useMemo(() => ({ routineName: title, date, streaks }), [title, date, streaks])
  const labels = { poweredBy: t('share.poweredBy') }
  const dateText = new Date(`${date}T00:00:00`).toLocaleDateString(dateLocale(lang), { day: 'numeric', month: 'long', year: 'numeric' })
  const fileName = (v) => `omes-streak-${date}${v === 'sticker' ? '-sticker' : ''}.${v === 'photo' ? 'jpg' : 'png'}`
  return (
    <Sheet onClose={onClose} label={t('dashboard.shareStreaks')}>
      <SheetHeader title={t('dashboard.shareStreaks')} onClose={onClose} />
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] pt-3 flex flex-col gap-4" data-testid="share-streaks">
        <SharePanel
          summary={summary}
          labels={labels}
          fileName={fileName}
          caption={t('nutrition.shareCaption', { name: streaks.map((s) => `${s.label}: ${s.value} ${s.unit}`).join(' · '), date: dateText })}
          title={title}
          failedText={t('nutrition.shareFailed')}
        />
      </div>
    </Sheet>
  )
}
