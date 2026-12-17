import React, { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { BackChevron } from './DirectionalIcon.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { useCollection, updateSession, cleanEntries, findChangedOutOfRange } from '../lib/db.js'
import { Button, Card, CategoryTag, Field, LoadError } from './ui.jsx'
import SessionEntryCard from './SessionEntryCard.jsx'
import { exerciseMap, entryName } from '../lib/names.js'
import { isWarmup, workingSets } from '../lib/warmup.js'
import { useGyms, sessionGymId, gymLabel } from '../lib/gyms.js'

function emptySet(category) {
  return category === 'cardio' ? { duration: '', intensity: '', distance: '' } : { weight: '', reps: '', rir: '' }
}

export default function EditSession() {
  const { effectiveUid } = useAdmin()
  const { t, lang } = useLanguage()
  const { toast } = useFeedback()
  const { id } = useParams()
  const navigate = useNavigate()
  const [sessions, loading, refresh, loadError] = useCollection(effectiveUid, 'sessions', 'date', 'desc', { fresh: true })
  const session = sessions.find((s) => s.id === id)
  const [exercises] = useCollection(effectiveUid, 'exercises', 'name', 'asc')
  const exById = exerciseMap(exercises)

  const { gyms, mainName, enabled: gymsOn } = useGyms(effectiveUid)
  const [date, setDate] = useState('')
  // undefined until changed here, so saving never touches the gym otherwise.
  const [gymId, setGymId] = useState(undefined)
  const [notes, setNotes] = useState('')
  const [entries, setEntries] = useState([])
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [seeded, setSeeded] = useState(false)

  useEffect(() => {
    if (session && !seeded) {
      setDate(session.date)
      setNotes(session.notes || '')
      setEntries(
        (session.entries || []).map((e) => ({
          ...e,
          sets: (e.sets || []).map((s) =>
            e.category === 'cardio'
              ? { duration: s.duration ?? '', intensity: s.intensity ?? '', distance: s.distance ?? '' }
              : { ...s, weight: s.weight ?? '', reps: s.reps ?? '', ...(s.warmup ? { warmup: true } : {}) },
          ),
        })),
      )
      setSeeded(true)
    }
  }, [session, seeded])

  function updateSet(entryIdx, setIdx, patch) {
    setEntries((prev) =>
      prev.map((e, i) =>
        i !== entryIdx ? e : { ...e, sets: e.sets.map((s, j) => (j === setIdx ? { ...s, ...patch } : s)) },
      ),
    )
  }

  function addSet(entryIdx) {
    setEntries((prev) =>
      prev.map((e, i) => (i !== entryIdx ? e : { ...e, sets: [...e.sets, emptySet(e.category)] })),
    )
  }

  // Warm-ups go at the start of the exercise, ahead of the working sets.
  function addWarmups(entryIdx, warmups) {
    setEntries((prev) => prev.map((e, i) => (i !== entryIdx ? e : { ...e, sets: [...warmups, ...e.sets] })))
  }

  function removeSet(entryIdx, setIdx) {
    setEntries((prev) =>
      prev.map((e, i) => (i !== entryIdx ? e : { ...e, sets: e.sets.filter((_, j) => j !== setIdx) })),
    )
  }

  function updateNote(entryIdx, text) {
    setEntries((prev) => prev.map((e, i) => (i !== entryIdx ? e : { ...e, notes: text })))
  }

  // updateSession drops emptied sets silently, so block a save that would
  // leave an undated or empty workout behind.
  const canSave = !!date && cleanEntries(entries).length > 0

  async function handleSave() {
    if (!canSave) return
    setSaving(true)
    try {
      await updateSession(effectiveUid, id, { date, notes, entries, ...(gymId !== undefined ? { gymId } : {}) })
      setSaved(true)
      setTimeout(() => navigate(`/history/${id}`), 700)
    } catch (err) {
      console.error(err)
      // A number outside the limits is something the person can fix: say
      // which exercise and set, and bring it into view, instead of a
      // "check your connection" message.
      const bad = err?.code === 'SET_RANGE' ? findChangedOutOfRange(entries, session.entries) : null
      if (bad) {
        const sets = entries[bad.entryIndex].sets
        const n = isWarmup(sets[bad.setIndex]) ? t('sessionCard.warmupShort') : workingSets(sets.slice(0, bad.setIndex)).length + 1
        toast(t('editSession.setOutOfRange', { name: entryName(entries[bad.entryIndex], exById, lang), n }), 'error')
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        document.querySelector(`[data-edit-entry="${bad.entryIndex}"]`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
      } else if (err?.code === 'SET_RANGE') toast(t('sessionCard.rangeToast'), 'error')
      else toast(t('feedback.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  // A failed load isn't "deleted": offer a retry instead.
  if (!loading && !session && loadError) return <LoadError onRetry={refresh} />
  if (!loading && !session) return <p className="text-chalkdim">{t('sessionDetail.notFound')}</p>
  if (!session) return null

  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      <Link to={`/history/${id}`} className="text-chalkdim text-sm inline-flex items-center gap-1 hover:text-chalk w-fit min-h-[44px]">
        <BackChevron size={15} /> {t('editSession.backToSession')}
      </Link>

      <div className="flex items-start justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-3xl">{t('editSession.title')}</h1>
          <CategoryTag category={session.category} />
        </div>
        <div className="flex flex-wrap gap-3">
          {gymsOn && (
            <Field label={t('gyms.pickerLabel')}>
              <select
                value={(gymId !== undefined ? gymId : sessionGymId(session, gyms)) || ''}
                onChange={(e) => setGymId(e.target.value || null)}
                className="w-fit"
              >
                <option value="">{gymLabel(null, gyms, mainName, t)}</option>
                {gyms.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label={t('workout.date')}>
            <input type="date" value={date} required onChange={(e) => setDate(e.target.value)} className="w-fit" />
          </Field>
        </div>
      </div>

      {entries.map((entry, i) => (
        <div key={entry.exerciseId + i} data-edit-entry={i} className="scroll-mt-4">
        <SessionEntryCard
          entry={entry}
          liveExercise={exById[entry.exerciseId]}
          onUpdateSet={(setIdx, patch) => updateSet(i, setIdx, patch)}
          onAddSet={() => addSet(i)}
          onAddWarmups={(sets) => addWarmups(i, sets)}
          onRemoveSet={(setIdx) => removeSet(i, setIdx)}
          onUpdateNote={(text) => updateNote(i, text)}
        />
        </div>
      ))}

      <Card>
        <Field label={t('workout.sessionNotes')}>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
      </Card>

      <div className="flex items-center justify-end gap-3 flex-wrap">
        {!canSave && !saved && (
          <p className="text-chalkdim text-sm" data-testid="save-hint">
            {t('editSession.saveHint')}
          </p>
        )}
        {/* Pressing Save must not take focus from a weight box: the chip row
            under it would close, the page would move up and the tap would miss. */}
        <Button onClick={handleSave} onMouseDown={(e) => e.preventDefault()} disabled={saving || saved || !canSave} variant={saved ? 'subtle' : 'primary'}>
          {saved ? (
            <>
              <Check size={16} /> {t('workout.saved')}
            </>
          ) : saving ? (
            t('workout.saving')
          ) : (
            t('editSession.saveChanges')
          )}
        </Button>
      </div>
    </div>
  )
}
