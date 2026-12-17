import React, { lazy, Suspense, useEffect, useState } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext.jsx'
import { useLanguage } from './context/LanguageContext.jsx'
import { useAdmin } from './context/AdminContext.jsx'
import { supabase, openedFromAuthLink, authLinkKind, authLinkExpired } from './supabase.js'
import Layout from './components/Layout.jsx'
import Dashboard from './components/Dashboard.jsx'
import RoutineView from './components/RoutineView.jsx'
import ConsentGate from './components/ConsentGate.jsx'
import Privacy from './components/Privacy.jsx'
import { ScreenLoader } from './components/Loading.jsx'
import { LoadError } from './components/ui.jsx'
import { skipSting } from './lib/splash.js'
import ConnectionWait from './components/ConnectionWait.jsx'
import { pageToResume, markResumed, rememberPage, forgetPage } from './lib/lastPage.js'
// Screens that aren't on the way to logging a workout load on demand, so
// launch only waits for what the first screen needs. Charts (recharts) are
// the bulk of what this keeps out.
// A dynamic import fails when the connection drops, or when a new deploy has
// replaced the old hashed file. Try once more before giving up; the error
// boundary then explains it instead of showing a generic crash.
const lazyRetry = (load) =>
  lazy(() => load().catch(() => new Promise((r) => setTimeout(r, 800)).then(load)))
// Home (Dashboard) and the app frame stay in the first download. The rest of
// the trainee screens, sign-in, two-step and the small public pages load when
// first opened (Landing and the coach screens below already did).
const Login = lazyRetry(() => import('./components/Login.jsx'))
const ResetPassword = lazyRetry(() => import('./components/ResetPassword.jsx'))
const DeleteAccountInfo = lazyRetry(() => import('./components/DeleteAccountInfo.jsx'))
const TwoStepChallenge = lazyRetry(() => import('./components/TwoStep.jsx').then((m) => ({ default: m.TwoStepChallenge })))
const TwoStepRequired = lazyRetry(() => import('./components/TwoStep.jsx').then((m) => ({ default: m.TwoStepRequired })))
const RoutineList = lazyRetry(() => import('./components/RoutineList.jsx'))
const RoutineBuilder = lazyRetry(() => import('./components/RoutineBuilder.jsx'))
const ExerciseLibrary = lazyRetry(() => import('./components/ExerciseLibrary.jsx'))
const WorkoutSession = lazyRetry(() => import('./components/WorkoutSession.jsx'))
const History = lazyRetry(() => import('./components/History.jsx'))
const SessionDetail = lazyRetry(() => import('./components/SessionDetail.jsx'))
const SessionShare = lazyRetry(() => import('./components/SessionShare.jsx'))
const EditSession = lazyRetry(() => import('./components/EditSession.jsx'))
const Reports = lazyRetry(() => import('./components/Reports.jsx'))
const Nutrition = lazyRetry(() => import('./components/Nutrition.jsx'))
const People = lazyRetry(() => import('./components/People.jsx'))
const PersonDetail = lazyRetry(() => import('./components/PersonDetail.jsx'))
const Programs = lazyRetry(() => import('./components/Programs.jsx'))
const CoachSettings = lazyRetry(() => import('./components/CoachSettings.jsx'))
const ErrorLogs = lazyRetry(() => import('./components/ErrorLogs.jsx'))
const Stats = lazyRetry(() => import('./components/Stats.jsx'))
const BodyWeight = lazyRetry(() => import('./components/BodyWeight.jsx'))
const WeeklySummary = lazyRetry(() => import('./components/WeeklySummary.jsx'))
const Help = lazyRetry(() => import('./components/Help.jsx'))
const Notifications = lazyRetry(() => import('./components/Notifications.jsx'))
const Account = lazyRetry(() => import('./components/Account.jsx'))
const Messages = lazyRetry(() => import('./components/Messages.jsx'))
const Landing = lazyRetry(() => import('./components/Landing.jsx'))

// The screens people need at the gym, where signal is weak: fetched quietly
// once the app is idle, so the service worker has them and "Start workout"
// works with no connection. A failure here is harmless (they load on tap).
if (typeof window !== 'undefined') {
  const warm = () => {
    // Not for visitors who are signed out, nor when the phone asks to save data.
    if (navigator.onLine === false || navigator.connection?.saveData) return
    try {
      if (!Object.keys(localStorage).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))) return
    } catch {
      return
    }
    ;[
      () => import('./components/WorkoutSession.jsx'),
      () => import('./components/RoutineList.jsx'),
      () => import('./components/History.jsx'),
      () => import('./components/SessionDetail.jsx'),
      () => import('./components/EditSession.jsx'),
    ].forEach((load) => load().catch(() => {}))
  }
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 3000))
  window.addEventListener('load', () => idle(warm, { timeout: 8000 }), { once: true })
  if (document.readyState === 'complete') idle(warm, { timeout: 8000 })
}

// Someone who has signed in on this browser before goes straight to the
// sign-in form; the page for coaches is for first-time visitors.
const RETURNING_KEY = 'ironlog:returning'
// Older builds didn't write that flag, so traces of an earlier sign-in count
// too: a saved session, accepted terms, workouts waiting to sync, a draft or
// rest timer settings.
const EARLIER_SIGN_IN = /^(sb-.*-auth-token$|ironlog:(consent|outbox|draft|rest|favorites|food-logs|saved-meals))/
const isReturning = () => {
  try {
    if (localStorage.getItem(RETURNING_KEY) === '1') return true
    for (let i = 0; i < localStorage.length; i++) if (EARLIER_SIGN_IN.test(localStorage.key(i) || '')) return true
    return false
  } catch {
    return false
  }
}
// Query parameters that mean "here to sign in" (invite and email links).
// Others, such as ?utm_source or ?fbclid on a shared link, still get the page.
const SIGN_IN_PARAMS = ['invite_email', 'invite_name', 'invite_lang', 'auth', 'code', 'error', 'error_code', 'error_description']
const installedApp = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)

// The landing page shows only at the bare address (or at #/welcome, always).
// Anything that means "this person is here to sign in" skips it: an invite
// or email link (they carry ?invite_email, ?auth or a code), a link problem
// to explain, an installed Home Screen app, or a returning visitor. Other
// signed-out paths keep going to the sign-in form as before.
function showLanding(pathname, linkProblem) {
  if (pathname === '/welcome') return true
  if (pathname !== '/') return false
  if (linkProblem || openedFromAuthLink || authLinkKind) return false
  const params = new URLSearchParams(window.location.search)
  if (SIGN_IN_PARAMS.some((k) => params.has(k))) return false
  return !installedApp() && !isReturning()
}

export default function App() {
  const { user, loading, unreachable, recovery, needsCode, hasTwoStep, logout } = useAuth()
  const { isAdmin, isOwner, profile, loadingProfile, profileFailed, retryProfile, removed, leftActing, clearLeftActing } = useAdmin()
  const { t } = useLanguage()
  const location = useLocation()
  const [linkProblem, setLinkProblem] = useState(null)

  // Supabase reads an email link's code (or its "expired" error) from the URL
  // by itself while it starts up. If that failed, say why on the login screen
  // instead of silently showing an empty form.
  useEffect(() => {
    if (!openedFromAuthLink && !authLinkKind) return
    supabase.auth.initialize().then(async ({ error }) => {
      // A link opened in a different browser than the one that asked for it
      // carries a code this browser can't use: Supabase ignores it quietly,
      // so no error, but no session either.
      const { data } = await supabase.auth.getSession()
      if (error || !data.session) setLinkProblem({ kind: authLinkKind || 'reset', expired: authLinkExpired })
      // The link has done its job; a reload shouldn't repeat the message.
      const url = new URL(window.location.href)
      for (const k of ['auth', 'code', 'error', 'error_code', 'error_description']) url.searchParams.delete(k)
      if (/error/.test(url.hash)) url.hash = ''
      window.history.replaceState(null, '', url)
    })
  }, [])

  useEffect(() => {
    if (!user) return
    try {
      localStorage.setItem(RETURNING_KEY, '1')
    } catch {
      // storage unavailable: they'd just see the landing page again next time
    }
  }, [user])

  // Signed-out screens (landing page, sign-in, public pages) show as soon as
  // they are ready; only the app itself waits for the opening animation.
  useEffect(() => {
    if (!loading && !user) skipSting()
  }, [loading, user])

  if (loading) return unreachable ? <ConnectionWait /> : <ScreenLoader />

  // The privacy notice has to be readable before anyone signs in.
  if (!user && location.pathname === '/privacy') return <Privacy standalone />
  // The "how to delete your account" page is public too: app stores link to it.
  if (location.pathname === '/delete-account') return <Suspense fallback={<ScreenLoader />}><DeleteAccountInfo /></Suspense>

  if (!user && showLanding(location.pathname, linkProblem))
    return (
      <Suspense fallback={<ScreenLoader />}>
        <Landing />
      </Suspense>
    )

  if (!user)
    return (
      <Suspense fallback={<ScreenLoader />}>
        <Login linkProblem={linkProblem} />
      </Suspense>
    )

  // A password alone (or a reset link) is not enough for an account with
  // two-step verification on. The database enforces this too.
  if (needsCode)
    return (
      <Suspense fallback={<ScreenLoader />}>
        <TwoStepChallenge />
      </Suspense>
    )

  if (loadingProfile && !profile) return <ScreenLoader />

  // The profile read failed: without it a coach, an owner or a removed
  // account would be shown the plain trainee app. Ask to try again.
  if (!profile && profileFailed)
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-3 p-4">
        <div className="w-full max-w-sm flex flex-col gap-3">
          <LoadError onRetry={retryProfile} />
          <button type="button" onClick={logout} className="min-h-[44px] text-[14px] text-chalkdim underline underline-offset-4">
            {t('nav.logout')}
          </button>
        </div>
      </div>
    )

  // A reload drops "acting as a trainee"; take the coach back to that
  // person's page rather than leave the trainee's page on their own data.
  if (leftActing) return <BackFromActing note={leftActing} coachUid={user.uid} isAdmin={isAdmin} done={clearLeftActing} />

  // Removed from the app: only downloading their data and deleting the
  // account are left. The database blocks everything else too.
  if (removed)
    return (
      <Suspense fallback={<ScreenLoader />}>
        <div className="min-h-screen p-4 sm:p-8 flex justify-center">
          <Account removed />
        </div>
      </Suspense>
    )

  // The coach account sees every trainee's data, so it can't be used
  // without two-step verification.
  if (isAdmin && !hasTwoStep)
    return (
      <Suspense fallback={<ScreenLoader />}>
        <TwoStepRequired />
      </Suspense>
    )

  // Setting a new password has to stay reachable — someone arriving from a
  // reset link shouldn't be asked to accept terms before they can even get
  // into their account.
  const content = (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/routines" element={<RoutineList />} />
        <Route path="/routines/new" element={<RoutineBuilder />} />
        <Route path="/routines/:id" element={<RoutineView />} />
        <Route path="/routines/:id/edit" element={<RoutineBuilder />} />
        <Route path="/exercises" element={<ExerciseLibrary />} />
        <Route path="/workout/:routineId" element={<WorkoutSession />} />
        <Route path="/history" element={<History />} />
        <Route path="/history/:id" element={<SessionDetail />} />
        <Route path="/history/:id/edit" element={<EditSession />} />
        <Route path="/history/:id/share" element={<SessionShare />} />
        {/* Coaches only: a trainee, or a coach the owner froze, goes Home. */}
        <Route path="/people" element={isAdmin ? <People /> : <Navigate to="/" replace />} />
        <Route path="/people/programs" element={isAdmin ? <Programs /> : <Navigate to="/" replace />} />
        <Route path="/people/:id" element={isAdmin ? <PersonDetail /> : <Navigate to="/" replace />} />
        <Route path="/coach-settings" element={isAdmin ? <CoachSettings /> : <Navigate to="/" replace />} />
        <Route path="/errors" element={isOwner ? <ErrorLogs /> : <Navigate to="/" replace />} />
        <Route path="/nutrition" element={<Nutrition />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/weight" element={<BodyWeight />} />
        <Route path="/summary" element={<WeeklySummary />} />
        <Route path="/help" element={<Help />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/account" element={<Account />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )

  // Signed in from a reset link: the only place to go is choosing a new
  // password. Anything else (the dashboard, a menu link) leads back here.
  if (recovery && location.pathname !== '/reset-password') return <Navigate to="/reset-password" replace />

  if (location.pathname === '/reset-password') return content

  return (
    <ConsentGate uid={user.uid}>
      <LastPage uid={user.uid}>{content}</LastPage>
    </ConsentGate>
  )
}

function BackFromActing({ note, coachUid, isAdmin, done }) {
  useEffect(() => {
    done()
  }, [])
  return <Navigate to={isAdmin && note.coach === coachUid && note.uid ? `/people/${note.uid}` : '/'} replace />
}

// Reopens the page the person was on when the phone closed the app behind
// their back (see lib/lastPage.js), and keeps note of the page on screen.
const COACH_PAGES = /^\/(people|coach-settings|errors|reports)(\/|$)/

function LastPage({ uid, children }) {
  const location = useLocation()
  const { isAdmin, actingAs } = useAdmin()
  // A coach's page is not reopened for someone who is no longer a coach.
  const [target] = useState(() => {
    const page = pageToResume(uid)
    return page && (isAdmin || !COACH_PAGES.test(page)) ? page : null
  })
  const [arrived, setArrived] = useState(!target)
  useEffect(() => {
    markResumed()
    setArrived(true)
  }, [])

  const path = location.pathname + location.search
  const actingAsUid = actingAs?.uid || null
  useEffect(() => {
    if (!arrived) return
    // While a coach looks at a trainee's data the pages show that trainee,
    // and a fresh start shows the coach's own: nothing to go back to.
    if (actingAsUid) return forgetPage()
    const note = () => rememberPage(uid, path)
    note()
    // The time that counts is when the app was last on screen.
    const onHide = () => document.visibilityState === 'hidden' && note()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', note)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', note)
    }
  }, [arrived, uid, path, actingAsUid])

  if (!arrived) return <Navigate to={target} replace />
  return children
}
