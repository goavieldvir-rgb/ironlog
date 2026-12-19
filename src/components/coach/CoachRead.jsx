import React from 'react'
import { AlertCircle, CheckCircle2, Minus } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { Card } from '../ui.jsx'
import { insightText } from './insightText.js'

const ICON = {
  attention: <AlertCircle size={18} className="text-accent" aria-hidden="true" />,
  good: <CheckCircle2 size={18} className="text-good" aria-hidden="true" />,
  info: <Minus size={18} className="text-chalkdim" aria-hidden="true" />,
}

// The card at the top of every tab: a few plain sentences about what changed,
// what is going well and what needs a look, each with the next step when
// there is one. Icon shape (not just colour) says which kind of line it is.
export default function CoachRead({ title, insights, loading = false, canMessage = true, types, onAction, empty }) {
  const { t, lang } = useLanguage()
  const lines = (insights || []).slice(0, 5)
  return (
    <Card className="flex flex-col gap-1" data-shot="coach-read">
      <h2 className="text-base text-chalk">{title}</h2>
      {lines.length === 0 ? (
        <p data-insight="empty" data-tone="info" className="text-sm text-chalkdim pt-1">{empty || t('coachUi.empty')}</p>
      ) : (
        <ul className="flex flex-col">
          {lines.map((ins) => {
            // A message needs the chat to be available for this trainee.
            const action = ins.action && !(ins.action.kind === 'message' && !canMessage) ? ins.action : null
            const label = action ? t(`coachUi.act.${action.label || (action.kind === 'message' ? 'message' : action.kind === 'review' ? 'review' : 'open')}`) : null
            const text = insightText(t, lang, ins, { types })
            return (
              <li key={ins.id} data-insight={ins.id} data-tone={ins.tone} className="flex items-start gap-3 py-2.5 border-t border-line first:border-t-0">
                <span className="shrink-0 mt-[3px]">{ICON[ins.tone] || ICON.info}</span>
                <p className="flex-1 min-w-0 text-[15px] leading-snug break-words self-center">
                  <span className="sr-only">{t(`coachUi.tone.${ins.tone}`)}: </span>
                  {text}
                </p>
                {action && (
                  <button
                    type="button"
                    onClick={() => onAction(action, ins)}
                    aria-label={`${label}: ${text}`}
                    className="press shrink-0 self-center rounded-full bg-surface2 text-chalk text-sm font-semibold min-h-[44px] px-4"
                  >
                    {label}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {loading && <p className="text-xs text-chalkdim pt-1">{t('coachUi.loadingTraining')}</p>}
    </Card>
  )
}
