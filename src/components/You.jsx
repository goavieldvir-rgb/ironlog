import React from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { ChevronRight, Bell, CircleUser, HelpCircle, MessageSquare, Languages, LogOut } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useMessagesState } from '../lib/messages.js'
import { youTrainingLinks } from '../lib/nav.js'

// The phone's fifth tab: who you are, then everything that is not one of the
// four daily tabs. A normal page (it replaced the full-screen More menu).

function initialsOf(name) {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase()
}

const ROW = 'press-row flex items-center gap-3 px-4 min-h-[52px] w-full text-[0.9375rem]'

function RowBody({ icon: Icon, label, badge, danger, chevron, children }) {
  const { t } = useLanguage()
  return (
    <>
      <Icon size={20} strokeWidth={1.75} className={`shrink-0 ${danger ? '' : 'text-chalkdim'}`} aria-hidden="true" />
      <span className="flex-1 min-w-0 truncate text-start">{label}</span>
      {badge > 0 && (
        <span role="img" aria-label={t('messages.unreadLabel')(badge)} className="num inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-accent text-onaccent text-[0.6875rem] font-bold leading-none">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
      {children}
      {chevron && <ChevronRight size={18} strokeWidth={1.75} className="shrink-0 text-muted rtl:rotate-180" aria-hidden="true" />}
    </>
  )
}

function LinkRow({ to, ...rest }) {
  return (
    <NavLink to={to} className={`${ROW} text-chalk`}>
      <RowBody {...rest} chevron />
    </NavLink>
  )
}

function ActionRow({ onClick, danger, pressed, ...rest }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed} className={`${ROW} ${danger ? 'text-irontext' : 'text-chalk'}`}>
      <RowBody danger={danger} {...rest} />
    </button>
  )
}

// A card of rows with hairline dividers. Nothing is drawn for an empty group.
function Group({ title, rows }) {
  if (!rows.length) return null
  return (
    <section className="flex flex-col gap-2">
      <h2 className="eyebrow px-4">{title}</h2>
      <div className="card overflow-hidden divide-y divide-line">{rows}</div>
    </section>
  )
}

export default function You() {
  const { t, lang, setLang } = useLanguage()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  // Signing in again should open Home, not this page.
  const leave = () => {
    navigate('/', { replace: true })
    logout()
  }
  const { isAdmin, nutritionAllowed, brand } = useAdmin()
  const { enabled: messagesOn, unread } = useMessagesState()
  const name = user?.displayName || user?.email || ''

  const coachRows = messagesOn
    ? [<LinkRow key="messages" to="/messages" icon={MessageSquare} label={t('messages.nav')} badge={isAdmin ? 0 : unread} />]
    : []
  const trainingRows = youTrainingLinks({ isAdmin, nutritionAllowed }).map((l) => (
    <LinkRow key={l.to} to={l.to} icon={l.icon} label={t(l.labelKey)} />
  ))
  const appRows = [
    <LinkRow key="notifications" to="/notifications" icon={Bell} label={t('nav.notifications')} />,
    <LinkRow key="account" to="/account" icon={CircleUser} label={t('nav.account')} />,
    <LinkRow key="help" to="/help" icon={HelpCircle} label={t('nav.help')} />,
    <ActionRow key="language" icon={Languages} label={t('layout.language')} pressed={lang === 'he'} onClick={() => setLang(lang === 'en' ? 'he' : 'en')}>
      <span className="flex rounded-md bg-surface2 p-0.5 text-xs num">
        <span className={`px-2 py-1 rounded ${lang === 'en' ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>EN</span>
        <span lang="he" className={`px-2 py-1 rounded ${lang === 'he' ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>עב</span>
      </span>
    </ActionRow>,
    <ActionRow key="logout" icon={LogOut} label={t('nav.logout')} onClick={leave} danger />,
  ]

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-[1.875rem] leading-9">{t('nav.you')}</h1>
      <div className="card flex items-center gap-3.5 p-4">
        <span aria-hidden="true" className="w-14 h-14 rounded-full bg-surface2 text-chalk text-lg font-semibold flex items-center justify-center shrink-0">{initialsOf(name)}</span>
        <div className="min-w-0">
          <p className="text-lg font-semibold leading-tight truncate">{name}</p>
          {/* Both roles: the email, then (for a trainee) whose app this is. Skipped when the name is the email already. */}
          {user?.email && user.email !== name && <p dir="ltr" className="text-sm text-chalkdim truncate text-start rtl:text-right">{user.email}</p>}
          {!isAdmin && brand?.name && (
            <p className="text-sm text-chalkdim truncate">{t('brand.coachedByLabel')} <bdi>{brand.name}</bdi></p>
          )}
        </div>
      </div>
      <Group title={isAdmin ? t('you.coaching') : t('you.coach')} rows={coachRows} />
      <Group title={isAdmin ? t('you.myTraining') : t('you.training')} rows={trainingRows} />
      <Group title={t('you.app')} rows={appRows} />
    </div>
  )
}
