import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Play, Plus, Check, Circle, MessageSquareText, Flame, ChevronDown, Dumbbell, Apple } from 'lucide-react'
import { InfoTip } from './InfoTip.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { fmtDate, toLocalISODate, weekStartOf } from '../lib/dates.js'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { useCollection, hasUnreadFeedback, addBodyWeightEntry } from '../lib/db.js'
import { isFreestyleSession, entryName, exerciseMap } from '../lib/names.js'
import { listDrafts, clearDraft } from '../lib/draft.js'
import { clearSavedRest, savedEnd } from './RestTimer.jsx'
import { setRestPush } from '../lib/push.js'
import { Button, Card, LoadError } from './ui.jsx'
import { ForwardChevron } from './DirectionalIcon.jsx'
import WeeklySchedule from './WeeklySchedule.jsx'
import CheckinCard from './CheckinCard.jsx'
import HomeToday from './HomeToday.jsx'
import ShareStreaks from './ShareStreaks.jsx'
import Tour, { useFirstTour, tourSeen, markTourSeen, COACH_NEW_TOUR } from './Tour.jsx'
import { useOwnerName } from '../lib/coach.js'
import { itemTarget } from './RoutineView.jsx'
import { useMessagesState } from '../lib/messages.js'
import { currentStreak, trainedThisWeek } from '../lib/streak.js'
import { getFoodStreak } from '../lib/nutritionStats.js'
import { useStreakCelebration } from '../lib/streakCelebrate.js'
import { StreakIcon, StreakNum } from './StreakFx.jsx'
import { HomeStreaksSkeleton, HomeWorkoutSkeleton } from './Skeletons.jsx'
import BrandLogo from './BrandLogo.jsx'

// Was hard-coded English ("5m ago") even with the app in Hebrew.
function timeAgo(ts, t) {
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000))
  if (mins < 60) return t('dashboard.minutesAgo', { n: mins })
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return t('dashboard.hoursAgo', { n: hrs })
  return t('dashboard.daysAgo')(Math.round(hrs / 24))
}

function greetingKey(hour) {
  // Not "Good night": that's a farewell, and this is someone opening the app.
  if (hour < 5) return 'dashboard.greetingNight'
  if (hour < 12) return 'dashboard.greetingMorning'
  if (hour < 17) return 'dashboard.greetingAfternoon'
  if (hour < 22) return 'dashboard.greetingEvening'
  return 'dashboard.greetingNight'
}

// "Not today" on the weight card hides it for the rest of the day only.
const weightHiddenKey = (uid) => `ironlog:weightCardHidden:${uid}`
function readWeightHidden(uid, todayIso) {
  try {
    return localStorage.getItem(weightHiddenKey(uid)) === todayIso
  } catch {
    return false
  }
}

// The last food streak read per account, so Home shows it at once when
// opened again and re-checks quietly.
const foodStreakCache = new Map() // uid -> { count, start, loggedToday, recent }

export default function Dashboard() {
  const { user } = useAuth()
  const { actingAs, effectiveUid, effectiveName } = useAdmin()
  const { t, lang } = useLanguage()
  const { confirm, toast } = useFeedback()
  const { unread: unreadMessages, latest: latestMessage, threads: coachThreads } = useMessagesState()
  const { isAdmin, nutritionAllowed, coachFrozen, traineeSettings, brand } = useAdmin()
  const location = useLocation()
  const navigate = useNavigate()
  const [exercises, exercisesLoading, refreshExercises, exercisesError] = useCollection(effectiveUid, 'exercises', 'name', 'asc')
  const [routines, routinesLoading, refreshRoutines, routinesError] = useCollection(effectiveUid, 'routines', 'created_at', 'desc')
  const [sessions, sessionsLoading, refreshSessions, sessionsError] = useCollection(effectiveUid, 'sessions', 'date', 'desc')
  const [schedule, scheduleLoading, refreshSchedule, scheduleError] = useCollection(effectiveUid, 'weekly_schedule', 'day_of_week', 'asc')
  const [weights, weightsLoading, refreshWeights, weightsError] = useCollection(effectiveUid, 'body_weight_logs', 'date', 'desc')
  // Hides the quick weight card right after saving, before the list refetches.
  const [weightSaved, setWeightSaved] = useState(false)
  useEffect(() => setWeightSaved(false), [effectiveUid])
  const [weightHidden, setWeightHidden] = useState(() => readWeightHidden(effectiveUid, toLocalISODate(new Date())))
  useEffect(() => setWeightHidden(readWeightHidden(effectiveUid, toLocalISODate(new Date()))), [effectiveUid])
  function hideWeightCard() {
    setWeightHidden(true)
    try {
      localStorage.setItem(weightHiddenKey(effectiveUid), toLocalISODate(new Date()))
    } catch {
      /* storage blocked: it just hides until the next load */
    }
  }
  const exById = useMemo(() => exerciseMap(exercises), [exercises])
  // Days in a row with food logged. Left out quietly if it can't be read
  // (offline, or nutrition not set up).
  const [foodStreak, setFoodStreak] = useState(() => foodStreakCache.get(effectiveUid) || null)
  useEffect(() => {
    setFoodStreak(foodStreakCache.get(effectiveUid) || null)
    if (!effectiveUid || !nutritionAllowed) return
    let off = false
    getFoodStreak(effectiveUid)
      .then((res) => {
        // asOf: which day it was read, so a cached one from yesterday isn't taken for today's.
        const read = { ...res, asOf: toLocalISODate(new Date()), uid: effectiveUid }
        foodStreakCache.set(effectiveUid, read)
        if (!off) setFoodStreak(read)
      })
      .catch((err) => console.error(err))
    return () => {
      off = true
    }
  }, [effectiveUid, nutritionAllowed])
  // Lets the rest-day card open today's panel inside WeeklySchedule.
  const [panelReq, setPanelReq] = useState(null)
  // A failed load (patchy connection) must not read as "nothing here yet":
  // no onboarding checklist, no zero counts, just a retry.
  const loadFailed = !!(exercisesError || routinesError || sessionsError || scheduleError)
  const retryAll = () => {
    refreshExercises()
    refreshRoutines()
    refreshSessions()
    refreshSchedule()
  }

  const steps = useMemo(
    () => [
      {
        done: exercises.length > 0,
        label: t('dashboard.stepAddExercise'),
        body: t('dashboard.stepAddExerciseBody'),
        to: '/exercises',
      },
      {
        done: routines.length > 0,
        label: t('dashboard.stepBuildRoutine'),
        body: t('dashboard.stepBuildRoutineBody'),
        to: routines.length > 0 ? '/routines' : '/routines/new',
      },
      {
        done: sessions.length > 0,
        label: t('dashboard.stepLogSession'),
        body: t('dashboard.stepLogSessionBody'),
        to: routines.length > 0 ? `/workout/${routines[0].id}` : '/workout/freestyle',
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exercises.length, routines, sessions.length, t],
  )
  const allDone = steps.every((s) => s.done)
  const showChecklist = !sessionsLoading && !routinesLoading && !exercisesLoading && !loadFailed && !allDone

  // Every unfinished workout, not just the most recent one — a day can
  // hold three routines, and a half-done session shouldn't be hidden
  // just because another was started after it.
  const [drafts, setDrafts] = useState([])
  useEffect(() => {
    const refresh = () => setDrafts(listDrafts(effectiveUid))
    refresh()
    // Coming back to the app (another tab, or the phone unlocked) can mean
    // a workout was saved or finished meanwhile — re-read instead of
    // showing a stale "In progress" card.
    const onVisible = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', refresh)
    }
  }, [effectiveUid])

  // One stray tap used to throw away a half-logged workout with no way back.
  async function discardDraft(routineKey) {
    const ok = await confirm({
      title: t('workout.discardTitle'),
      body: t('workout.discardBody'),
      confirmLabel: t('workout.discardConfirm'),
      danger: true,
    })
    if (!ok) return
    clearDraft(effectiveUid, routineKey)
    // The workout touched last is the one a running rest belongs to: the rest
    // goes with it (and the alert set for when it ends).
    if (drafts[0]?.routineKey === routineKey && savedEnd()) {
      clearSavedRest()
      setRestPush(null)
    }
    setDrafts((prev) => prev.filter((d) => d.routineKey !== routineKey))
  }

  const now = new Date()
  const todayDow = now.getDay()
  const todayIso = toLocalISODate(now)

  // Streak counters under the greeting. Workouts: weeks in a row (Sunday to
  // Saturday) with at least one workout, the same count as the Stats page.
  // Food: days in a row with something logged. Neither is shown to someone
  // who hasn't started (no workouts yet / no food in the last three weeks).
  const weekStreak = useMemo(() => currentStreak(sessions, todayIso), [sessions, todayIso])
  const weekKept = useMemo(() => trainedThisWeek(sessions, todayIso), [sessions, todayIso])
  const showWeekStreak = !sessionsError && sessions.length > 0
  const showFoodStreak = nutritionAllowed && !!foodStreak && (foodStreak.count > 0 || foodStreak.recent)
  // The "just filled" celebration (not while a coach looks at a trainee).
  const celebrate = useStreakCelebration({
    uid: effectiveUid,
    enabled: !actingAs,
    food: { ready: nutritionAllowed && !!foodStreak && foodStreak.asOf === todayIso && foodStreak.uid === effectiveUid, filled: !!foodStreak?.loggedToday, period: todayIso, count: foodStreak?.count || 0 },
    week: { ready: !sessionsLoading && !sessionsError && sessions.every((s) => !s.user_id || s.user_id === effectiveUid), filled: weekKept, period: weekStartOf(todayIso), count: weekStreak },
  })
  // What the share picture shows: only streaks that are running (not a 0).
  const [shareStreaks, setShareStreaks] = useState(false)
  const streakList = useMemo(
    () => [
      ...(showWeekStreak && weekStreak > 0 ? [{ label: t('dashboard.streakWorkouts'), value: weekStreak, unit: t('dashboard.streakWeeksUnit')(weekStreak) }] : []),
      ...(showFoodStreak && foodStreak.count > 0 ? [{ label: t('dashboard.streakFood'), value: foodStreak.count, unit: t('dashboard.streakDaysUnit')(foodStreak.count) }] : []),
    ],
    [showWeekStreak, weekStreak, showFoodStreak, foodStreak, t],
  )

  // Today's planned routines (slot order) that aren't logged yet and have no
  // workout in progress — a draft already shows up in the card above.
  const todayStarts = useMemo(() => {
    if (scheduleLoading || routinesLoading || sessionsLoading) return []
    return schedule
      .filter((s) => s.day_of_week === todayDow && s.routine_id)
      .sort((a, b) => a.slot - b.slot)
      .map((s) => routines.find((r) => r.id === s.routine_id))
      .filter(Boolean)
      .filter((r, i, all) => all.indexOf(r) === i)
      .filter((r) => !sessions.some((x) => x.date === todayIso && x.routine_id === r.id))
      .filter((r) => !drafts.some((d) => d.routineId === r.id))
  }, [schedule, scheduleLoading, routines, routinesLoading, sessions, sessionsLoading, drafts, todayDow, todayIso])

  const plannedToday = schedule
    .filter((s) => s.day_of_week === todayDow && s.routine_id)
    .map((s) => routines.find((r) => r.id === s.routine_id))
    .filter(Boolean)
  // No weekly plan at all: "rest day" would be wrong every day, so offer the
  // next routine in rotation — never done first, then the longest ago.
  const noSchedule = schedule.filter((s) => s.routine_id).length === 0
  const rotation = useMemo(() => {
    if (scheduleLoading || routinesLoading || sessionsLoading || !noSchedule) return []
    const lastDone = {}
    for (const x of sessions) if (x.routine_id && (!lastDone[x.routine_id] || x.date > lastDone[x.routine_id])) lastDone[x.routine_id] = x.date
    return [...routines].sort((a, b) => {
      const da = lastDone[a.id] || ''
      const db = lastDone[b.id] || ''
      if (da !== db) return da < db ? -1 : 1
      return String(a.created_at || '') < String(b.created_at || '') ? -1 : 1
    })
  }, [noSchedule, scheduleLoading, routines, routinesLoading, sessions, sessionsLoading])
  const rotationStart = rotation.filter((r) => !drafts.some((d) => d.routineId === r.id))
  const showRotation = !loadFailed && rotationStart.length > 0
  const loadedPlan = !scheduleLoading && !routinesLoading && !sessionsLoading && !loadFailed
  const loggedToday = sessions.some((x) => x.date === todayIso)
  // New coach feedback, newest workout first. Only the trainee sees this.
  const unreadFeedback = actingAs ? [] : sessions.filter(hasUnreadFeedback)
  const firstName = (user.displayName || user.email || '').split(/[\s@]/)[0]

  // First-run walkthrough. Shown once to a new trainee (account under two
  // weeks old) after today's screen has loaded, and again on request from
  // Help. Not for the coach or while managing someone else's account.
  const tourRequested = !!location.state?.tour
  // Also for a trainee who hasn't logged a workout in two weeks (or ever):
  // they get it once per phone under its own name, so people who saw the
  // first one long ago see it again.
  const lapsed = sessions.length === 0 || (Date.now() - new Date(`${sessions[0].date}T12:00:00`).getTime()) / 864e5 >= 14
  // The name is fixed once the screen has loaded, so a refresh of the
  // sessions while the tour is open can't mark the wrong one as seen.
  const homeTourName = useRef(null)
  if (loadedPlan && !homeTourName.current) homeTourName.current = lapsed ? 'home-return-2026-11' : 'home'
  const [tourOpen, closeTour] = useFirstTour(homeTourName.current || 'home', loadedPlan && !weightsLoading, tourRequested, { lapsed })
  // The replay request is used up once the tour is on screen, so a reload
  // or going back doesn't bring it up again.
  useEffect(() => {
    if (tourOpen && tourRequested) navigate('.', { replace: true, state: null })
  }, [tourOpen, tourRequested, navigate])
  // Home: what to do today, then how to get around. How to log a set is
  // taught on the workout screen itself, the first time it opens.
  const tourSteps = [
    { target: 'start', ...t('tour.start') },
    { target: 'streaks', ...t('tour.streaks') },
    { target: 'week', ...t('tour.week') },
    { target: 'weight', ...t('tour.weight') },
    { target: 'tabs', ...t(nutritionAllowed ? 'tour.tabsNutrition' : 'tour.tabs') },
    { target: 'tab-more', ...t('tour.more') },
  ]

  // Nothing left to start today (a planned rest day, or today's plan is
  // done): the workout card keeps its place and says so.
  const showRest = loadedPlan && !showRotation && !noSchedule && todayStarts.length === 0 && drafts.length === 0 && !showChecklist
  const allDoneToday = plannedToday.length > 0

  return (
    <div className="flex flex-col gap-4 pb-[120px]">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[30px] leading-9">
          {actingAs
            ? `${effectiveName}${t('dashboard.trainingLog')}`
            : `${t(greetingKey(now.getHours()))}${firstName ? `, ${firstName}` : ''}`}
        </h1>
        {/* The coach's own name and logo (Coach settings → Your look). A
            trainee reads "Coached by"; the coach sees the same mark and
            name, on their own Home and on a trainee's. */}
        {(brand?.name || brand?.logo || brand?.logo_light) && (
          <p className="flex items-center gap-2.5 text-sm text-chalkdim mt-1">
            <BrandLogo brand={brand} className="w-9 h-9 rounded-lg object-cover shrink-0" />
            {brand.name && (
              <span className="min-w-0 break-words">
                {!actingAs && !isAdmin && <>{t('brand.coachedByLabel')} </>}
                <bdi>{brand.name}</bdi>
              </span>
            )}
          </p>
        )}
      </div>

      {!actingAs && <CoachWelcome />}

      {coachFrozen && !actingAs && (
        <Card className="!p-5 flex flex-col gap-1">
          <p className="font-medium">{t('dashboard.coachFrozenTitle')}</p>
          <p className="text-chalkdim text-sm">{t('dashboard.coachFrozenBody')}</p>
        </Card>
      )}

      {/* New messages lead the page, for both sides: a trainee sees their
          coach's newest message, the coach sees who wrote. Hidden while the
          coach is managing someone else's account. */}
      {!actingAs && unreadMessages > 0 && (isAdmin ? coachThreads.length > 0 : true) && (
        <MessageBanner
          to={isAdmin ? (coachThreads.length === 1 ? `/people/${coachThreads[0].traineeId}` : '/people') : '/messages'}
          title={
            isAdmin
              ? coachThreads.length === 1
                ? t('messages.newFrom')(coachThreads[0].name)
                : t('messages.newFromMany')(coachThreads[0].name, coachThreads.length - 1)
              : t('messages.newFromCoach')
          }
          preview={isAdmin ? coachThreads[0].latest?.body : latestMessage?.body}
          count={unreadMessages}
          t={t}
        />
      )}

      {drafts.map((draft) => (
        <Card key={draft.routineKey} className="!p-5 flex flex-col gap-4">
          <div>
            <div className="eyebrow mb-1 flex items-center gap-1.5 flex-wrap">
              {t('dashboard.inProgress')}
              <InfoTip text={t('dashboard.inProgressTip')} />
            </div>
            <p className="text-[20px] font-semibold leading-tight">{isFreestyleSession(draft) ? t('workout.freestyleSession') : draft.routineName}</p>
            <p className="text-chalkdim text-[13px] mt-1">
              {timeAgo(draft.savedAt, t)} · {t('dashboard.exerciseLoggedSoFar')(draft.entries?.length || 0)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* A link styled as a button, not a button inside a link — the
                nested version is invalid HTML and could need two taps. */}
            <Link
              to={`/workout/${draft.routineId || 'freestyle'}`}
              className="press flex-1 inline-flex items-center justify-center gap-2 rounded-[14px] min-h-[48px] text-[15px] font-semibold bg-accent text-onaccent hover:bg-accent/90 transition-colors"
            >
              <Play size={15} fill="currentColor" /> {t('dashboard.resume')}
            </Link>
            <button
              type="button"
              onClick={() => discardDraft(draft.routineKey)}
              className="press text-chalkdim text-[14px] hover:text-irontext px-4 min-h-12 rounded-[14px]"
            >
              {t('dashboard.discard')}
            </button>
          </div>
        </Card>
      ))}

      {unreadFeedback.length > 0 && (
        <Link
          to={unreadFeedback.length === 1 ? `/history/${unreadFeedback[0].id}` : '/history'}
          className="press-row flex items-center gap-3 rounded-[18px] bg-accent/10 border border-accent/25 px-4 min-h-[60px] py-3 text-chalk"
        >
          <MessageSquareText size={18} className="text-accent shrink-0" />
          <span className="flex-1 min-w-0 text-[15px] leading-5">
            {unreadFeedback.length === 1
              ? t('dashboard.feedbackBanner')
              : t('dashboard.feedbackBannerMany', { n: unreadFeedback.length })}
          </span>
          <ForwardChevron size={16} className="text-chalkdim/70 shrink-0" />
        </Link>
      )}

      {loadFailed && <LoadError onRetry={retryAll} />}

      {tourOpen && <Tour steps={tourSteps} onClose={closeTour} />}

      {/* Keeps the 44px row the week editor's pencil sits in, even with no streaks yet. */}
      {!(showWeekStreak || showFoodStreak) && (sessionsLoading && !sessionsError ? <HomeStreaksSkeleton /> : <div className="h-11" aria-hidden="true" />)}
      {(showWeekStreak || showFoodStreak) && (
        <div data-tour="streaks" className="flex items-center gap-2">
          <span className="flex items-center gap-1 text-[13px] font-medium text-chalkdim pe-1 shrink-0">
            <Flame size={15} aria-hidden="true" className="text-accent" />
            {t('dashboard.streaksLabel')}
          </span>
          {/* Tapping a streak that is running opens its share picture; one at 0 still leads to its page. */}
          {showWeekStreak &&
            (weekStreak > 0 ? (
              <button type="button" onClick={() => setShareStreaks(true)} aria-label={t('dashboard.streakWorkouts')} data-testid="streak-workouts" className="press-row flex items-center gap-1.5 h-11 min-w-0 pe-2">
                <StreakIcon Icon={Dumbbell} kept={weekKept} play={celebrate.week} onDone={() => celebrate.done('week')} />
                <StreakNum value={weekStreak} play={celebrate.week} className="num text-[17px] font-semibold" />
                <span className="text-[13px] text-chalkdim">{t('dashboard.streakWeeksUnit')(weekStreak)}</span>
              </button>
            ) : (
              <Link to="/stats" aria-label={t('dashboard.streakWorkouts')} className="press-row flex items-center gap-1.5 h-11 min-w-0 pe-2">
                <StreakIcon Icon={Dumbbell} kept={weekKept} play={celebrate.week} onDone={() => celebrate.done('week')} />
                <StreakNum value={weekStreak} play={celebrate.week} className="num text-[17px] font-semibold" />
                <span className="text-[13px] text-chalkdim">{t('dashboard.streakWeeksUnit')(weekStreak)}</span>
              </Link>
            ))}
          {showFoodStreak &&
            (foodStreak.count > 0 ? (
              <button type="button" onClick={() => setShareStreaks(true)} aria-label={t('dashboard.streakFood')} data-testid="streak-food" className="press-row flex items-center gap-1.5 h-11 min-w-0 pe-2">
                <StreakIcon Icon={Apple} kept={foodStreak.loggedToday} play={celebrate.food} onDone={() => celebrate.done('food')} />
                <StreakNum value={foodStreak.count} play={celebrate.food} className="num text-[17px] font-semibold" />
                <span className="text-[13px] text-chalkdim">{t('dashboard.streakDaysUnit')(foodStreak.count)}</span>
              </button>
            ) : (
              <Link to="/nutrition" aria-label={t('dashboard.streakFood')} className="press-row flex items-center gap-1.5 h-11 min-w-0 pe-2">
                <StreakIcon Icon={Apple} kept={foodStreak.loggedToday} play={celebrate.food} onDone={() => celebrate.done('food')} />
                <StreakNum value={foodStreak.count} play={celebrate.food} className="num text-[17px] font-semibold" />
                <span className="text-[13px] text-chalkdim">{t('dashboard.streakDaysUnit')(foodStreak.count)}</span>
              </Link>
            ))}
        </div>
      )}
      {shareStreaks && streakList.length > 0 && <ShareStreaks streaks={streakList} date={todayIso} onClose={() => setShareStreaks(false)} />}

      <div data-tour="week">
      <WeeklySchedule
        effectiveUid={effectiveUid}
        routines={routines}
        routinesLoading={routinesLoading}
        sessions={sessions}
        schedule={schedule}
        scheduleLoading={scheduleLoading || (!!scheduleError && schedule.length === 0)}
        refreshSchedule={refreshSchedule}
        openRequest={panelReq}
      />
      </div>

      {showChecklist && <OnboardingChecklist steps={steps} t={t} />}

      {/* Still loading the plan: the outline of today's workout card. */}
      {!loadedPlan && !loadFailed && !showChecklist && <HomeWorkoutSkeleton />}

      {(nutritionAllowed || todayStarts.length > 0 || showRotation || showRest) && (
      <>
      {todayStarts.length > 0 && (
        <TodayHero routine={todayStarts[0]} others={todayStarts.slice(1)} sessions={sessions} exById={exById} lang={lang} t={t} />
      )}

      {showRotation && todayStarts.length === 0 && (
        <TodayHero
          routine={rotationStart[0]}
          others={rotationStart.slice(1, 4)}
          eyebrow={t('dashboard.upNext')}
          othersLabel={rotationStart.length > 1 ? t('dashboard.otherRoutines') : null}
          sessions={sessions}
          exById={exById}
          lang={lang}
          t={t}
        />
      )}
      {showRest && (
        <section className="bg-surface rounded-[22px] p-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-2xl leading-[30px] tracking-[-0.015em]">
              {allDoneToday ? (loggedToday ? t('dashboard.doneToday') : t('dashboard.restDay')) : t('dashboard.plannedRestDay')}
            </h2>
            <p className="text-[14px] leading-5 text-chalkdim">
              {allDoneToday ? plannedToday.map((r) => r.name).join(' + ') : t('dashboard.nothingPlannedToday')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPanelReq({ day: todayDow, n: Date.now(), other: true })}
            className="press h-[54px] rounded-[14px] bg-overlay/[0.09] text-chalk hover:bg-overlay/[0.14] transition-colors text-[16px] font-semibold flex items-center justify-center gap-2"
          >
            <Play size={16} fill="currentColor" aria-hidden="true" />
            {allDoneToday ? t('dashboard.startSomethingElse') : t('dashboard.startAnyway')}
          </button>
        </section>
      )}
        {nutritionAllowed && <HomeToday uid={effectiveUid} weight={weights[0]} />}
      </>
      )}

      {/* The coach's weekly questions, for the trainee themselves. */}
      {!actingAs && !isAdmin && <CheckinCard uid={effectiveUid} />}

      {/* A morning weigh-in is the person's own; a coach viewing their account doesn't get it. */}
      {!actingAs && !traineeSettings?.weigh_prompt_off && !weightSaved && !weightHidden && !weightsLoading && !weightsError && !loadFailed && !weights.some((w) => w.date === todayIso) && (
        <WeightQuickCard
          last={weights[0]}
          t={t}
          onHide={hideWeightCard}
          onSave={async (weight, unit) => {
            try {
              await addBodyWeightEntry(effectiveUid, { date: todayIso, weight, unit })
              setWeightSaved(true)
              refreshWeights()
              toast(t('dashboard.logWeightSaved'))
            } catch (err) {
              console.error(err)
              toast(t('feedback.saveFailed'), 'error')
            }
          }}
        />
      )}

    </div>
  )
}

function TodayHero({ routine, others, eyebrow = null, othersLabel = null, sessions, exById, lang, t }) {
  const last = sessions.find((x) => x.routine_id === routine.id)
  const items = routine.exercises || []
  const [open, setOpen] = useState(false)
  const parts = [t('dashboard.exercisesCount')(items.length)]
  if (last?.duration_minutes) parts.push(t('dashboard.aboutMin', { min: last.duration_minutes }))
  if (last?.date) parts.push(t('dashboard.lastDone', { day: fmtDate(lang, new Date(last.date + 'T00:00:00'), { weekday: 'long' }) }))
  return (
    <section data-tour="start" className="bg-surface rounded-[22px] p-5 flex flex-col gap-4">
      <div className={`flex flex-col gap-1 ${items.length > 0 ? 'cursor-pointer' : ''}`} onClick={items.length > 0 ? () => setOpen((v) => !v) : undefined}>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <div className="flex items-center justify-between gap-3 min-w-0">
          <h2 className="text-2xl leading-[30px] tracking-[-0.015em]">{routine.name}</h2>
          {items.length > 0 && (
            <button type="button" aria-expanded={open} aria-label={t('dashboard.exercisesCount')(items.length)}
              onClick={(e) => { e.stopPropagation(); setOpen((v) => !v) }}
              className="press -me-2 -my-2 w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-chalkdim hover:text-chalk">
              <ChevronDown size={20} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
        <p className="text-[14px] leading-5 text-chalkdim">{parts.join(' · ')}</p>
      </div>
      {open && items.length > 0 && (
        <div className="flex flex-col -mt-2">
          {items.map((it, i) => (
            <div key={i} className={`flex items-center justify-between gap-3 border-t border-overlay/[0.07] ${items.length > 5 ? 'py-2.5' : 'py-3'}`}>
              <span className="text-[15px] leading-5 truncate">{entryName(it, exById, lang)}</span>
              <bdi dir="ltr" className="num text-[14px] text-chalkdim whitespace-nowrap">
                {it.targetSets || it.targetDuration ? itemTarget(routine, it, t) : ''}
              </bdi>
            </div>
          ))}
        </div>
      )}
      <Link
        to={`/workout/${routine.id}`}
        className="press h-[54px] rounded-[14px] bg-accent text-onaccent hover:bg-accent/90 transition-colors text-[16px] font-semibold flex items-center justify-center gap-2"
      >
        <Play size={16} fill="currentColor" />
        {t('dashboard.startWorkout')}
      </Link>
      {othersLabel && others.length > 0 && <div className="eyebrow -mb-2">{othersLabel}</div>}
      {others.map((r) => (
        <Link
          key={r.id}
          to={`/workout/${r.id}`}
          className="press flex items-center justify-between gap-3 rounded-[14px] px-4 min-h-[48px] bg-surface2 text-chalk hover:bg-surface2/70 text-[15px] font-medium transition-colors"
        >
          <span className="truncate">{t('dashboard.startRoutine', { name: r.name })}</span>
          <Play size={14} fill="currentColor" className="shrink-0" />
        </Link>
      ))}
    </section>
  )
}

function OnboardingChecklist({ steps, t }) {
  const doneCount = steps.filter((s) => s.done).length
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[17px]">{t('dashboard.getSetUp')}</h2>
        <span className="eyebrow">
          {doneCount}/{steps.length}
        </span>
      </div>
      <div className="flex flex-col divide-y divide-overlay/[0.06]">
        {steps.map((s, i) => (
          <Link
            key={i}
            to={s.to}
            className={`flex items-center gap-3 py-3 ${s.done ? 'opacity-50' : 'hover:bg-surface2 -mx-2 px-2 rounded-[10px]'}`}
          >
            {s.done ? <Check size={18} className="text-chalkdim shrink-0" /> : <Circle size={18} className="text-chalkdim shrink-0" />}
            <div className="min-w-0">
              <p className={s.done ? 'line-through' : ''}>{s.label}</p>
              <p className="text-chalkdim text-xs">{s.body}</p>
            </div>
            {!s.done && <Plus size={16} className="text-chalk ms-auto shrink-0" />}
          </Link>
        ))}
      </div>
    </Card>
  )
}

// One number, one tap: today's weight without leaving the home screen.
// Only shown while today has no entry. The unit follows the last entry;
// a first-time user picks kg or lb here instead of being stuck with kg.
const WEIGHT_RANGE = { kg: [20, 400], lb: [44, 880] }
function WeightQuickCard({ last, t, onSave, onHide }) {
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [pickedUnit, setPickedUnit] = useState('kg')
  const [rangeError, setRangeError] = useState(false)
  const unit = last?.unit || pickedUnit
  const [min, max] = WEIGHT_RANGE[unit] || WEIGHT_RANGE.kg
  const num = Number(value.replace(',', '.'))
  const valid = value.trim() !== '' && Number.isFinite(num) && num > 0
  async function submit(e) {
    e.preventDefault()
    if (!valid || saving) return
    // A slip like 800 would poison every later "last weight" and chart.
    if (num < min || num > max) {
      setRangeError(true)
      return
    }
    setSaving(true)
    await onSave(num, unit)
    setSaving(false)
  }
  return (
    <Card className="!p-4" data-tour="weight">
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor="quick-weight" className="text-[15px] font-medium">
          {t('dashboard.logWeightTitle')}
        </label>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <input
              id="quick-weight"
              type="text"
              inputMode="decimal"
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setRangeError(false)
              }}
              placeholder={last ? String(last.weight) : ''}
              aria-label={t('dashboard.logWeightLabel')}
              aria-invalid={rangeError || undefined}
              className="w-full num pe-12 min-h-[44px]"
            />
            <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-chalkdim text-sm">{unit}</span>
          </div>
          <Button type="submit" disabled={!valid || saving} className="min-h-[44px]">
            {t('dashboard.logWeightSave')}
          </Button>
        </div>
        {rangeError && (
          <p role="alert" className="text-[13px] text-irontext">
            {t('dashboard.logWeightRange', { min, max, unit })}
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          {last?.unit ? (
            <span />
          ) : (
            <div role="group" aria-label={t('dashboard.logWeightUnit')} dir="ltr" className="inline-flex rounded-[10px] bg-surface2 p-0.5">
              {['kg', 'lb'].map((u) => (
                <button
                  key={u}
                  type="button"
                  aria-pressed={pickedUnit === u}
                  onClick={() => {
                    setPickedUnit(u)
                    setRangeError(false)
                  }}
                  className={`press min-h-[44px] min-w-[52px] rounded-[8px] text-[13px] ${
                    pickedUnit === u ? 'bg-chalk text-ink font-semibold' : 'text-chalkdim hover:text-chalk'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={onHide} className="press text-chalkdim text-[13px] hover:text-chalk min-h-[44px] px-2">
            {t('dashboard.logWeightHide')}
          </button>
        </div>
      </form>
    </Card>
  )
}

// The new message card at the top of Home: accent edge, the newest message
// in two lines, and the unread count.
function MessageBanner({ to, title, preview, count, t }) {
  return (
    <Link
      to={to}
      className="press-row relative overflow-hidden flex items-start gap-3 rounded-[18px] bg-accent/10 border border-accent/40 ps-5 pe-4 py-3.5 text-chalk"
    >
      <span aria-hidden="true" className="absolute inset-y-0 start-0 w-1 bg-accent" />
      <span className="relative shrink-0 mt-0.5">
        <MessageSquareText size={20} className="text-accent" aria-hidden="true" />
        <span aria-hidden="true" className="absolute -top-1 -end-1 w-2.5 h-2.5 rounded-full bg-accent ring-2 ring-ink animate-pulse" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="text-[15px] font-semibold leading-5 min-w-0 break-words">{title}</span>
          <span className="num shrink-0 mt-px text-[11px] leading-[18px] font-bold rounded-full bg-accent text-onaccent px-1.5 min-w-[18px] text-center">{count > 99 ? '99+' : count}</span>
        </span>
        {preview && <span className="text-[14px] leading-5 text-chalkdim mt-1 line-clamp-2 break-words">{preview}</span>}
        <span className="block text-[13px] text-accent font-medium mt-1.5">{t('messages.openReply')}</span>
      </span>
      <ForwardChevron size={16} className="text-chalkdim shrink-0 self-center" />
    </Link>
  )
}

// For a coach other than the owner who hasn't had the coach walkthrough yet
// (just joined, or just made a coach): it lives on People, so Home points
// there. Gone once the walkthrough is seen or skipped, or after Not now.
function CoachWelcome() {
  const { user } = useAuth()
  const { isCoach, isOwner } = useAdmin()
  const { t } = useLanguage()
  const navigate = useNavigate()
  const show = isCoach && !isOwner && !!user && !tourSeen(user.uid, 'coach')
  const ownerName = useOwnerName(show)
  const [hidden, setHidden] = useState(false)
  if (!show || hidden) return null
  return (
    <Card className="!p-5 flex flex-col gap-3">
      <div>
        <p className="font-medium">{t('tour.coach.homeTitle')}</p>
        <p className="text-chalkdim text-sm mt-1">{t('tour.coach.homeBody', { owner: ownerName || t('tour.coach.ownerFallback') })}</p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="brass" onClick={() => navigate('/people', { state: { coachTour: true } })}>
          {t('tour.coach.homeButton')} <ForwardChevron size={15} />
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            markTourSeen(user.uid, 'coach')
            markTourSeen(user.uid, COACH_NEW_TOUR)
            setHidden(true)
          }}
        >
          {t('tour.coach.notNow')}
        </Button>
      </div>
    </Card>
  )
}
