import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import CoachTabs from './CoachTabs.jsx'
import { Settings, Users, UserPlus, Copy, Check, Share, AlertTriangle, Search, Pin, Trophy, CalendarCheck, ChevronUp, ChevronDown, MessageSquare, Pencil, Star, Layers } from 'lucide-react'
import { ForwardChevron } from './DirectionalIcon.jsx'
import { toLocalISODate, fmtDate } from '../lib/dates.js'
import { supabase } from '../supabase.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { Card, Badge, EmptyState, Button, Field, LoadError } from './ui.jsx'
import { InfoTip } from './InfoTip.jsx'
import { PeopleSkeleton } from './Skeletons.jsx'
import CoachTasks from './CoachTasks.jsx'
import { useCoachSettings, saveCoachSettings } from '../lib/coachSettings.js'
import Tour, { useFirstTour, tourSeen, markTourSeen, COACH_NEW_TOUR } from './Tour.jsx'
import { useScrollLock } from '../lib/scrollLock.js'
import { useMessagesState, useMessagesAvailable } from '../lib/messages.js'
import { translations } from '../i18n/translations.js'
import { fetchRoster, fetchRecentPrs, rosterFlags, attentionScore, adherence, daysSince, recordInvite, fetchMyCoachLimit, fetchOwnerName } from '../lib/coach.js'

// The coach's roster: who needs attention first, how each trainee is doing
// against their plan, and what is waiting for review. Tapping a trainee opens
// their coach page (PersonDetail).
export default function People() {
  const { user } = useAuth()
  const { setActingAs, isOwner, isCoach, profile } = useAdmin()
  const [coachSettings] = useCoachSettings(isCoach ? profile?.id : null)
  const behindPct = coachSettings?.settings.behind_pct ?? 60
  const tasksOff = coachSettings?.settings.tasks_off || []
  const { t } = useLanguage()
  const { toast } = useFeedback()
  // Per-trainee settings, kept per coach in coach_settings (Edit trainees):
  // - attention_off: their warning flags, Deal with first and automatic To do
  //   items are hidden; sessions to review still show.
  // - priority: starred, and shown first in every view and in Deal with first.
  const attentionAvailable = !!coachSettings?.attentionAvailable
  const [local, setLocal] = useState({})
  const offIds = useMemo(() => new Set(local.attention_off ?? coachSettings?.settings.attention_off ?? []), [local, coachSettings])
  const priorityIds = useMemo(() => new Set(local.priority ?? coachSettings?.settings.priority ?? []), [local, coachSettings])
  const [editing, setEditing] = useState(false)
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
  const [inviting, setInviting] = useState(false)
  const [query, setQuery] = useState('')
  const [view, setView] = useState('all')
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

  const totals = useMemo(
    () => ({
      attention: trainees.filter((p) => p.score > 0).length,
      review: trainees.reduce((n, p) => n + (p.to_review || 0), 0),
      prs: trainees.reduce((n, p) => n + (p.prs_7d || 0), 0),
      active: trainees.filter((p) => (p.week_counts || []).at(-1) > 0).length,
      adherence: (() => {
        const planned = trainees.filter((p) => p.adh != null)
        return planned.length ? Math.round(planned.reduce((a, p) => a + p.adh, 0) / planned.length) : null
      })(),
      sessions: trainees.reduce((n, p) => n + ((p.week_counts || []).at(-1) || 0), 0),
    }),
    [trainees],
  )

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = trainees.filter((p) => !q || `${p.full_name || ''} ${p.email || ''}`.toLowerCase().includes(q))
    if (view === 'review') list = list.filter((p) => p.to_review > 0)
    // While editing, a trainee you just switched off must stay in the list so the switch can be undone.
    if (view === 'attention' && !editing) list = list.filter((p) => p.score > 0)
    const name = (p) => (p.full_name || p.email || '').toLowerCase()
    return [...list].sort((a, b) => {
      // Priority trainees come first in every view.
      if (a.priority !== b.priority) return a.priority ? -1 : 1
      if (view === 'recent') return (b.last_session || '').localeCompare(a.last_session || '') || name(a).localeCompare(name(b))
      if (view === 'all' || view === 'attention' || view === 'review') return b.score - a.score || (b.to_review || 0) - (a.to_review || 0) || name(a).localeCompare(name(b))
      return name(a).localeCompare(name(b))
    })
  }, [trainees, query, view, editing])

  // Today: everyone who needs a word, the most urgent first.
  const queue = useMemo(
    () =>
      trainees
        .filter((p) => p.score > 0 || p.to_review > 0)
        .sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0) || b.score - a.score || (b.to_review || 0) - (a.to_review || 0)),
    [trainees],
  )
  const tab = new URLSearchParams(useLocation().search).get('tab') === 'clients' ? 'clients' : 'today'
  const viewCounts = {
    all: trainees.length,
    attention: totals.attention,
    review: trainees.filter((p) => p.to_review > 0).length,
    recent: trainees.filter((p) => p.last_session).length,
  }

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

  const views = [
    ['all', t('coachTabs.viewAll')],
    ['attention', t('people.viewAttention')],
    ['review', t('people.viewReview')],
    ['recent', t('people.viewRecent')],
    ['name', t('people.viewName')],
  ]

  return (
    <div className="flex flex-col gap-5">
      {tourOpen && <Tour steps={tourSteps} onClose={closeTour} />}
      {newOpen && !tourOpen && <Tour steps={coachNewSteps(t)} onClose={closeNew} />}
      <div className="flex items-end justify-between gap-3">
        <div data-tour="coach-own" className="min-w-0">
          <div className="eyebrow mb-1">{t(isOwner ? 'people.admin' : 'people.coachBadge')}</div>
          <h1 className="text-3xl">{t('people.title')}</h1>
          {myLimit?.trainee_limit != null && (
            <p data-tour="coach-places" className="text-chalkdim text-sm mt-1 num">{t('people.myLimit')(myLimit.trainees, myLimit.trainee_limit)}</p>
          )}
        </div>
        <span data-tour="coach-invite" className="contents">
          <Button variant="brass" onClick={() => setInviting(true)} className="shrink-0">
            <UserPlus size={16} /> {t('people.inviteSomeone')}
          </Button>
        </span>
      </div>

      <CoachTabs active={tab} />

      {isOwner && (
        <Link to="/reports" className="text-chalkdim text-sm hover:text-brass w-fit inline-flex items-center min-h-[44px]">
          {t('reports.link')}
        </Link>
      )}

      {loadError && !rows.length && <LoadError onRetry={() => setReload((r) => r + 1)} />}

      {loading && !rows.length && !loadError && <PeopleSkeleton tab={tab} />}

      {!loading && !loadError && trainees.length === 0 && (
        isOwner ? (
          <EmptyState title={t('people.emptyTitle')} body={t('people.emptyBody')} />
        ) : (
          <EmptyState
            title={t('people.emptyCoachTitle')}
            body={t('people.emptyCoachBody')}
            action={
              <Button variant="brass" onClick={() => setInviting(true)}>
                <UserPlus size={16} /> {t('people.inviteSomeone')}
              </Button>
            }
          />
        )
      )}

      {trainees.length > 0 && tab === 'today' && (
        <>
          <div className="card grid grid-cols-4 divide-x rtl:divide-x-reverse divide-line py-4">
            <Kpi value={`${totals.active}/${trainees.length}`} label={t('people.tileActive')} />
            <Kpi value={totals.adherence != null ? `${totals.adherence}%` : '—'} label={t('people.tileAdherence')} />
            <Kpi value={totals.review} label={t('people.tileReview')} warn={totals.review > 0} />
            <Kpi value={totals.prs} label={t('people.tilePrs')} />
          </div>

          <section className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2 px-0.5">
              <h2 className="text-base text-chalk">{t('coachTabs.queueTitle')}</h2>
              {queue.length > 0 && <span className="text-xs text-chalkdim">{t('coachTabs.queueCount')(queue.length)}</span>}
            </div>
            {queue.length === 0 ? (
              <p data-tour="coach-trainee" className="card p-4 text-sm text-chalkdim">{t('coachTabs.allClear')}</p>
            ) : (
              <div className="grid lg:grid-cols-2 gap-3">
                {queue.map((p, i) => (
                  <QueueCard key={p.id} p={p} t={t} first={i === 0} messagesOn={messagesOn} />
                ))}
              </div>
            )}
          </section>

          <CoachTasks trainees={trainees} today={today} attentionOff={offIds} />
          <SidePanel trainees={trainees} prs={recentPrs} today={today} t={t} />
        </>
      )}

      {trainees.length > 0 && tab === 'clients' && (
        <>
          <div className="flex flex-col gap-2">
            {trainees.length > 5 && (
              <label className="relative block">
                <Search size={15} className="absolute top-1/2 -translate-y-1/2 start-3 text-chalkdim pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('people.searchPlaceholder')}
                  className="w-full ps-9"
                  aria-label={t('people.searchPlaceholder')}
                />
              </label>
            )}
            <div className="flex items-center gap-2">
              <ScrollFade className="flex gap-1.5 overflow-x-auto overflow-y-hidden scrollbar-thin -mx-1 px-1">
                {views.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                    className={`press shrink-0 rounded-full px-3 min-h-9 text-xs font-medium ${
                      view === key ? 'bg-chalk text-ink' : 'bg-surface2 text-chalkdim'
                    }`}
                  >
                    {label}
                    {(key === 'all' || key === 'attention' || key === 'review') && <span className="num ms-1.5 opacity-70">{viewCounts[key]}</span>}
                  </button>
                ))}
              </ScrollFade>
              <button
                type="button"
                data-shot="edit-attention"
                aria-pressed={editing}
                aria-label={editing ? t('people.attentionDone') : t('people.attentionEdit')}
                title={editing ? t('people.attentionDone') : t('people.attentionEdit')}
                onClick={() => setEditing((e) => !e)}
                className={`press shrink-0 rounded-full min-w-9 px-0 sm:px-3 min-h-9 text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                  editing ? 'bg-chalk text-ink' : 'bg-surface2 text-chalkdim'
                }`}
              >
                {editing ? <Check size={14} /> : <Pencil size={14} />}
                <span className="hidden sm:inline">{editing ? t('people.attentionDone') : t('people.attentionEdit')}</span>
              </button>
            </div>
            {editing && (
              <p className="text-xs text-chalkdim">
                {attentionAvailable ? t('people.attentionHint') : t('people.attentionNotReady')}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 lg:hidden">
            {shown.map((p, i) => (
              <span key={p.id} data-tour={i === 0 ? 'coach-trainee' : undefined} className="contents">
                <TraineeRow p={p} today={today} t={t} editing={editing} canEdit={attentionAvailable} onToggle={toggleAttention} onPriority={togglePriority} />
              </span>
            ))}
          </div>
          {shown.length > 0 && (
            <span data-tour="coach-trainee" className="contents">
              <RosterTable rows={shown} today={today} t={t} editing={editing} canEdit={attentionAvailable} onToggle={toggleAttention} onPriority={togglePriority} />
            </span>
          )}
          {shown.length === 0 && (
            <p className="text-chalkdim text-sm text-center py-6">{view === 'review' && !query ? t('people.nothingToReview') : t('people.noMatches')}</p>
          )}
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

      {inviting && <InviteModal onClose={() => setInviting(false)} t={t} atLimit={isOtherCoach && myLimit?.trainee_limit != null && myLimit.trainees >= myLimit.trainee_limit} />}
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

// A row that scrolls sideways: a soft fade, from clear to the page colour,
// on the edge(s) with more behind them. Shown only when the row really
// overflows; works the same in right-to-left (the fades follow the text
// direction).
function ScrollFade({ className = '', children }) {
  const ref = useRef(null)
  const [edge, setEdge] = useState({ start: false, end: false })
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      const pos = Math.abs(el.scrollLeft)
      const next = { start: max > 2 && pos > 2, end: max > 2 && pos < max - 2 }
      setEdge((e) => (e.start === next.start && e.end === next.end ? e : next))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    if (ro) {
      ro.observe(el)
      ;[...el.children].forEach((c) => ro.observe(c))
    }
    return () => {
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      ro?.disconnect()
    }
  })
  const fade = 'pointer-events-none absolute inset-y-0 w-10 transition-opacity motion-reduce:transition-none'
  return (
    <div className="relative min-w-0 flex-1">
      <div ref={ref} className={className}>
        {children}
      </div>
      <span aria-hidden="true" className={`${fade} start-0 bg-gradient-to-l rtl:bg-gradient-to-r from-ink/0 to-ink ${edge.start ? 'opacity-100' : 'opacity-0'}`} />
      <span aria-hidden="true" className={`${fade} end-0 bg-gradient-to-r rtl:bg-gradient-to-l from-ink/0 to-ink ${edge.end ? 'opacity-100' : 'opacity-0'}`} />
    </div>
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

function Avatar({ name, size = 'w-10 h-10' }) {
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return <span aria-hidden="true" className={`${size} rounded-full bg-surface2 text-chalk text-sm font-semibold flex items-center justify-center shrink-0`}>{initials}</span>
}

// One person who needs a word: why, and the next step one tap away.
function QueueCard({ p, t, first, messagesOn }) {
  const name = p.full_name || p.email
  const reasons = p.flags.filter((f) => f.tone === 'warn' || f.key === 'review')
  const hasWarn = reasons.some((f) => f.tone === 'warn')
  return (
    <div data-tour={first ? 'coach-trainee' : undefined} className="card p-4 flex flex-col gap-3">
      <Link to={`/people/${p.id}`} className="flex items-center gap-3 min-w-0">
        <Avatar name={name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <PriorityStar p={p} t={t} />
            <p className="font-medium truncate">{name}</p>
            {p.unread > 0 && <UnreadBadge n={p.unread} t={t} />}
          </div>
          <ul className="mt-1 flex flex-col gap-0.5">
            {reasons.slice(0, 3).map((f) => (
              <li key={f.key} className="flex items-start gap-1.5 text-[13px] text-chalkdim leading-snug">
                <span className={`mt-[7px] w-1.5 h-1.5 rounded-full shrink-0 ${f.tone === 'warn' ? 'bg-accent' : 'bg-chalkdim'}`} />
                <span>{t(`people.flag.${f.key}`)(f.n)}</span>
              </li>
            ))}
          </ul>
        </div>
      </Link>
      <div className="flex gap-2">
        {hasWarn ? (
          <Button variant="brass" to={messagesOn ? `/people/${p.id}?tab=messages` : `/people/${p.id}`} className="flex-1 !min-h-10 !text-sm">{t('coachTabs.message')}</Button>
        ) : (
          <Button variant="brass" to={`/people/${p.id}`} className="flex-1 !min-h-10 !text-sm">{t('coachTabs.review')}</Button>
        )}
        <Button variant="ghost" to={`/people/${p.id}`} className="flex-1 !min-h-10 !text-sm">{t('coachTabs.open')}</Button>
      </div>
    </div>
  )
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

// Star: in edit mode a button that marks a trainee as priority, otherwise a
// small filled star beside a priority trainee's name.
function PriorityStar({ p, t, editing, disabled, onPriority }) {
  if (!editing) return p.priority ? <Star size={13} className="shrink-0 text-accent fill-current" aria-label={t('people.priorityBadge')} /> : null
  return (
    <button
      type="button"
      aria-pressed={!!p.priority}
      data-shot={`prio-${p.id}`}
      aria-label={t('people.prioritySwitch')(p.full_name || p.email)}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onPriority(p.id)
      }}
      className={`press shrink-0 w-9 h-9 -m-1.5 rounded-full flex items-center justify-center disabled:opacity-50 ${p.priority ? 'text-accent' : 'text-chalkdim hover:text-chalk'}`}
    >
      <Star size={18} className={p.priority ? 'fill-current' : ''} />
    </button>
  )
}

// On/off for whether a trainee shows in Needs attention.
function AttentionSwitch({ p, t, disabled, onToggle }) {
  const on = !p.attentionOff
  return (
    <button
      type="button"
      role="switch"
      data-shot={`attn-${p.id}`}
      aria-checked={on}
      aria-label={t('people.attentionSwitch')(p.full_name || p.email)}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onToggle(p.id)
      }}
      className={`relative shrink-0 w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-ironbtn' : 'bg-surface2 ring-1 ring-inset ring-line'}`}
    >
      <span className={`absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-knob transition-transform ${on ? 'ltr:translate-x-5 rtl:-translate-x-5' : ''}`} />
    </button>
  )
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

function TraineeRow({ p, today, t, editing, canEdit, onToggle, onPriority }) {
  const thisWeek = (p.week_counts || []).at(-1) || 0
  const quiet = daysSince(p.last_session, today)
  const name = p.full_name || p.email
  const warn = p.flags.find((f) => f.tone === 'warn')
  const stats = p.last_session
    ? [p.planned_per_week ? t('people.weekOfPlan')(thisWeek, p.planned_per_week) : t('people.sessionThisWeek')(thisWeek), t('people.lastSession')(quiet)]
    : [t('people.noSessionsYet')]

  const Row = editing ? 'div' : Link
  return (
    <Row {...(editing ? {} : { to: `/people/${p.id}` })} className={`card p-3.5 flex items-center gap-3 ${editing ? '' : 'press-row'}`}>
      {p.adh != null ? <Ring pct={p.adh} /> : <Avatar name={name} size="w-11 h-11" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          {!editing && <PriorityStar p={p} t={t} />}
          <p className="min-w-0 font-medium line-clamp-2 break-words">{name}</p>
          {p.is_admin && <span className="shrink-0"><Badge>{t('people.adminBadge')}</Badge></span>}
          {p.is_coach && <span className="shrink-0"><Badge>{t('people.coachBadge')}</Badge></span>}
          {p.removed && <span className="shrink-0"><Badge>{t('people.removedBadge')}</Badge></span>}
          {p.unread > 0 && <UnreadBadge n={p.unread} t={t} />}
        </div>
        <p className="text-xs text-chalkdim num mt-0.5">{stats.join(' · ')}</p>
        {warn && <p className="text-xs text-accent mt-0.5">{t(`people.flag.${warn.key}`)(warn.n)}</p>}
        {p.pinned_note && (
          <p className="text-xs text-chalkdim inline-flex items-center gap-1 min-w-0 max-w-full mt-0.5">
            <Pin size={11} className="shrink-0" />
            <span className="truncate">{p.pinned_note}</span>
          </p>
        )}
      </div>
      {editing ? (
        <div className="flex items-center gap-3 shrink-0">
          <PriorityStar p={p} t={t} editing disabled={!canEdit} onPriority={onPriority} />
          <AttentionSwitch p={p} t={t} disabled={!canEdit} onToggle={onToggle} />
        </div>
      ) : (
        <>
          <WeekBars counts={p.week_counts} planned={p.planned_per_week} className="hidden sm:flex h-7" />
          <ForwardChevron size={16} className="text-chalkdim shrink-0" />
        </>
      )}
    </Row>
  )
}

function UnreadBadge({ n, t }) {
  return (
    <span role="img" aria-label={t('messages.unreadLabel')(n)} title={t('messages.unreadLabel')(n)} className="shrink-0 inline-flex items-center gap-1 text-[11px] rounded-full px-2 py-0.5 font-medium bg-accent text-onaccent num">
      <MessageSquare size={11} aria-hidden="true" /> {n}
    </span>
  )
}

function InviteModal({ onClose, t, atLimit = false }) {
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
  const [email, setEmail] = useState('')
  // Hebrew unless the coach switches it: the link opens the app in this language.
  const [inviteLang, setInviteLang] = useState('he')
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedMessage, setCopiedMessage] = useState(false)
  // What the server said when it refused (shown here, not as a toast over
  // the Done button): 'limit' blocks the buttons, 'other' clears on a new email.
  const [refused, setRefused] = useState(null)
  const blocked = atLimit || refused === 'limit'
  const notice = blocked ? t('people.limitReached') : refused === 'other' ? t('people.invitedByOther') : null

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
  // stops here, since signing up would land them with that coach. Anything
  // else is best effort: the link still works if invite-only is off.
  async function invite() {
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
      return true
    }
  }

  async function copy(text, setCopied) {
    if (blocked) return
    setRefused(null)
    if (!(await invite())) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      console.error(err)
      toast(t('people.copyFailed'), 'error')
    }
  }

  // The phone's share sheet goes straight to WhatsApp and friends, with no
  // copy-and-paste step. Only offered where the browser supports it.
  const canShare = typeof navigator !== 'undefined' && !!navigator.share
  async function share() {
    if (blocked) return
    setRefused(null)
    if (!(await invite())) return
    try {
      await navigator.share({ text: message })
    } catch (err) {
      // Closing the sheet is not an error worth a message.
      if (err?.name !== 'AbortError') {
        console.error(err)
        toast(t('people.copyFailed'), 'error')
      }
    }
  }

  const ready = name.trim() && email.trim()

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
              onChange={(e) => { setEmail(e.target.value); if (refused === 'other') setRefused(null) }}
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
]

// The pinned trainee column needs its own solid background to cover what
// scrolls under it.
const STICKY = 'sticky start-0 z-[1] bg-surface'

function RosterTable({ rows, today, t, editing, canEdit, onToggle, onPriority }) {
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
                onClick={() => (editing ? canEdit && onToggle(p.id) : navigate(`/people/${p.id}`))}
                className="group border-b border-line last:border-0 hover:bg-surface2/60 cursor-pointer align-middle"
              >
                <td className={`px-3 py-3 ps-5 max-w-[220px] ${STICKY} group-hover:bg-rowhover`}>
                  <Link to={`/people/${p.id}`} onClick={(e) => (editing ? e.preventDefault() : e.stopPropagation())} className="flex items-center gap-2.5 min-w-0">
                    {editing ? (
                      <>
                        <AttentionSwitch p={p} t={t} disabled={!canEdit} onToggle={onToggle} />
                        <PriorityStar p={p} t={t} editing disabled={!canEdit} onPriority={onPriority} />
                      </>
                    ) : (
                      <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />
                    )}
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 min-w-0 text-chalk">
                        {!editing && <PriorityStar p={p} t={t} />}
                        <span className="truncate">{p.full_name || p.email}</span>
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
                <td className="px-3 py-3 pe-5 num text-xs text-chalk">{p.prs_30d || <span className="text-chalkdim">—</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// Desktop only: who to deal with first, check-ins coming up and the week's
// records across the team.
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
    <Card className="grid lg:grid-cols-2 gap-5 lg:gap-8">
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
  )
}

export const PeopleNavIcon = Users
