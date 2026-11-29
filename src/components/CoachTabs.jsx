import React from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../context/LanguageContext.jsx'

// The three places a coach works in: Today (who needs you), Clients (everyone)
// and Settings. Shown at the top of each of them so Settings is always one
// visible tap away.
export default function CoachTabs({ active }) {
  const { t } = useLanguage()
  const tabs = [
    ['today', '/people'],
    ['clients', '/people?tab=clients'],
    ['settings', '/coach-settings'],
  ]
  return (
    <nav aria-label={t('coachTabs.aria')} className="flex gap-1 p-1 rounded-[14px] bg-surface">
      {tabs.map(([key, to]) => (
        <Link
          key={key}
          to={to}
          data-tour={key === 'settings' ? 'coach-settings' : undefined}
          aria-current={active === key ? 'page' : undefined}
          className={`press flex-1 min-h-10 flex items-center justify-center rounded-[10px] text-sm font-medium ${
            active === key ? 'bg-chalk text-ink' : 'text-chalkdim'
          }`}
        >
          {t(`coachTabs.${key}`)}
        </Link>
      ))}
    </nav>
  )
}
