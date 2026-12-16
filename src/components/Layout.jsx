import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { PageLoader } from './Loading.jsx'
import PendingSync from './PendingSync.jsx'
import { UserCheck, HelpCircle, CircleUser, Bell, LogOut, MessageSquare } from 'lucide-react'
import Wordmark from './Wordmark.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { resetLockedScroll } from '../lib/scrollLock.js'
import { buildNavLinks, buildTabs, isYouPath } from '../lib/nav.js'
import { useMessagesState } from '../lib/messages.js'
import BrandLogo from './BrandLogo.jsx'
import CompactTitle from './CompactTitle.jsx'

// data-tour keys the first-run walkthrough points at (phone tabs and desktop links).
const TOUR_KEYS = { '/': 'tab-today', '/routines': 'tab-routines', '/nutrition': 'tab-nutrition', '/history': 'tab-history', '/stats': 'tab-progress', '/people': 'tab-people', '/you': 'tab-you' }

export default function Layout() {
  const { user, logout } = useAuth()
  const { isAdmin, nutritionAllowed, actingAs, setActingAs, brand } = useAdmin()
  const logoMark = brand?.logo || brand?.logo_light ? <BrandLogo brand={brand} className="w-7 h-7 rounded-md object-cover" /> : null
  const { t, lang, setLang } = useLanguage()
  const { enabled: messagesOn, unread: unreadMessages } = useMessagesState()
  // Where the unread count shows. Computer header: People for the coach,
  // Messages for a trainee. Phone tab bar: People for the coach, You (which
  // holds Messages) for a trainee.
  const unreadTo = isAdmin ? '/people' : '/messages'
  const unreadTab = isAdmin ? '/people' : '/you'
  const location = useLocation()
  const navType = useNavigationType()
  const inWorkout = location.pathname.startsWith('/workout/')
  // The coach dashboard uses the full width of a desktop screen.
  const wide = location.pathname.startsWith('/people')

  // A newly opened page starts at its top. Nothing did this before, so
  // a page opened from halfway down another one showed up halfway down
  // too. Going back (POP) is left to the browser, which returns you to
  // where you were.
  useEffect(() => {
    if (navType !== 'POP') {
      resetLockedScroll()
      window.scrollTo(0, 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])
  const mainRef = useRef(null)
  const statusRef = useRef(null)
  // A quiet fade when the page itself changes (the path), not when a sheet
  // opens (the path is untouched), a tab inside a page changes (query/state)
  // or the app first opens (it has its own opening animation). The wrapper
  // is keyed by the path, so each page starts fresh. Opacity only: a
  // transform would make the page's fixed children (rest timer, floating
  // buttons, sheets) position against the wrapper while it plays.
  const firstPath = useRef(location.pathname)
  const pageChanged = useRef(false)
  if (firstPath.current !== location.pathname) pageChanged.current = true

  // Offline notice. The app needs the network for its data, so say why
  // things fail to load instead of leaving people guessing.
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])

  const auth = { isAdmin, nutritionAllowed }
  const navLinks = buildNavLinks(auth)
  // Desktop only: phones reach Messages from You.
  const desktopLinks = messagesOn ? [...navLinks, { to: '/messages', labelKey: 'messages.nav', icon: MessageSquare }] : navLinks

  // Computer header: when the links don't fit with their words (a coach has
  // ten or more, and Hebrew words are longer), they drop to icons with the
  // word as a tooltip, instead of running under the logo.
  const navRef = useRef(null)
  const navRowRef = useRef(null)
  const fullNavWidth = useRef(0)
  const [compactNav, setCompactNav] = useState(false)
  const navKey = `${lang}:${unreadMessages > 0}:${desktopLinks.map((l) => l.to).join(',')}`
  useLayoutEffect(() => setCompactNav(false), [navKey])
  useLayoutEffect(() => {
    const el = navRef.current
    const row = navRowRef.current
    if (!el || !row) return
    const check = () => {
      if (!el.clientWidth) return // hidden (phone width)
      // The row is as wide as its links (w-max), so this is what they need.
      const need = Math.ceil(row.getBoundingClientRect().width)
      if (!compactNav) {
        fullNavWidth.current = need
        if (need > el.clientWidth) setCompactNav(true)
      } else if (el.clientWidth >= fullNavWidth.current) {
        setCompactNav(false)
      }
    }
    check()
    document.fonts?.ready.then(check).catch(() => {})
    if (!('ResizeObserver' in window)) return
    const ro = new ResizeObserver(check)
    ro.observe(el)
    ro.observe(row)
    return () => ro.disconnect()
  }, [compactNav, navKey])

  // The four destinations used every day; the fifth tab, You, holds the rest.
  const tabs = buildTabs(auth)
  const youActive = isYouPath(location.pathname, tabs)
  const showTabs = !inWorkout

  function toggleLang() {
    setLang(lang === 'en' ? 'he' : 'en')
  }

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Always mounted so screen readers announce it when it fills in. */}
      <div ref={statusRef} role="status" aria-live="polite">
        {/* Offline notice, and finished workouts still waiting to sync. */}
        <PendingSync online={online} />
      </div>
      {/* On phones the brand bar is gone: navigation lives in the floating
          tab bar at the bottom, and each screen carries its own title. */}
      {actingAs && (
        <div data-sticky-top className="md:hidden sticky top-0 z-20 bg-surface text-chalk text-sm" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
          <div className="px-4 py-1.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <UserCheck size={15} className="shrink-0 text-chalkdim" />
              <span className="truncate">
                {t('layout.managingAccount')} <strong>{actingAs.name}</strong>
                {t('layout.accountSuffix')}
              </span>
            </span>
            <button onClick={() => setActingAs(null)} className="press shrink-0 rounded-full bg-accent text-onaccent font-semibold px-3 min-h-11 text-xs">
              {t('layout.backToMyAccount')}
            </button>
          </div>
        </div>
      )}
      <header
        className="hidden md:block border-b border-line sticky top-0 z-20 bg-ink/95 backdrop-blur"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        {/* Wider than the page itself, so the links keep their words on a
            normal computer screen. */}
        <div className="max-w-[1600px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between">
          {/* The logo goes home, except mid-workout, where a stray tap
              shouldn't pull you out of the session. */}
          {inWorkout ? (
            <div className="flex items-center gap-2 shrink-0">
              {logoMark}
              <Wordmark height={15} className="text-chalk" />
            </div>
          ) : (
            <NavLink to="/" className="flex items-center gap-2 shrink-0" aria-label={t('nav.dashboard')}>
              {logoMark}
              <Wordmark height={15} className="text-chalk" />
            </NavLink>
          )}

          {/* If even the icons don't fit, the row scrolls sideways rather
              than cutting links off. mx-auto centres it only while it fits. */}
          <nav ref={navRef} data-tour="tabs" className="hidden md:flex flex-1 min-w-0 items-center mx-3 py-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div ref={navRowRef} className="flex items-center gap-1 w-max mx-auto">
            {desktopLinks.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                data-tour={TOUR_KEYS[l.to]}
                title={compactNav ? t(l.labelKey) : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 ${compactNav ? 'px-2' : 'px-2.5'} py-2 rounded-md text-sm transition-colors whitespace-nowrap ${
                    isActive ? 'bg-surface2 text-chalk' : 'text-chalkdim hover:text-chalk'
                  }`
                }
              >
                <l.icon size={16} className="shrink-0" />
                <span className={compactNav ? 'sr-only' : undefined}>{t(l.labelKey)}</span>
                {l.to === unreadTo && <CountBadge n={unreadMessages} label={t('messages.unreadLabel')} />}
              </NavLink>
            ))}
            </div>
          </nav>

          <div className="hidden md:flex items-center gap-3 shrink-0">
            <button
              onClick={toggleLang}
              aria-pressed={lang === 'he'}
              className="hit flex rounded-md bg-surface2 p-0.5 text-xs num"
              title={t('layout.language')} aria-label={t('layout.language')}
            >
              <span className={`px-2 py-1 rounded ${lang === 'en' ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>EN</span>
              <span lang="he" className={`px-2 py-1 rounded ${lang === 'he' ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>עב</span>
            </button>
            <NavLink
              to="/notifications"
              className="text-chalkdim hover:text-brass transition-colors p-2 rounded-md hover:bg-surface2"
              title={t('nav.notifications')} aria-label={t('nav.notifications')}
            >
              <Bell size={18} />
            </NavLink>
            <NavLink
              to="/help"
              className="text-chalkdim hover:text-brass transition-colors p-2 rounded-md hover:bg-surface2"
              title={t('layout.howItWorks')} aria-label={t('layout.howItWorks')}
            >
              <HelpCircle size={18} />
            </NavLink>
            <NavLink
              to="/account"
              className="flex items-center text-chalkdim text-sm hover:text-brass transition-colors p-2 2xl:p-0 rounded-md hover:bg-surface2 2xl:hover:bg-transparent"
              title={t('nav.account')}
            >
              <CircleUser size={18} className="2xl:hidden" aria-hidden="true" />
              <span className="sr-only 2xl:hidden">{t('nav.account')}</span>
              <span className="hidden 2xl:block max-w-[10rem] truncate">{user?.displayName || user?.email}</span>
            </NavLink>
            <button
              onClick={logout}
              className="text-chalkdim hover:text-irontext transition-colors p-2 rounded-md hover:bg-surface2"
              title={t('nav.logout')} aria-label={t('nav.logout')}
            >
              <LogOut size={18} />
            </button>
          </div>

        </div>

        {/* Lives inside the sticky header (not above it) so it sits below
            the phone's status bar and stays on screen while scrolling —
            "back to my account" must always be one tap away. */}
        {actingAs && (
          <div className="bg-surface text-chalk text-sm border-t border-line">
            <div className="max-w-5xl mx-auto px-4 py-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <UserCheck size={15} className="shrink-0" />
                <span className="truncate">
                  {t('layout.managingAccount')} <strong>{actingAs.name}</strong>
                  {t('layout.accountSuffix')}
                </span>
              </span>
              <button
                onClick={() => setActingAs(null)}
                className="shrink-0 rounded-md bg-brass text-onaccent font-medium px-3 min-h-11 text-xs hover:bg-brass/90"
              >
                {t('layout.backToMyAccount')}
              </button>
            </div>
          </div>
        )}

      </header>


      <CompactTitle mainRef={mainRef} statusRef={statusRef} disabled={inWorkout} stickKey={actingAs ? 1 : 0} />

      <main
        ref={mainRef}
        className={`flex-1 ${wide ? 'max-w-7xl' : 'max-w-5xl'} mx-auto w-full px-5 md:px-4 pt-6 ${showTabs ? 'pb-[calc(env(safe-area-inset-bottom,0px)+7.5rem)]' : 'pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]'} md:pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]`}
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 1.5rem)' }}
      >
        <div key={location.pathname} className={pageChanged.current ? 'page-in' : undefined}>
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      {showTabs && (
        <>
          {/* Fades the content out under the bar so text never sits
              half-legible behind the blur. The bar (z-25) and this fade
              (z-20) sit below every dialog backdrop (z-30 and up), so an
              open dialog covers them. Toasts (z-50) stay above. */}
          <div aria-hidden="true" className="tabbar-fade md:hidden fixed inset-x-0 bottom-0 z-20 h-32 pointer-events-none bg-gradient-to-b from-ink/0 to-ink/90" />
          <nav
            data-tour="tabs"
            aria-label={t('nav.tabs')}
            className="tabbar md:hidden fixed inset-x-4 z-[25] h-16 p-1.5 rounded-[24px] grid grid-cols-5 gap-1 bg-bar/75 backdrop-blur-xl backdrop-saturate-150 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.14),0_12px_32px_rgb(0_0_0/calc(0.5*var(--shadow-k)))]"
            style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)' }}
          >
            {[...tabs, { to: '/you', labelKey: 'nav.you', icon: CircleUser }].map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                data-tour={TOUR_KEYS[tab.to]}
                className={({ isActive }) =>
                  `press flex flex-col items-center justify-center gap-0.5 tabbar-item rounded-[18px] text-xs font-medium transition-colors duration-fast ${
                    isActive || (tab.to === '/you' && youActive) ? 'bg-overlay/[0.08] text-chalk' : 'text-muted'
                  }`
                }
              >
                <span className="relative">
                  <tab.icon size={22} strokeWidth={1.75} aria-hidden="true" />
                  {tab.to === unreadTab && <CountBadge n={unreadMessages} label={t('messages.unreadLabel')} corner />}
                </span>
                <span className="truncate max-w-full px-0.5">{t(tab.labelKey)}</span>
              </NavLink>
            ))}
          </nav>
        </>
      )}
    </div>
  )
}

// The unread message count: a small accent pill, pinned to an icon's corner
// in the tab bar, inline elsewhere. Nothing at zero.
function CountBadge({ n, label, corner = false }) {
  if (!n) return null
  return (
    <span
      role="img"
      aria-label={label(n)}
      className={`num inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-onaccent text-[0.6875rem] font-bold leading-none ${
        corner ? 'absolute -top-1.5 -end-2.5 ring-2 ring-bar' : ''
      }`}
    >
      {n > 99 ? '99+' : n}
    </span>
  )
}
