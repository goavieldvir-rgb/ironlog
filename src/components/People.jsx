import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, Settings, Users, UserPlus, Plus, Copy, Check, Share, Search, Trophy, CalendarCheck, ChevronUp, ChevronDown, MessageSquare, Star, MoreHorizontal, BarChart3 } from 'lucide-react'
import { toLocalISODate, fmtDate } from '../lib/dates.js'
import { supabase } from '../supabase.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { Card, Badge, EmptyState, Button, Field, LoadError } from './ui.jsx'
import { PeopleSkeleton } from './Skeletons.jsx'
import CoachTasks from './CoachTasks.jsx'
import TraineeActions from './TraineeActions.jsx'
import { useCoachSettings, saveCoachSettings } from '../lib/coachSettings.js'
import Tour, { useFirstTour, tourSeen, markTourSeen, COACH_NEW_TOUR } from './Tour.jsx'
import { useScrollLock } from '../lib/scrollLock.js'
import { useMessagesState, useMessagesAvailable } from '../lib/messages.js'
import { translations } from '../i18n/translations.js'
import { fetchRoster, fetchRecentPrs, rosterFlags, attentionScore, adherence, daysSince, recordInvite, fetchMyCoachLimit, fetchOwnerName, fetchPendingInvites, cancelInvite } from '../lib/coach.js'

// The coach's roster: one list of trainees, grouped by who needs a word
// first, with each trainee's next step one tap away. Tapping a row opens
// their coach page (PersonDetail); the three dots open quick actions.

// What the one-tap button says and drafts, by the top warning.
const ACTION_BY_FLAG = { quiet: 'nudge', behind: 'nudge', food: 'nudge', checkin: 'ask', never: 'welcome' }

const topWarn = (p) => p.flags.filter((f) => f.tone === 'warn').sort((a, b) => b.score - a.score)[0] || null

export default function People() {
  const { user } = useAuth()
  const { setActingAs, isOwner, isCoach, profile } = useAdmin()
  const [coachSettings] = useCoachSettings(isCoach ? profile?.id : null)
  const behindPct = coachSettings?.settings.behind_pct ?? 60
  const tasksOff = coachSettings?.settings.tasks_off || []
  const { t } = useLanguage()
  const { toast, confirm } = useFeedback()
  // Per-trainee settings, kept per coach in coach_settings (three-dot sheet):
  // - attention_off: their warning flags and automatic To do items are
  //   hidden; sessions to review still show.
  // - priority: starred, and shown first in every list.
  const attentionAvailable = !!coachSettings?.attentionAvailable
  const [local, setLocal] = useState({})
  const offIds = useMemo(() => new Set(local.attention_off ?? coachSettings?.settings.attention_off ?? []), [local, coachSettings])
  const priorityIds = useMemo(() => new Set(local.priority ?? coachSettings?.settings.priority ?? []), [local, coachSettings])
  async function toggleIn(field, id) {
    if (!attentionAvailable) return
    const set = field === 'priority' ? priorityIds : offIds
    const before = [...set]
    const next = set.has(id) ? before.filter((x) => x !== id) : [...before, id]
    setLocal((l) => ({ ...l, [field]: next }))
    try {
      await saveCoachSettings(profile.id, { [field]: next })
    } catch (e) {
      console.error(e)
      setLocal((l) => ({ ...l, [field]: before }))
      toast(t('people.attentionFailed'), 'error')
    }
  }
  const toggleAttention = (id) => toggleIn('attention_off', id)
  const togglePriority = (id) => toggleIn('priority', id)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [reload, setReload] = useState(0)
  // A coach's own trainee count and limit, set by the owner.
  const [myLimit, setMyLimit] = useState(null)
  const [limitLoaded, setLimitLoaded] = useState(false)
  useEffect(() => {
    if (isCoach && !isOwner)
      fetchMyCoachLimit().then((l) => {
        setMyLimit(l)
        setLimitLoaded(true)
      })
  }, [isCoach, isOwner, reload])
  // The invite window: null when closed, else the email to start with ('' for a new one).
  const [inviting, setInviting] = useState(null)
  const [invites, setInvites] = useState([])
  const [inviteTick, setInviteTick] = useState(0)
  // False until the first invites fetch has answered, so a coach with no
  // trainees doesn't see "no trainees" flash before their invites arrive.
  const [invitesLoaded, setInvitesLoaded] = useState(false)
  const [query, setQuery] = useState('')
  const [view, setView] = useState('all')
  const [showRemoved, setShowRemoved] = useState(false)
  const [sheet, setSheet] = useState(null)
  const [recentPrs, setRecentPrs] = useState([])
  // Unread messages per trainee, kept fresh app-wide (a push or a minute on
  // screen refreshes it); stays empty before the SQL is run.
  const { byTrainee: unreadMsgs } = useMessagesState()
  const messagesOn = useMessagesAvailable()
  const today = toLocalISODate()

  // Only the desktop side panel shows this, so it never blocks the list.
  useEffect(() => {
    fetchRecentPrs(today).then(setRecentPrs).catch((e) => console.error(e))
  }, [reload, today])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchRoster(today)
      .then((data) => {
        if (cancelled) return
        setRows(data)
        setLoadError(null)
      })
      .catch((error) => {
        console.error(error)
        if (!cancelled) setLoadError(error)
      })
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [reload, today])

  // Invites that are still open and whose person has not joined (not in the
  // roster). Hidden when the table can't be read.
  useEffect(() => {
    if (loading) return
    // Without the roster there is nothing to tell a joined person from an
    // invited one, so show no invites rather than wrong ones.
    if (loadError) {
      setInvites([])
      setInvitesLoaded(true)
      return
    }
    let live = true
    fetchPendingInvites(rows.map((r) => r.email)).then((list) => {
      if (!live) return
      setInvites(list)
      setInvitesLoaded(true)
    })
    return () => {
      live = false
    }
  }, [rows, loading, loadError, inviteTick])

  const trainees = useMemo(
    () =>
      rows
        .filter((p) => p.id !== user.uid)
        .map((p) => {
          const attentionOff = offIds.has(p.id)
          let flags = rosterFlags(p, today, behindPct, tasksOff)
          if (attentionOff) flags = [...flags.filter((f) => f.key === 'review' || f.key === 'pr'), { key: 'off', tone: 'muted', score: 0 }]
          return { ...p, attentionOff, priority: priorityIds.has(p.id), unread: unreadMsgs[p.id] || 0, flags, score: attentionScore(flags), adh: adherence(p.week_counts, p.planned_per_week, p.created_at, today) }
        }),
    [rows, user.uid, today, unreadMsgs, behindPct, tasksOff, offIds, priorityIds],
  )
  const me = rows.find((p) => p.id === user.uid)

  // KPI numbers are over everyone the roster returns, as they always were.
  const totals = useMemo(
    () => ({
      review: trainees.reduce((n, p) => n + (p.to_review || 0), 0),
      prs: trainees.reduce((n, p) => n + (p.prs_7d || 0), 0),
      active: trainees.filter((p) => (p.week_counts || []).at(-1) > 0).length,
      adherence: (() => {
        const planned = trainees.filter((p) => p.adh != null)
        return planned.length ? Math.round(planned.reduce((a, p) => a + p.adh, 0) / planned.length) : null
      })(),
    }),
    [trainees],
  )

  // The list: removed people are kept apart, the rest fall into three groups.
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const match = (s) => !q || s.toLowerCase().includes(q)
    const name = (p) => (p.full_name || p.email || '').toLowerCase()
    const live = trainees.filter((p) => !p.removed && match(`${p.full_name || ''} ${p.email || ''}`))
    const byName = (a, b) => name(a).localeCompare(name(b))
    const starFirst = (a, b) => (a.priority === b.priority ? 0 : a.priority ? -1 : 1)
    const needs = live.filter((p) => p.score > 0).sort((a, b) => starFirst(a, b) || b.score - a.score || (b.to_review || 0) - (a.to_review || 0) || byName(a, b))
    const review = live.filter((p) => p.score === 0 && p.to_review > 0).sort((a, b) => starFirst(a, b) || b.to_review - a.to_review || byName(a, b))
    const onTrack = live.filter((p) => p.score === 0 && !(p.to_review > 0)).sort((a, b) => starFirst(a, b) || byName(a, b))
    const removed = trainees.filter((p) => p.removed && match(`${p.full_name || ''} ${p.email || ''}`)).sort(byName)
    const invited = invites.filter((i) => match(i.email))
    return { needs, review, onTrack, removed, invited, all: [...needs, ...review, ...onTrack] }
  }, [trainees, invites, query])
  // No count until the roster has really loaded: "0 trainees" while loading
  // or after a failed load would be wrong.
  const countKnown = !loadError && (!loading || rows.length > 0)
  const liveCount = useMemo(() => trainees.filter((p) => !p.removed).length, [trainees])
  const removedAll = useMemo(() => trainees.filter((p) => p.removed).length, [trainees])

  // The coach walkthrough: once for a coach other than the owner, the first
  // time this page has loaded after they became a coach (a new coach, or an
  // existing trainee the owner made one). Home and Help can ask for it again.
  const location = useLocation()
  const navigate = useNavigate()
  const isOtherCoach = isCoach && !isOwner
  // The owner's name goes into the cards; if it can't be read, they say
  // "Omes's owner" instead of waiting forever.
  const [ownerName, setOwnerName] = useState(null)
  useEffect(() => {
    if (!isOtherCoach) return
    let live = true
    fetchOwnerName().then((n) => live && setOwnerName(n), () => live && setOwnerName(''))
    return () => { live = false }
  }, [isOtherCoach])
  const tourRequested = !!location.state?.coachTour
  const tourReady = isOtherCoach && !loading && limitLoaded && ownerName != null
  const [tourOpen, closeFullTour] = useFirstTour('coach', tourReady, tourRequested, { coach: true })
  // The full walkthrough already covers what's new, so finishing or
  // skipping it also counts as having seen the "what's new" one.
  const closeTour = (completed, empty) => {
    if (!empty && user) markTourSeen(user.uid, COACH_NEW_TOUR)
    closeFullTour(completed, empty)
  }
  useEffect(() => {
    if (tourOpen && tourRequested) navigate('.', { replace: true, state: null })
  }, [tourOpen, tourRequested, navigate])
  const tourSteps = coachTourSteps(t, ownerName)
  // Coaches who finished the walkthrough before Coach settings and the
  // Tracking card existed get a short "what's new" instead, once.
  const [newOpen, closeNew] = useFirstTour(COACH_NEW_TOUR, tourReady && !tourOpen && !!user && tourSeen(user.uid, 'coach'), false, { coach: true })

  const chips = [
    ['all', t('roster.chipAll'), groups.all.length],
    ['needs', t('roster.chipNeeds'), groups.needs.length],
    ['review', t('roster.chipReview'), groups.review.length],
    ['onTrack', t('roster.chipOnTrack'), groups.onTrack.length],
    ...(invites.length ? [['invited', t('roster.chipInvited'), groups.invited.length]] : []),
  ]
  const chipView = chips.some(([k]) => k === view) ? view : 'all'
  const sections = [
    ['needs', t('roster.secNeeds'), groups.needs],
    ['review', t('roster.secReview'), groups.review],
    ['onTrack', t('roster.secOnTrack'), groups.onTrack],
  ]
  const shownSections = sections.filter(([key, , list]) => (chipView === 'all' || chipView === key) && list.length > 0)
  const showInvited = (chipView === 'all' || chipView === 'invited') && groups.invited.length > 0
  const tableRows = chipView === 'all' ? groups.all : chipView === 'invited' ? [] : groups[chipView]
  const tableWithRemoved = showRemoved && (chipView === 'all') ? [...tableRows, ...groups.removed] : tableRows
  const nothing = shownSections.length === 0 && !showInvited
  const firstId = shownSections[0]?.[2][0]?.id

  function openAccount(p, path = '/') {
    setActingAs(p.id, p.full_name || p.email, p.email)
    navigate(path)
  }

  async function removeInvite(email) {
    if (!(await confirm({ title: t('roster.sheet.cancelTitle'), body: t('roster.sheet.cancelBody')(email), confirmLabel: t('roster.sheet.cancelConfirm'), cancelLabel: t('roster.sheet.cancelKeep'), danger: true }))) return
    try {
      await cancelInvite(email)
      toast(t('roster.sheet.cancelled'))
      setInviteTick((n) => n + 1)
    } catch (e) {
      console.error(e)
      toast(t('roster.sheet.cancelFailed'), 'error')
    }
  }

  const sheetTrainee = sheet?.id ? trainees.find((p) => p.id === sheet.id) : null
  const sheetInvite = sheet?.email ? invites.find((i) => i.email === sheet.email) : null

  return (
    <div className="flex flex-col gap-5">
      {tourOpen && <Tour steps={tourSteps} onClose={closeTour} />}
      {newOpen && !tourOpen && <Tour steps={coachNewSteps(t)} onClose={closeNew} />}
      <div className="flex items-start justify-between gap-3">
        <div data-tour="coach-own" className="min-w-0">
          <h1 className="text-3xl">{t('roster.title')}</h1>
          <p className="text-chalkdim text-sm mt-1 num">
            {countKnown && t('roster.sub')(liveCount, invites.length)}
            {myLimit?.trainee_limit != null && (
              <span data-tour="coach-places"> · {t('roster.places')(myLimit.trainees, myLimit.trainee_limit)}</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isOwner && (
            <Link to="/reports" aria-label={t('reports.link')} title={t('reports.link')} className="press w-11 h-11 rounded-full bg-surface2 text-chalk flex items-center justify-center">
              <BarChart3 size={19} />
            </Link>
          )}
          <Link to="/coach-settings" data-tour="coach-settings" aria-label={t('roster.settings')} title={t('roster.settings')} className="press w-11 h-11 rounded-full bg-surface2 text-chalk flex items-center justify-center">
            <Settings size={19} />
          </Link>
          <span data-tour="coach-invite" className="contents">
            <button
              type="button"
              onClick={() => setInviting('')}
              aria-label={t('people.inviteSomeone')}
              className="press w-11 h-11 sm:w-auto sm:px-4 rounded-full bg-accent text-onaccent font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-accent/90"
            >
              <Plus size={20} className="sm:hidden" />
              <UserPlus size={16} className="hidden sm:block" />
              <span className="hidden sm:inline">{t('roster.invite')}</span>
            </button>
          </span>
        </div>
      </div>

      {loadError && !rows.length && <LoadError onRetry={() => setReload((r) => r + 1)} />}

      {((loading && !rows.length) || (!loading && !invitesLoaded && !rows.length)) && !loadError && <PeopleSkeleton tab="clients" />}

      {!loading && !loadError && invitesLoaded && trainees.length === 0 && invites.length === 0 && (
        isOwner ? (
          <EmptyState title={t('people.emptyTitle')} body={t('people.emptyBody')} />
        ) : (
          <EmptyState
            title={t('people.emptyCoachTitle')}
            body={t('people.emptyCoachBody')}
            action={
              <Button variant="brass" onClick={() => setInviting('')}>
                <UserPlus size={16} /> {t('people.inviteSomeone')}
              </Button>
            }
          />
        )
      )}

      {(trainees.length > 0 || invites.length > 0) && (
        <>
          {trainees.length > 0 && (
            <div className="card grid grid-cols-4 divide-x rtl:divide-x-reverse divide-line py-3.5">
              <Kpi value={`${totals.active}/${trainees.length}`} label={t('roster.kpiTrained')} />
              <Kpi value={totals.adherence != null ? `${totals.adherence}%` : '—'} label={t('roster.kpiOnPlan')} />
              <Kpi value={totals.review} label={t('roster.kpiReview')} warn={totals.review > 0} />
              <Kpi value={totals.prs} label={t('roster.kpiRecords')} />
            </div>
          )}

          <label className="relative block">
            <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3.5 text-chalkdim pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('roster.search')}
              className="w-full ps-10"
              aria-label={t('roster.search')}
            />
          </label>

          <div role="group" aria-label={t('roster.filtersAria')} className="flex gap-2 overflow-x-auto scrollbar-thin snap-x snap-mandatory -mx-5 px-5 scroll-ps-5 md:mx-0 md:px-0 md:scroll-ps-0 pb-1">
            {chips.map(([key, label, n]) => (
              <button
                key={key}
                type="button"
                aria-pressed={chipView === key}
                onClick={() => setView(key)}
                className={`press snap-start shrink-0 whitespace-nowrap rounded-full px-4 min-h-10 text-sm font-medium inline-flex items-center gap-1.5 ${
                  chipView === key ? 'bg-chalk text-ink' : 'bg-surface2 text-chalkdim'
                }`}
              >
                {label}
                <span className="num opacity-70">{n}</span>
              </button>
            ))}
            {/* Keeps the last chip clear of the screen edge when scrolled to the end. */}
            <span aria-hidden="true" className="shrink-0 w-3 md:hidden" />
          </div>

          <div className="flex flex-col gap-5 lg:hidden">
            {shownSections.map(([key, title, list]) => (
              <section key={key} aria-label={title} className="flex flex-col gap-2">
                <SectionHead title={title} n={list.length} />
                <ul className="card divide-y divide-line overflow-hidden">
                  {list.map((p) => (
                    <RosterRow key={p.id} p={p} today={today} t={t} messagesOn={messagesOn} tourAnchor={p.id === firstId} onMore={() => setSheet({ id: p.id })} />
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {tableWithRemoved.length > 0 && (
            <span data-tour="coach-trainee" className="contents">
              <RosterTable rows={tableWithRemoved} today={today} t={t} onMore={(p) => setSheet({ id: p.id })} />
            </span>
          )}
          <div className="flex flex-col gap-5 empty:hidden">
            {showInvited && (
              <section aria-label={t('roster.secInvited')} className="flex flex-col gap-2">
                <SectionHead title={t('roster.secInvited')} n={groups.invited.length} />
                <ul className="card divide-y divide-line overflow-hidden">
                  {groups.invited.map((i) => (
                    <InviteRow key={i.email} invite={i} today={today} t={t} onResend={() => setInviting(i.email)} onMore={() => setSheet({ email: i.email })} />
                  ))}
                </ul>
              </section>
            )}
            {nothing && (
              <p className="text-chalkdim text-sm text-center py-6">
                {query ? t('people.noMatches') : chipView === 'needs' ? t('roster.allClear') : chipView === 'review' ? t('people.nothingToReview') : t('roster.nothingHere')}
              </p>
            )}
            {showRemoved && chipView === 'all' && groups.removed.length > 0 && (
              <ul className="card divide-y divide-line overflow-hidden lg:hidden">
                {groups.removed.map((p) => (
                  <RosterRow key={p.id} p={p} today={today} t={t} messagesOn={false} removed />
                ))}
              </ul>
            )}
          </div>

          {removedAll > 0 && chipView === 'all' && (
            <button
              type="button"
              aria-expanded={showRemoved}
              onClick={() => setShowRemoved((v) => !v)}
              className="press self-start min-h-11 px-1 text-sm text-chalkdim hover:text-chalk"
            >
              {showRemoved ? t('roster.removedHide') : t('roster.removedToggle')(removedAll)}
            </button>
          )}

          {/* On a desktop the to-do list and the side panel (check-ins coming up,
              the week's records) sit next to each other under the table. */}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:[&>*:only-child]:col-span-2">
            {trainees.length > 0 && <CoachTasks trainees={trainees} today={today} attentionOff={offIds} />}
            <SidePanel trainees={trainees} prs={recentPrs} today={today} t={t} />
          </div>
        </>
      )}

      {me && (
        <Card className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2">
            <p className="truncate">{me.full_name || me.email}</p>
            <Badge>{t('people.you')}</Badge>
          </div>
          <button onClick={() => setActingAs(null)} className="shrink-0 text-sm text-chalkdim">
            {t('people.backToMyAccount')}
          </button>
        </Card>
      )}

      {sheetTrainee && (
        <TraineeActions
          p={sheetTrainee}
          name={sheetTrainee.full_name || sheetTrainee.email}
          status={statusLine(sheetTrainee, today, t).text}
          lead={sheetTrainee.adh != null ? <Ring pct={sheetTrainee.adh} /> : <Avatar name={sheetTrainee.full_name || sheetTrainee.email} size="w-11 h-11" />}
          messagesOn={messagesOn}
          canEdit={attentionAvailable}
          onClose={() => setSheet(null)}
          onOpenAccount={(path) => openAccount(sheetTrainee, path)}
          onTogglePriority={togglePriority}
          onToggleAttention={toggleAttention}
        />
      )}
      {sheetInvite && (
        <TraineeActions
          invite={sheetInvite}
          name={sheetInvite.email}
          status={t('roster.invitedAgo')(daysSince(toLocalISODate(new Date(sheetInvite.created_at)), today))}
          lead={<Avatar name={sheetInvite.email} size="w-11 h-11" dashed />}
          onClose={() => setSheet(null)}
          onResend={() => setInviting(sheetInvite.email)}
          onCancelInvite={() => removeInvite(sheetInvite.email)}
        />
      )}

      {inviting != null && (
        <InviteModal
          initialEmail={inviting}
          atLimit={isOtherCoach && myLimit?.trainee_limit != null && myLimit.trainees >= myLimit.trainee_limit}
          onClose={() => {
            setInviting(null)
            setInviteTick((n) => n + 1)
          }}
          t={t}
        />
      )}
    </div>
  )
}

// The one line under a name: the top warning (in the warning colour), else
// what is waiting for review, else how the week is going.
function statusLine(p, today, t) {
  const warn = topWarn(p)
  if (p.removed) return { text: t('roster.removedRow'), warn: false }
  if (warn) return { text: t(`people.flag.${warn.key}`)(warn.n), warn: true, key: warn.key }
  if (p.to_review > 0) return { text: t('roster.toReviewLine')(p.to_review), warn: false }
  if (!p.last_session) return { text: t('people.noSessionsYet'), warn: false }
  const thisWeek = (p.week_counts || []).at(-1) || 0
  const quiet = daysSince(p.last_session, today)
  return { text: [p.planned_per_week ? t('people.weekOfPlan')(thisWeek, p.planned_per_week) : t('people.sessionThisWeek')(thisWeek), t('people.lastSession')(quiet)].join(' · '), warn: false }
}

function SectionHead({ title, n }) {
  return (
    <div className="flex items-baseline justify-between gap-2 px-1">
      <h2 className="eyebrow">{title}</h2>
      <span className="num text-xs text-chalkdim">{n}</span>
    </div>
  )
}

// The coach walkthrough's cards, with the owner's name filled in. Steps
// with a target light that part of this page and are skipped when it isn't
// shown (no limit set, no trainees yet); the rest are plain cards.
export function coachTourSteps(t, ownerName) {
  const owner = ownerName || t('tour.coach.ownerFallback')
  const fill = (key) => {
    const s = t(`tour.coach.${key}`)
    const f = (x) => x.replace(/\{owner\}/g, owner)
    return { eyebrow: f(s.eyebrow), title: f(s.title), body: f(s.body) }
  }
  return [
    { target: 'coach-own', ...fill('own') },
    { target: 'coach-settings', ...fill('settings') },
    { target: 'coach-invite', ...fill('invite') },
    { target: 'coach-places', ...fill('places') },
    { target: 'coach-trainee', ...fill('trainee') },
    fill('setup'),
    fill('routines'),
    fill('remove'),
    fill('owner'),
  ]
}

// The short "what's new" for coaches who had the walkthrough before Coach
// settings and the Tracking card arrived.
export function coachNewSteps(t) {
  const eyebrow = t('tour.coach.newEyebrow')
  const pick = (key) => {
    const s = t(`tour.coach.${key}`)
    return { eyebrow, title: s.title, body: s.body }
  }
  return [{ target: 'coach-settings', ...pick('settings') }, pick('setup')]
}

// Small buttons for the owner's Coaches card (the shared Button, a little
// shorter than the usual 44px); the destructive ones get a soft red fill.
const SMALL = '!min-h-10 !px-3 !text-sm'
const SMALL_DANGER = '!bg-ironsoft'

// Owner only: the independent coaches. Names, emails and how many trainees
// they have, never the trainees themselves.
export function CoachesCard({ onChanged, hideTitle = false }) {
  const { t } = useLanguage()
  const { toast, confirm } = useFeedback()
  const [coaches, setCoaches] = useState(null)
  // The coach whose trainee limit is being edited, and the typed value.
  const [editing, setEditing] = useState(null)

  async function saveLimit(c) {
    const raw = String(editing?.value ?? '').trim()
    const limit = raw === '' ? null : Number(raw)
    if (limit != null && (!Number.isInteger(limit) || limit < 0)) {
      toast(t('people.limitInvalid'), 'error')
      return
    }
    const { error } = await supabase.rpc('set_coach_limit', { p_coach: c.id, p_limit: limit })
    if (error) {
      console.error(error)
      toast(t('people.coachError'), 'error')
      return
    }
    setEditing(null)
    toast(limit == null ? t('people.limitCleared', { name: c.name || c.email }) : t('people.limitSaved', { name: c.name || c.email, n: limit }))
    load()
  }

  async function setRemovedCoach(c, removed) {
    const name = c.name || c.email
    const ok = await confirm(
      removed
        ? { title: t('people.removeAppTitle', { name }), body: t('people.removeAppCoachBody', { name }), confirmLabel: t('people.removeApp'), danger: true }
        : { title: t('people.restoreTitle', { name }), body: t('people.restoreCoachBody', { name }), confirmLabel: t('people.restore') }
    )
    if (!ok) return
    const { error } = await supabase.rpc('set_removed', { p_person: c.id, p_removed: removed })
    if (error) {
      console.error(error)
      toast(t('people.coachError'), 'error')
      return
    }
    toast(t(removed ? 'people.removedApp' : 'people.restored', { name }))
    load()
  }

  async function load() {
    const { data, error } = await supabase.rpc('list_coaches')
    if (error) return console.error(error)
    setCoaches(data || [])
  }
  useEffect(() => {
    load()
  }, [])

  async function setFrozen(c, frozen) {
    const name = c.name || c.email
    const ok = await confirm(
      frozen
        ? { title: t('people.freezeTitle', { name }), body: t('people.freezeBody', { name }), confirmLabel: t('people.freezeCoach'), danger: true }
        : { title: t('people.unfreezeTitle', { name }), body: t('people.unfreezeBody', { name }), confirmLabel: t('people.unfreezeCoach') }
    )
    if (!ok) return
    const { error } = await supabase.rpc('set_coach_frozen', { p_coach: c.id, p_frozen: frozen })
    if (error) {
      console.error(error)
      toast(t('people.coachError'), 'error')
      return
    }
    toast(t(frozen ? 'people.coachFrozen' : 'people.coachUnfrozen', { name }))
    load()
  }

  // Only a coach with no trainees left can stop being a coach.
  async function remove(c) {
    const name = c.name || c.email
    if (!(await confirm({ title: t('people.removeCoachTitle', { name }), body: t('people.removeCoachBody'), confirmLabel: t('people.removeCoach'), danger: true }))) return
    const { error } = await supabase.rpc('set_coach', { p_person: c.id, p_on: false })
    if (error) {
      console.error(error)
      toast(t(/COACH_HAS_TRAINEES/.test(error.message || '') ? 'people.coachHasTrainees' : 'people.coachError'), 'error')
      load()
      return
    }
    toast(t('people.coachRemoved', { name }))
    load()
    onChanged()
  }

  if (coaches == null) return null
  return (
    <Card className="flex flex-col gap-2">
      {!hideTitle && <h2 className="text-lg">{t('people.coachesTitle')}</h2>}
      {coaches.length === 0 && <p className="text-chalkdim text-sm">{t('people.coachesHint')}</p>}
      {coaches.map((c) => (
        <div key={c.id} className="flex flex-col gap-1 py-2 border-t border-line first-of-type:border-t-0">
          <div className="flex items-center gap-2 min-w-0">
            <p className="truncate min-w-0">{c.name || c.email}</p>
            {c.frozen && <Badge>{t('people.frozenBadge')}</Badge>}
            {c.removed && <Badge>{t('people.removedBadge')}</Badge>}
          </div>
          {c.name && <p className="text-xs text-chalkdim truncate">{c.email}</p>}
          <p className="text-xs text-chalkdim num">
            {c.trainee_limit != null ? t('people.coachTraineesOf')(c.trainees || 0, c.trainee_limit) : t('people.coachTrainees')(c.trainees || 0)}
          </p>
          {editing?.id === c.id ? (
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <input
                type="number"
                min="0"
                inputMode="numeric"
                className="w-28"
                value={editing.value}
                placeholder={t('people.limitNone')}
                aria-label={t('people.limitLabel')}
                onChange={(e) => setEditing({ id: c.id, value: e.target.value })}
              />
              <Button variant="brass" onClick={() => saveLimit(c)} className={SMALL}>{t('people.limitSave')}</Button>
              <Button variant="ghost" onClick={() => setEditing(null)} className={SMALL}>{t('people.limitCancel')}</Button>
            </div>
          ) : (
            <div className="flex gap-2 flex-wrap mt-1.5">
              {!c.removed && (
                <Button variant="ghost" onClick={() => setEditing({ id: c.id, value: c.trainee_limit ?? '' })} className={SMALL}>
                  {t('people.limitButton')}
                </Button>
              )}
              {c.frozen ? (
                <Button variant="ghost" onClick={() => setFrozen(c, false)} className={SMALL}>
                  {t('people.unfreezeCoach')}
                </Button>
              ) : (
                c.trainees > 0 && (
                  <Button variant="danger" onClick={() => setFrozen(c, true)} className={`${SMALL} ${SMALL_DANGER}`}>
                    {t('people.freezeCoach')}
                  </Button>
                )
              )}
              <Button variant={c.removed ? 'ghost' : 'danger'} onClick={() => setRemovedCoach(c, !c.removed)} className={`${SMALL} ${c.removed ? '' : SMALL_DANGER}`}>
                {c.removed ? t('people.restore') : t('people.removeApp')}
              </Button>
              {!c.trainees && (
                <Button variant="danger" onClick={() => remove(c)} className={`${SMALL} ${SMALL_DANGER}`}>
                  {t('people.removeCoach')}
                </Button>
              )}
            </div>
          )}
        </div>
      ))}
    </Card>
  )
}

function Kpi({ value, label, warn }) {
  return (
    <div className="px-2 text-center min-w-0">
      <div className={`num text-2xl lg:text-3xl leading-none ${warn ? 'text-accent' : 'text-chalk'}`}>{value}</div>
      <div className="text-[11px] lg:text-xs text-chalkdim leading-tight mt-1.5">{label}</div>
    </div>
  )
}

function Avatar({ name, size = 'w-10 h-10', dashed }) {
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return <span aria-hidden="true" className={`${size} rounded-full ${dashed ? 'border border-dashed border-chalkdim/50 text-chalkdim' : 'bg-surface2 text-chalk'} text-sm font-semibold flex items-center justify-center shrink-0`}>{initials}</span>
}

// Eight weeks of sessions as tiny bars, this week last. The plan, when there
// is one, sets the full height so a short week reads as short.
function WeekBars({ counts = [], planned, className = 'h-7' }) {
  const top = Math.max(planned || 0, ...counts, 1)
  return (
    <div className={`flex items-end gap-[3px] ${className}`} aria-hidden="true">
      {counts.map((n, i) => (
        <span
          key={i}
          className={`w-[5px] rounded-sm ${i === counts.length - 1 ? 'bg-accent' : planned && n >= planned ? 'bg-chalk/70' : 'bg-chalkdim/40'}`}
          style={{ height: `${Math.max(n ? 18 : 6, (n / top) * 100)}%` }}
        />
      ))}
    </div>
  )
}

const FLAG_TONES = {
  warn: 'bg-accentsoft text-accent',
  accent: 'bg-surface2 text-chalk',
  good: 'bg-good/10 text-good',
  muted: 'bg-surface2 text-chalkdim',
}

export function FlagChips({ flags, t, wrap = false }) {
  if (!flags.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {flags.map((f) => (
        <span key={f.key} className={`text-[11px] rounded-full px-2 py-0.5 font-medium ${wrap ? 'leading-snug' : 'whitespace-nowrap'} ${FLAG_TONES[f.tone]}`}>
          {t(`people.flag.${f.key}`)(f.n)}
        </span>
      ))}
    </div>
  )
}

// A small filled star beside a starred trainee's name.
function PriorityStar({ p, t }) {
  return p.priority ? <Star size={13} className="shrink-0 text-accent fill-current" aria-label={t('people.priorityBadge')} /> : null
}

// Plan kept over the last four weeks as a ring, with the number inside.
function Ring({ pct }) {
  const r = 18
  const c = 2 * Math.PI * r
  const low = pct < 60
  return (
    <span className="relative w-11 h-11 shrink-0" dir="ltr" aria-hidden="true">
      <svg width="44" height="44" className="-rotate-90">
        <circle cx="22" cy="22" r={r} strokeWidth="4" fill="none" className="stroke-surface2" />
        {pct > 0 && <circle cx="22" cy="22" r={r} strokeWidth="4" fill="none" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} className={low ? 'stroke-accent' : 'stroke-good'} />}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center num text-xs font-semibold">{pct}</span>
    </span>
  )
}

// One trainee on a phone. The body is a link to their page; the buttons
// beside it are siblings of that link, never inside it, so tapping one does
// not open the page.
function RosterRow({ p, today, t, messagesOn, onMore, removed, tourAnchor }) {
  const name = p.full_name || p.email
  const st = statusLine(p, today, t)
  const kind = removed ? 'removed' : p.score > 0 ? 'needs' : p.to_review > 0 ? 'review' : 'onTrack'
  const act = st.key ? ACTION_BY_FLAG[st.key] : null
  const first = (p.full_name || '').trim().split(/\s+/)[0]
  const draft = act ? t(`roster.draft.${act}`)(first) : ''
  const btn = 'press shrink-0 inline-flex items-center justify-center rounded-full px-3 min-[380px]:px-4 min-h-10 text-sm font-semibold whitespace-nowrap'
  return (
    <li data-tour={tourAnchor ? 'coach-trainee' : undefined} data-row={p.id} className="flex items-center gap-2 ps-3.5 pe-1.5">
      <Link to={`/people/${p.id}`} className="press-row flex items-center gap-2.5 min-[380px]:gap-3 min-w-0 flex-1 py-3 -ms-1 ps-1 rounded-[12px]">
        {p.adh != null ? <Ring pct={p.adh} /> : <Avatar name={name} size="w-11 h-11" />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <PriorityStar p={p} t={t} />
            <p className="font-medium leading-tight truncate min-w-0">{name}</p>
            {p.is_coach && <Badge>{t('people.coachBadge')}</Badge>}
            {p.removed && <Badge>{t('people.removedBadge')}</Badge>}
            {p.unread > 0 && <UnreadBadge n={p.unread} t={t} />}
          </div>
          <p className={`text-[13px] leading-snug mt-0.5 ${st.warn ? 'text-accent' : 'text-chalkdim'} num`}>{st.text}</p>
        </div>
      </Link>
      {kind === 'needs' && act && (messagesOn ? (
        <Link to={`/people/${p.id}?tab=messages&draft=${encodeURIComponent(draft)}`} className={`${btn} bg-accent text-onaccent`}>
          {t(`roster.${act}`)}
        </Link>
      ) : (
        <Link to={`/people/${p.id}`} className={`${btn} bg-surface2 text-chalk`}>{t('roster.open')}</Link>
      ))}
      {kind === 'review' && (
        <Link to={`/people/${p.id}?tab=overview`} className={`${btn} bg-surface2 text-chalk`}>{t('roster.review')}</Link>
      )}
      {kind === 'onTrack' && <WeekBars counts={p.week_counts} planned={p.planned_per_week} className="h-7 shrink-0 me-1" />}
      {!removed && (
        <button type="button" onClick={onMore} aria-label={t('roster.moreAria')(name)} aria-haspopup="dialog" className="press shrink-0 w-10 h-11 rounded-full text-chalkdim hover:text-chalk flex items-center justify-center">
          <MoreHorizontal size={20} />
        </button>
      )}
    </li>
  )
}

// A person invited by email who has not signed up yet. The table keeps only
// the email, so that is what the row shows.
function InviteRow({ invite, today, t, onResend, onMore }) {
  const days = daysSince(toLocalISODate(new Date(invite.created_at)), today)
  return (
    <li className="flex items-center gap-2 ps-3.5 pe-1.5 py-3" data-invite={invite.email}>
      <Avatar name={invite.email} size="w-11 h-11" dashed />
      <div className="min-w-0 flex-1">
        <p className="font-medium leading-tight break-words" dir="ltr">{invite.email.split('@')[0]}<wbr />@{invite.email.split('@').slice(1).join('@')}</p>
        <p className="text-[13px] leading-snug mt-0.5 text-chalkdim">{t('roster.invitedAgo')(days)}</p>
      </div>
      <button type="button" onClick={onResend} className="press shrink-0 inline-flex items-center justify-center rounded-full px-4 min-h-10 text-sm font-semibold bg-surface2 text-chalk whitespace-nowrap">
        {t('roster.resend')}
      </button>
      <button type="button" onClick={onMore} aria-label={t('roster.moreAria')(invite.email)} aria-haspopup="dialog" className="press shrink-0 w-10 h-11 rounded-full text-chalkdim hover:text-chalk flex items-center justify-center">
        <MoreHorizontal size={20} />
      </button>
    </li>
  )
}

function UnreadBadge({ n, t }) {
  return (
    <span role="img" aria-label={t('messages.unreadLabel')(n)} title={t('messages.unreadLabel')(n)} className="shrink-0 inline-flex items-center gap-1 text-[11px] rounded-full px-1.5 py-0.5 font-medium bg-accent text-onaccent num">
      <MessageSquare size={11} aria-hidden="true" /> {n}
    </span>
  )
}

function InviteModal({ onClose, t, initialEmail = '', atLimit = false }) {
  useScrollLock(true)
  const { toast } = useFeedback()
  const { profile } = useAdmin()
  const [coachSettings] = useCoachSettings(profile?.id)
  const ownText = coachSettings?.settings.invite_text?.trim()
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const [name, setName] = useState('')
  const [email, setEmail] = useState(initialEmail)
  // Hebrew unless the coach switches it: the link opens the app in this language.
  const [inviteLang, setInviteLang] = useState('he')
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedMessage, setCopiedMessage] = useState(false)
  // What the server said when it refused (shown here, not as a toast over
  // the Done button): 'limit' blocks the buttons, 'other' clears on a new email.
  const [refused, setRefused] = useState(null)
  const blocked = atLimit || refused === 'limit'
  // Set when the email is not valid or the invite could not be recorded.
  const [inviteError, setInviteError] = useState(null)
  const busy = useRef(false)
  const notice = blocked ? t('people.limitReached') : refused === 'other' ? t('people.invitedByOther') : inviteError ? t(inviteError) : null

  const link = (() => {
    const base = window.location.origin + window.location.pathname
    const params = new URLSearchParams()
    if (name) params.set('invite_name', name)
    if (email) params.set('invite_email', email)
    params.set('invite_lang', inviteLang)
    const query = params.toString()
    return `${base}${query ? `?${query}` : ''}#/`
  })()

  // The coach's own wording (Coach settings) when they wrote one.
  const baseMessage = ownText
    ? (/\{link\}/.test(ownText) ? ownText : `${ownText}\n${'{link}'}`).replace(/\{name\}/g, () => name).replace(/\{link\}/g, () => link)
    : translations[inviteLang].people.inviteMessage(name, link)
  // Short how-to for saving the app to the home screen, after the link.
  const message = `${baseMessage}\n\n${translations[inviteLang].people.inviteHomeScreen}`

  // Records the invite first. Another coach's live invite for this email
  // stops here, since signing up would land them with that coach. Any other
  // failure also stops here: signing up is by invitation, so a link without a
  // recorded invite would not work.
  async function invite() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setInviteError('people.badEmail')
      return false
    }
    try {
      await recordInvite(email)
      return true
    } catch (err) {
      console.error(err)
      if (String(err?.message || '').includes('INVITED_BY_OTHER_COACH')) {
        setRefused('other')
        return false
      }
      if (String(err?.message || '').includes('COACH_LIMIT_REACHED')) {
        setRefused('limit')
        return false
      }
      setInviteError('people.inviteFailed')
      return false
    }
  }

  async function copy(text, setCopied) {
    if (blocked || busy.current) return
    busy.current = true
    setRefused(null)
    setInviteError(null)
    try {
      if (!(await invite())) return
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      console.error(err)
      toast(t('people.copyFailed'), 'error')
    } finally {
      busy.current = false
    }
  }

  // The phone's share sheet goes straight to WhatsApp and friends, with no
  // copy-and-paste step. Only offered where the browser supports it.
  const canShare = typeof navigator !== 'undefined' && !!navigator.share
  async function share() {
    if (blocked || busy.current) return
    busy.current = true
    setRefused(null)
    setInviteError(null)
    try {
      if (!(await invite())) return
      await navigator.share({ text: message })
    } catch (err) {
      // Closing the sheet is not an error worth a message.
      if (err?.name !== 'AbortError') {
        console.error(err)
        toast(t('people.copyFailed'), 'error')
      }
    } finally {
      busy.current = false
    }
  }

  // Resending to an address that was already invited needs no name: the
  // link and message work with the email alone.
  const ready = email.trim() && (initialEmail || name.trim())

  return (
    <div role="dialog" aria-modal="true" aria-label={t('people.inviteModalTitle')} className="fixed inset-0 bg-veil/80 backdrop-blur-sm z-30 flex items-center justify-center p-4" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))', paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }} onClick={onClose}>
      <div className="card p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-2xl mb-1">{t('people.inviteModalTitle')}</h2>
        <p className="text-chalkdim text-sm mb-4">{t('people.inviteModalSubtitle')}</p>
        {notice && (
          <p role="alert" className="flex items-start gap-2 rounded-[12px] bg-ironsoft text-irontext text-sm px-3 py-2.5 mb-4">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span>{notice}</span>
          </p>
        )}

        <div className="flex flex-col gap-4">
          <Field label={t('people.theirName')}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('people.namePlaceholder')} autoFocus />
          </Field>
          <Field label={t('people.theirEmail')}>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setInviteError(null); if (refused === 'other') setRefused(null) }}
              placeholder={t('people.emailPlaceholder')}
            />
          </Field>

          <Field label={t('people.theirLanguage')}>
            <div className="flex gap-2" role="group" aria-label={t('people.theirLanguage')}>
              {[['he', 'עברית'], ['en', 'English']].map(([code, label]) => (
                <Button key={code} type="button" variant={inviteLang === code ? 'brass' : 'ghost'} aria-pressed={inviteLang === code} onClick={() => setInviteLang(code)}>
                  {label}
                </Button>
              ))}
            </div>
          </Field>

          {ready && (
            <div className="flex flex-col gap-2 pt-2 border-t border-line">
              {canShare && (
                <Button variant="brass" onClick={share} disabled={blocked}>
                  <Share size={15} /> {t('people.shareInvite')}
                </Button>
              )}
              <Button variant="ghost" onClick={() => copy(link, setCopiedLink)} disabled={blocked}>
                {copiedLink ? <Check size={15} /> : <Copy size={15} />} {copiedLink ? t('people.linkCopied') : t('people.copyInviteLink')}
              </Button>
              <Button variant={canShare ? 'ghost' : 'brass'} onClick={() => copy(message, setCopiedMessage)} disabled={blocked}>
                {copiedMessage ? <Check size={15} /> : <Copy size={15} />}
                {copiedMessage ? t('people.messageCopied') : t('people.copyReadyMessage')}
              </Button>
            </div>
          )}
        </div>

        <div className="flex justify-end mt-4 pt-4 border-t border-line">
          <Button variant="ghost" onClick={onClose}>
            {t('common.done')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// The desktop roster: one row per trainee with the numbers a coach scans
// across the whole team. Column headers sort; a row opens the coach page.
const COLUMNS = [
  { key: 'name', sort: (p) => (p.full_name || p.email || '').toLowerCase() },
  { key: 'flags', sort: (p) => p.score * 10 + (p.to_review || 0) },
  { key: 'week', sort: (p) => ((p.week_counts || []).at(-1) || 0) / (p.planned_per_week || 1) },
  { key: 'adherence', sort: (p) => p.adh ?? -1 },
  { key: 'trend' },
  { key: 'last', sort: (p) => p.last_session || '' },
  { key: 'weight', sort: (p) => (p.weight_change == null ? Infinity : Number(p.weight_change)) },
  { key: 'food', sort: (p) => (p.nutrition_enabled ? p.food_days_7 || 0 : -1) },
  { key: 'prs', sort: (p) => p.prs_30d || 0 },
  { key: 'more' },
]

// The pinned trainee column needs its own solid background to cover what
// scrolls under it.
const STICKY = 'sticky start-0 z-[1] bg-surface'

function RosterTable({ rows, today, t, onMore }) {
  const navigate = useNavigate()
  const [sort, setSort] = useState(null)
  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = COLUMNS.find((c) => c.key === sort.key)
    return [...rows].sort((a, b) => {
      if (a.priority !== b.priority) return a.priority ? -1 : 1
      const x = col.sort(a), y = col.sort(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
    })
  }, [rows, sort])

  function toggle(key) {
    setSort((s) => (s?.key === key ? (s.dir === 1 ? { key, dir: -1 } : null) : { key, dir: key === 'name' ? 1 : -1 }))
  }

  return (
    // The trainee column stays pinned while the rest scrolls sideways on a
    // narrow window; the scrollbar is the app's thin dark one.
    <div className="hidden lg:block card overflow-x-auto scrollbar-thin">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-start text-xs text-chalkdim border-b border-line">
            {COLUMNS.map((c) => (
              <th key={c.key} scope="col" className={`font-medium text-start px-3 py-3 first:ps-5 whitespace-nowrap ${c.key === 'name' ? STICKY : ''}`}>
                {c.sort ? (
                  <button onClick={() => toggle(c.key)} className="inline-flex items-center gap-1 hover:text-chalk">
                    {t(`people.col.${c.key}`)}
                    {sort?.key === c.key && (sort.dir === 1 ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
                  </button>
                ) : c.key === 'more' ? (
                  <span className="sr-only">{t('roster.moreHead')}</span>
                ) : (
                  t(`people.col.${c.key}`)
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((p) => {
            const thisWeek = (p.week_counts || []).at(-1) || 0
            const quiet = daysSince(p.last_session, today)
            const dot = p.score > 0 ? 'bg-accent' : thisWeek > 0 ? 'bg-good' : p.last_session ? 'bg-chalkdim' : 'bg-chalkdim/40'
            const change = p.weight_change != null ? Number(p.weight_change) : null
            return (
              <tr
                key={p.id}
                onClick={() => navigate(`/people/${p.id}`)}
                className="group border-b border-line last:border-0 hover:bg-surface2/60 cursor-pointer align-middle"
              >
                <td className={`px-3 py-3 ps-5 max-w-[220px] ${STICKY} group-hover:bg-rowhover`}>
                  <Link to={`/people/${p.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 min-w-0 text-chalk">
                        <PriorityStar p={p} t={t} />
                        <span className="truncate">{p.full_name || p.email}</span>
                        {p.removed && <Badge>{t('people.removedBadge')}</Badge>}
                      </span>
                      {p.pinned_note && <span className="block truncate text-xs text-chalkdim">{p.pinned_note}</span>}
                    </span>
                    {p.unread > 0 && <UnreadBadge n={p.unread} t={t} />}
                  </Link>
                </td>
                <td className="px-3 py-3 min-w-[150px] max-w-[210px]">
                  <FlagChips flags={p.flags.filter((f) => f.key !== 'pr')} t={t} wrap />
                </td>
                <td className="px-3 py-3 num whitespace-nowrap">
                  {p.planned_per_week ? (
                    <span className={thisWeek >= p.planned_per_week ? 'text-good' : 'text-chalk'}>
                      {thisWeek}<span className="text-chalkdim">/{p.planned_per_week}</span>
                    </span>
                  ) : (
                    <span className="text-chalk">{thisWeek}</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  {p.adh != null ? (
                    <div className="flex items-center gap-2 min-w-[90px]">
                      <div className="h-1.5 flex-1 rounded-full bg-surface2 overflow-hidden">
                        <div className={`h-full rounded-full ${p.adh < 60 ? 'bg-accent' : 'bg-chalkdim'}`} style={{ width: `${p.adh}%` }} />
                      </div>
                      <span className={`num text-xs w-9 text-end ${p.adh < 60 ? 'text-accent' : 'text-chalk'}`}>{p.adh}%</span>
                    </div>
                  ) : (
                    <span className="text-chalkdim text-xs">{t('people.noPlanShort')}</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  <WeekBars counts={p.week_counts} planned={p.planned_per_week} className="h-6" />
                </td>
                <td className={`px-3 py-3 num whitespace-nowrap text-xs ${p.flags.some((f) => f.key === 'quiet') ? 'text-accent' : 'text-chalkdim'}`}>
                  {p.last_session ? t('person.daysAgoShort')(quiet) : '—'}
                </td>
                <td className="px-3 py-3 num whitespace-nowrap text-xs">
                  {p.last_weight != null ? (
                    <span dir="ltr">
                      <span className="text-chalk">{Number(p.last_weight)}{p.weight_unit}</span>
                      {change != null && change !== 0 && (
                        <span className="text-chalkdim"> {'⁦'}{change > 0 ? '+' : ''}{Math.round(change * 10) / 10}{'⁩'}</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-chalkdim">—</span>
                  )}
                </td>
                <td className="px-3 py-3 num whitespace-nowrap text-xs">
                  {p.nutrition_enabled ? (
                    <span dir="ltr" className={(p.food_days_7 || 0) < 3 ? 'text-accent' : 'text-chalk'}>
                      {p.food_days_7 || 0}/7
                      {p.kcal_avg_7 != null && p.kcal_target ? (
                        <span className="text-chalkdim"> · {Math.round((p.kcal_avg_7 / p.kcal_target) * 100)}%</span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-chalkdim">—</span>
                  )}
                </td>
                <td className="px-3 py-3 num text-xs text-chalk">{p.prs_30d || <span className="text-chalkdim">—</span>}</td>
                <td className="px-2 py-1 pe-4 w-12">
                  {!p.removed && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onMore(p)
                      }}
                      aria-label={t('roster.moreAria')(p.full_name || p.email)}
                      aria-haspopup="dialog"
                      className="press w-10 h-10 rounded-full text-chalkdim hover:text-chalk flex items-center justify-center"
                    >
                      <MoreHorizontal size={18} />
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// Check-ins coming up and the week's records across the team.
function SidePanel({ trainees, prs, today, t }) {
  const { lang } = useLanguage()
  const checkins = trainees
    .filter((p) => p.next_checkin)
    .sort((a, b) => a.next_checkin.localeCompare(b.next_checkin))
    .slice(0, 5)
  const nameOf = Object.fromEntries(trainees.map((p) => [p.id, p.full_name || p.email]))
  const day = (iso) => fmtDate(lang, new Date(iso), { month: 'short', day: 'numeric' })

  if (checkins.length === 0 && prs.length === 0) return null
  return (
    <aside data-panel="">
    <Card className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
      {checkins.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base text-chalk inline-flex items-center gap-2">
            <CalendarCheck size={16} className="text-chalkdim" /> {t('people.panelCheckins')}
          </h2>
          <ul className="divide-y divide-surface2">
            {checkins.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 text-sm py-2">
                <Link to={`/people/${p.id}`} className="truncate hover:opacity-80">{p.full_name || p.email}</Link>
                <span className={`num text-xs shrink-0 ${p.next_checkin <= today ? 'text-accent' : 'text-chalkdim'}`}>
                  {day(p.next_checkin + 'T00:00:00')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {prs.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base text-chalk inline-flex items-center gap-2">
            <Trophy size={16} className="text-chalkdim" /> {t('people.panelPrs')}
          </h2>
          <ul className="divide-y divide-surface2">
            {prs.slice(0, 6).map((r, i) => (
              <li key={i} className="py-2 min-w-0">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <Link to={`/people/${r.trainee_id}`} className="truncate hover:opacity-80">{nameOf[r.trainee_id] || '—'}</Link>
                  <span className="num text-xs text-chalkdim shrink-0">{day(r.sent_at)}</span>
                </div>
                <p className="text-xs text-chalkdim truncate">{r.detail}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Card>
    </aside>
  )
}

export const PeopleNavIcon = Users

