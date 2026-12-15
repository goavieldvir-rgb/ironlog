import React from 'react'
import { Link } from 'react-router-dom'
import { BackChevron } from './DirectionalIcon.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'

// Coach settings keeps a way back to the trainee list. (The Today / Clients /
// Settings strip is gone: the list is one page, with Settings in its header.)
export default function CoachTabs() {
  const { t } = useLanguage()
  return (
    <Link to="/people" data-page-back className="press inline-flex items-center gap-1 min-h-11 -ms-1 pe-2 text-sm text-chalkdim hover:text-chalk w-fit">
      <BackChevron size={16} /> {t('roster.title')}
    </Link>
  )
}
