import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Play, Pencil, Trash2, Dumbbell, Copy, Send, Eye } from 'lucide-react'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { useCollection, deleteRoutine, addRoutine, copyRoutineToUser } from '../lib/db.js'
import { clearDraft, loadDraft } from '../lib/draft.js'
import { supabase } from '../supabase.js'
import { readAll } from '../lib/readAll.js'
import { Button, Card, CategoryTag, EmptyState, LoadError } from './ui.jsx'
import { Tabs } from './ExerciseLibrary.jsx'
import Tour, { useFirstTour } from './Tour.jsx'
import { InfoTip } from './InfoTip.jsx'
import { useScrollLock } from '../lib/scrollLock.js'
import { itemTarget } from './RoutineView.jsx'
import { RoutineListSkeleton } from './Skeletons.jsx'
import { useDialog } from './Modal.jsx'
import { useBackToClose } from '../lib/useBackToClose.js'

export default function RoutineList() {
  const { effectiveUid, isAdmin } = useAdmin()
  const { t, lang } = useLanguage()
  const { confirm, toast } = useFeedback()
  const [routines, loading, refresh, loadError] = useCollection(effectiveUid, 'routines', 'created_at', 'desc')
  const loadFailed = !!loadError && routines.length === 0
  const [exercises] = useCollection(effectiveUid, 'exercises', 'name', 'asc')
  const [tab, setTab] = useState('all')
  const [copyTarget, setCopyTarget] = useState(null)
  const [busyId, setBusyId] = useState(null)

  const exerciseNameById = useMemo(
    () => Object.fromEntries(exercises.map((e) => [e.id, (lang === 'he' && e.name_he) || e.name])),
    [exercises, lang],
  )

  const filtered = useMemo(
    () => routines.filter((r) => tab === 'all' || r.category === tab),
    [routines, tab],
  )

  async function duplicateRoutine(r) {
    if (busyId) return // a double-tap would create two copies
    setBusyId(r.id)
    try {
      await addRoutine(effectiveUid, {
        name: `${r.name} ${t('routines.copySuffix')}`,
        category: r.category,
        exercises: r.exercises,
      })
      refresh()
      toast(t('routines.duplicated'))
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  // First visit: how to build a routine, use it, and get it onto the week.
  const [tourOpen, closeTour] = useFirstTour('routines', !loading && !loadFailed)
  const tourSteps = ['build', 'start', 'edit', 'week'].map((k) => ({ target: k === 'week' ? 'tab-today' : `r-${k}`, ...t(`tour.r.${k}`) }))

  return (
    <div className="flex flex-col gap-5">
      {tourOpen && <Tour steps={tourSteps} onClose={closeTour} />}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="eyebrow mb-1">{t('routines.plan')}</div>
          <h1 className="text-3xl flex items-center gap-2 flex-wrap">
            {t('routines.title')}
            <InfoTip text={t('routines.cardActionsTip')} />
          </h1>
        </div>
        <Button to="/routines/new" data-tour="r-build">
          <Plus size={16} /> {t('routines.buildRoutine')}
        </Button>
      </div>

      <Tabs tab={tab} setTab={setTab} />

      {loading && routines.length === 0 && <RoutineListSkeleton />}

      {!loading && loadFailed && <LoadError onRetry={refresh} />}

      {!loading && !loadFailed && routines.length === 0 && (
        <EmptyState
          title={t('routines.emptyTitle')}
          body={t('routines.emptyBody')}
          action={
            <Button to="/routines/new" variant="brass">
              <Plus size={16} /> {t('routines.buildFirst')}
            </Button>
          }
        />
      )}

      {!loading && !loadFailed && routines.length > 0 && filtered.length === 0 && (
        <EmptyState
          title={t('common.noMatches')}
          body={t('routines.noMatchesFiltered')}
          action={
            <Button type="button" variant="ghost" onClick={() => setTab('all')}>
              {t('routines.clearFilters')}
            </Button>
          }
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {filtered.map((r, i) => (
          <Card key={r.id} className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg leading-tight">
                    <Link to={`/routines/${r.id}`} className="hit hover:text-accent">{r.name}</Link>
                  </h2>
                  <CategoryTag category={r.category} />
                </div>
                <p className="text-chalkdim text-xs mt-1">
                  {t('routines.exerciseCount')(r.exercises?.length || 0)}
                </p>
              </div>
              <div className="flex gap-1 shrink-0">
                <Link to={`/routines/${r.id}`} title={t('routines.view')} aria-label={t('routines.view')} className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-surface2 text-chalkdim hover:text-chalk">
                  <Eye size={15} />
                </Link>
                <button
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-surface2 text-chalkdim hover:text-chalk disabled:opacity-40"
                  onClick={() => duplicateRoutine(r)}
                  disabled={busyId === r.id}
                  title={t('routines.duplicate')} aria-label={t('routines.duplicate')}
                >
                  <Copy size={15} />
                </button>
                {isAdmin && (
                  <button
                    className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-brasssoft text-chalkdim hover:text-brass"
                    onClick={() => setCopyTarget(r)}
                    title={t('routines.copyToPerson')} aria-label={t('routines.copyToPerson')}
                  >
                    <Send size={15} />
                  </button>
                )}
                <Link to={`/routines/${r.id}/edit`} data-tour={i === 0 ? 'r-edit' : undefined} title={t('common.edit')} aria-label={t('common.edit')} className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-surface2 text-chalkdim hover:text-chalk">
                  <Pencil size={15} />
                </Link>
                <button
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-ironsoft text-chalkdim hover:text-irontext"
                  onClick={async () => {
                    if (!(await confirm({ title: t('routines.deleteConfirm')(r.name), confirmLabel: t('common.delete'), danger: true }))) return
                    try {
                      await deleteRoutine(effectiveUid, r.id)
                      clearDraft(effectiveUid, r.id)
                      refresh()
                      toast(t('feedback.deleted'))
                    } catch {
                      toast(t('feedback.deleteFailed'), 'error')
                    }
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>

            <ul className="text-sm text-chalkdim flex flex-col gap-0.5">
              {(r.exercises || []).slice(0, 4).map((e, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="text-chalk truncate min-w-0">{exerciseNameById[e.exerciseId] || e.name}</span>
                  <span className="num shrink-0">
                    <bdi dir="ltr">{itemTarget(r, e, t)}</bdi>
                  </span>
                </li>
              ))}
              {(r.exercises?.length || 0) > 4 && <li>{t('routines.moreCount')(r.exercises.length - 4)}</li>}
            </ul>

            <Button to={`/workout/${r.id}`} data-tour={i === 0 ? 'r-start' : undefined} variant="brass" className="w-full mt-1">
              <Play size={15} /> {loadDraft(effectiveUid, r.id) ? t('routines.resumeSession') : t('routines.startSession')}
            </Button>
          </Card>
        ))}
      </div>

      <Link to="/workout/freestyle" className="hit text-chalkdim text-sm inline-flex items-center gap-1.5 hover:text-chalk w-fit">
        <Dumbbell size={14} /> {t('routines.freestyleLink')}
      </Link>

      {copyTarget && <CopyToPersonModal routine={copyTarget} onClose={() => setCopyTarget(null)} />}
    </div>
  )
}

function CopyToPersonModal({ routine, onClose }) {
  useScrollLock(true)
  const dialogRef = useRef(null)
  const dialogProps = useDialog(true, onClose, dialogRef)
  useBackToClose(true, onClose)
  const { t } = useLanguage()
  const { toast } = useFeedback()
  const { isOwner } = useAdmin()
  const [coaches, setCoaches] = useState([])
  const [people, setPeople] = useState([])
  const [loading, setLoading] = useState(true)
  const [copiedTo, setCopiedTo] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setLoading(true)
    setFailed(false)
    readAll(() => supabase.from('profiles').select('*').order('email', { ascending: true }))
      .then(({ data, error }) => {
        if (error) {
          console.error(error)
          setFailed(true)
        }
        setPeople(data || [])
        setLoading(false)
      })
    // The owner can also send a copy to an independent coach's account.
    if (isOwner) {
      supabase.rpc('list_coaches').then(({ data, error }) => {
        if (error) console.error(error)
        setCoaches((data || []).filter((c) => !c.frozen))
      })
    }
  }, [attempt, isOwner])

  async function sendToCoach(c) {
    if (busyId) return
    setBusyId(c.id)
    try {
      const { error } = await supabase.rpc('send_routine_to_coach', { p_routine: routine.id, p_coach: c.id })
      if (error) throw error
      setCopiedTo(c.id)
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  async function copyTo(person) {
    if (busyId) return // a double-tap would send two copies
    setBusyId(person.id)
    try {
      await copyRoutineToUser(person.id, routine)
      setCopiedTo(person.id)
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="fixed inset-0 bg-veil/80 backdrop-blur-sm z-30 flex items-center justify-center p-4" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))', paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }} onClick={onClose}>
      <div ref={dialogRef} {...dialogProps} aria-label={t('routines.copyModalTitle')(routine.name)} className="card p-6 w-full max-w-sm outline-none" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl mb-1">{t('routines.copyModalTitle')(routine.name)}</h2>
        <p className="text-chalkdim text-sm mb-4">{t('routines.copyModalSubtitle')}</p>

        <div className="flex flex-col gap-1 max-h-72 overflow-y-auto">
          {loading && <p className="text-chalkdim text-sm py-2">{t('common.loading')}</p>}
          {!loading && failed && (
            <div role="alert" className="flex flex-col items-start gap-2 py-2">
              <p className="text-chalk text-sm">{t('routines.profilesFailed')}</p>
              <Button type="button" variant="ghost" onClick={() => setAttempt((n) => n + 1)}>
                {t('common.tryAgain')}
              </Button>
            </div>
          )}
          {people.map((p) => (
            <button
              key={p.id}
              onClick={() => copyTo(p)}
              disabled={copiedTo === p.id || !!busyId}
              className="flex items-center justify-between gap-2 px-2 py-2 rounded-md hover:bg-surface2 text-start disabled:opacity-50"
            >
              <span className="truncate min-w-0">{p.full_name || p.email}</span>
              <span className="text-xs text-brass shrink-0">{copiedTo === p.id ? t('routines.copiedLabel') : t('routines.copyHereLabel')}</span>
            </button>
          ))}
          {coaches.length > 0 && <div className="eyebrow mt-3 px-2">{t('routines.coachesHeading')}</div>}
          {coaches.map((c) => (
            <button
              key={c.id}
              onClick={() => sendToCoach(c)}
              disabled={copiedTo === c.id || !!busyId}
              className="flex items-center justify-between gap-2 px-2 py-2 rounded-md hover:bg-surface2 text-start disabled:opacity-50"
            >
              <span className="truncate min-w-0">{c.name || c.email}</span>
              <span className="text-xs text-brass shrink-0">{copiedTo === c.id ? t('routines.copiedLabel') : t('routines.sendToCoachLabel')}</span>
            </button>
          ))}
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
