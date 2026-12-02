import React, { useMemo } from 'react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { dateLocale } from '../../lib/dates.js'
import SharePanel from '../SharePanel.jsx'
import { SheetHeader } from './parts.jsx'

// Share one meal as a picture: a small summary with the meal's name,
// calories, protein, carbs and fat, as a card, over your own photo, or as a
// see-through sticker.
// meal: { name, date (YYYY-MM-DD, or null for a planned meal), kcal, protein, carbs, fat }
// With `meal.day` set it is the whole day's total, drawn the same way.
export function ShareMealView({ meal, onBack, onClose }) {
  const { t, lang } = useLanguage()
  const summary = useMemo(
    () => ({
      routineName: meal.name,
      date: meal.date || null,
      meal: { kcal: meal.kcal, protein: meal.protein, carbs: meal.carbs, fat: meal.fat, ...(meal.day ? { fiber: meal.fiber || 0 } : {}) },
    }),
    [meal],
  )
  const labels = {
    kcal: t('nutrition.kcalUnit'),
    protein: t('nutrition.protein'),
    carbs: t('nutrition.carbs'),
    fat: t('nutrition.fat'),
    fiber: t('nutrition.fiber'),
    g: t('nutrition.g'),
    poweredBy: t('share.poweredBy'),
  }
  const dateText = meal.date
    ? new Date(`${meal.date}T00:00:00`).toLocaleDateString(dateLocale(lang), { day: 'numeric', month: 'long', year: 'numeric' })
    : ''
  // the photo version is a JPEG, the others PNG (the sticker needs see-through)
  const fileName = (v) => `omes-${meal.day ? 'day' : 'meal'}-${meal.date || 'plan'}${v === 'sticker' ? '-sticker' : ''}.${v === 'photo' ? 'jpg' : 'png'}`
  return (
    <>
      <SheetHeader title={t(meal.day ? 'nutrition.shareDay' : 'nutrition.shareMeal')} onBack={onBack} onClose={onClose} />
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] pt-3 flex flex-col gap-4" data-testid="share-meal">
        <SharePanel
          summary={summary}
          labels={labels}
          fileName={fileName}
          caption={dateText ? t('nutrition.shareCaption', { name: meal.name, date: dateText }) : t('nutrition.shareCaptionPlain', { name: meal.name })}
          title={t(meal.day ? 'nutrition.shareDayEyebrow' : 'nutrition.shareEyebrow')}
          failedText={t('nutrition.shareFailed')}
        />
      </div>
    </>
  )
}
