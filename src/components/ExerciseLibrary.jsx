import React, { useMemo, useRef, useState } from 'react'
import { Plus, Pencil, Trash2, Lock } from 'lucide-react'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { normalizeVideoUrl } from '../lib/url.js'
import ExerciseVideo from './ExerciseVideo.jsx'
import ExerciseThumb from './ExerciseThumb.jsx'
import { ClipField, ClipChooser } from './ClipPicker.jsx'
import { useCollection, addExercise, updateExercise, deleteExercise } from '../lib/db.js'
import { Button, Card, CategoryTag, Badge, EmptyState, LoadError, Field } from './ui.jsx'
import ExercisePicker from './ExercisePicker.jsx'
import { InfoTip } from './InfoTip.jsx'
import { useScrollLock } from '../lib/scrollLock.js'
import { useDialog } from './Modal.jsx'
import { useBackToClose } from '../lib/useBackToClose.js'
import { formatSeconds } from '../lib/timed.js'
import RestSelect from './RestSelect.jsx'

export const emptyExerciseForm = {
  name: '',
  nameHe: '',
  category: 'strength',
  videoUrl: '',
  notes: '',
  unit: 'kg',
  bodyweight: false,
  timed: false,
  intensityType: 'rpe',
  trackRir: false,
  restSeconds: null,
}

function formatLast(ex, t) {
  if (ex.last_weight == null) return null
  if (ex.category === 'cardio') {
    const dist = ex.last_distance != null ? ` · ${ex.last_distance}${ex.unit}` : ''
    const intensityLabel = ex.intensity_type === 'hr_zone' ? `${t('exercises.hrZone')} ${ex.last_reps}` : `${t('exercises.rpe')} ${ex.last_reps}`
    return `${ex.last_weight} ${t('sessionCard.minUnit')} · ${intensityLabel}${dist}`
  }
  if (ex.timed) {
    const added = Number(ex.last_weight) > 0 ? `+${ex.last_weight}${ex.unit} · ` : ''
    return `${added}${formatSeconds(ex.last_reps, t('dashboard.secShort'))}`
  }
  if (ex.bodyweight) {
    const added = Number(ex.last_weight) > 0 ? `+${ex.last_weight}${ex.unit} ` : ''
    return `${added}${t('exercises.bodyweightWord')} × ${ex.last_reps}`
  }
  return `${ex.last_weight}${ex.unit} × ${ex.last_reps}`
}

export default function ExerciseLibrary() {
  const { effectiveUid } = useAdmin()
  const { t, lang } = useLanguage()
  const [exercises, loading, refresh, loadError] = useCollection(effectiveUid, 'exercises', 'name', 'asc')
  const loadFailed = !!loadError && exercises.length === 0
  const [sessions] = useCollection(effectiveUid, 'sessions', 'date', 'desc')
  const [routines] = useCollection(effectiveUid, 'routines', 'created_at', 'desc')
  const { confirm, toast } = useFeedback()

  // Deleting an exercise that a routine still uses would leave that
  // routine pointing at nothing — so say which routines use it first.
  async function handleDelete(ex) {
    const usedIn = routines.filter((r) => (r.exercises || []).some((it) => it.exerciseId === ex.id))
    const name = (lang === 'he' && ex.name_he) || ex.name
    const ok = await confirm({
      title: t('exercises.deleteConfirm')(name),
      body: usedIn.length
        ? t('exercises.deleteUsedIn', { routines: usedIn.map((r) => r.name).join(', ') })
        : undefined,
      confirmLabel: t('common.delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await deleteExercise(effectiveUid, ex.id)
      refresh()
      toast(t('feedback.deleted'))
    } catch {
      toast(t('feedback.deleteFailed'), 'error')
    }
  }
  const [tab, setTab] = useState('all')
  const [editing, setEditing] = useState(null)
  const [picking, setPicking] = useState(false)
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()

  // An exercise is "locked" (its tracking method can't change) once it's
  // actually been logged at least once — that's what makes past numbers
  // meaningful to compare. Brand-new, never-used exercises stay fully
  // editable.
  const usedExerciseIds = useMemo(() => {
    const ids = new Set()
    for (const s of sessions) {
      for (const e of s.entries || []) {
        if (e.exerciseId) ids.add(e.exerciseId)
      }
    }
    return ids
  }, [sessions])

  const filtered = useMemo(() => {
    return exercises.filter((e) => {
      if (tab !== 'all' && e.category !== tab) return false
      if (query && ![e.name, e.name_he].some((n) => n && n.toLowerCase().includes(query))) return false
      return true
    })
  }, [exercises, tab, query])

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="eyebrow mb-1">{t('exercises.library')}</div>
          <h1 className="text-3xl">{t('exercises.title')}</h1>
        </div>
        <Button onClick={() => setPicking(true)}>
          <Plus size={16} /> {t('exercises.addExercise')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 justify-between">
        <Tabs tab={tab} setTab={setTab} />
        <input
          enterKeyHint="search"
          placeholder={t('exercises.searchPlaceholder')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-full sm:w-56"
        />
      </div>

      {!loading && loadFailed && <LoadError onRetry={refresh} />}

      {!loading && !loadFailed && exercises.length > 0 && filtered.length === 0 && (
        <EmptyState
          title={t('common.noMatches')}
          body={t('exercises.noMatchesFiltered')}
          action={
            <Button type="button" variant="ghost" onClick={() => { setQ(''); setTab('all') }}>
              {t('exercises.clearFilters')}
            </Button>
          }
        />
      )}

      {!loading && !loadFailed && exercises.length === 0 && (
        <EmptyState
          title={t('exercises.emptyTitle')}
          body={t('exercises.emptyBody')}
          action={
            <Button variant="brass" onClick={() => setPicking(true)}>
              <Plus size={16} /> {t('exercises.addFirst')}
            </Button>
          }
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {filtered.map((ex) => (
          <Card key={ex.id} className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3 min-w-0">
              <ExerciseThumb
                size={40}
                chosen={ex.clip}
                names={[ex.name]}
                videoUrl={ex.video_url}
                label={(lang === 'he' && ex.name_he) || ex.name}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg leading-tight">{(lang === 'he' && ex.name_he) || ex.name}</h2>
                  <CategoryTag category={ex.category} />
                  {ex.timed && ex.category !== 'cardio' ? <Badge tone="brass">{t('exercises.timedBadge')}</Badge> : ex.bodyweight && ex.category !== 'cardio' && <Badge tone="brass">{t('exercises.bodyweightBadge')}</Badge>}
                  {ex.category === 'cardio' && (
                    <Badge tone="cardio">{ex.intensity_type === 'hr_zone' ? t('exercises.hrZone') : t('exercises.rpe')}</Badge>
                  )}
                </div>
                {formatLast(ex, t) && <p className="num text-chalkdim text-xs mt-1">{t('exercises.lastPrefix')} <bdi>{formatLast(ex, t)}</bdi></p>}
              </div>
              </div>
              <div className="flex gap-1 shrink-0">
                <button
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-surface2 text-chalkdim hover:text-chalk"
                  onClick={() => setEditing({ ...ex, nameHe: ex.name_he || '', videoUrl: ex.video_url, intensityType: ex.intensity_type, trackRir: ex.track_rir, restSeconds: ex.rest_seconds ?? null })}
                  title={t('common.edit')} aria-label={t('common.edit')}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-ironsoft text-chalkdim hover:text-irontext"
                  onClick={() => handleDelete(ex)}
                  title={t('common.delete')} aria-label={t('common.delete')}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
            {ex.notes && <p className="text-chalkdim text-sm">{ex.notes}</p>}
            <ExerciseVideo
              name={(lang === 'he' && ex.name_he) || ex.name}
              matchNames={[ex.name]}
              videoUrl={ex.video_url}
              chosenClip={ex.clip}
              className="text-sm"
              iconSize={14}
            />
          </Card>
        ))}
      </div>

      {picking && (
        <ExercisePicker
          existingNames={exercises.map((e) => e.name)}
          onAdd={async (g) => {
            await addExercise(effectiveUid, {
              name: g.name,
              nameHe: g.nameHe,
              category: g.category,
              unit: g.unit,
              bodyweight: g.bodyweight,
              timed: g.timed,
              intensityType: g.intensity_type,
              videoUrl: '',
              notes: '',
            })
            refresh()
          }}
          onCreateCustom={() => {
            setPicking(false)
            setEditing(emptyExerciseForm)
          }}
          onClose={() => setPicking(false)}
        />
      )}

      {editing && (
        <ExerciseModal
          key={editing.id || 'new'}
          initial={editing}
          existingExercises={exercises}
          hasHistory={editing.id ? usedExerciseIds.has(editing.id) : false}
          onClose={() => setEditing(null)}
          onSave={async (data) => {
            if (editing.id) {
              await updateExercise(effectiveUid, editing.id, data)
            } else {
              await addExercise(effectiveUid, data)
            }
            refresh()
            setEditing(null)
          }}
          onCreateVariant={(currentForm) => {
            // Keep the name/video/notes as a starting point, but drop the
            // id (so this becomes a genuinely new exercise) and leave
            // category/tracking fields exactly as they are — unlocked,
            // since this "new" exercise has no history yet — so the person
            // can immediately change whichever one they actually came here
            // to change.
            setEditing({
              ...emptyExerciseForm,
              name: currentForm.name,
              nameHe: currentForm.nameHe,
              videoUrl: currentForm.videoUrl,
              clip: currentForm.clip,
              notes: currentForm.notes,
              category: currentForm.category,
              unit: currentForm.unit,
              bodyweight: currentForm.bodyweight,
              timed: !!currentForm.timed,
              intensityType: currentForm.intensityType,
              trackRir: currentForm.trackRir,
              restSeconds: currentForm.restSeconds ?? null,
            })
          }}
        />
      )}
    </div>
  )
}

export function Tabs({ tab, setTab }) {
  const { t } = useLanguage()
  const opts = [
    { id: 'all', label: t('tabs.all') },
    { id: 'strength', label: t('tabs.strength') },
    { id: 'mobility', label: t('tabs.mobility') },
    { id: 'cardio', label: t('tabs.cardio') },
  ]
  return (
    <div className="flex rounded-md bg-surface2 p-1 text-sm w-fit flex-wrap">
      {opts.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={tab === o.id}
          onClick={() => setTab(o.id)}
          className={`px-3 min-w-11 min-h-[44px] rounded transition-colors ${
            tab === o.id ? 'bg-ink text-chalk' : 'text-chalkdim'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// Normalizes a name for duplicate comparison — "Bench Press", "bench press"
// and "Bench  Press " are the same exercise to a person, so they should be
// to this check too.
function normalizeName(s) {
  return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function ExerciseModal({ initial, onClose, onSave, hasHistory = false, onCreateVariant, existingExercises = [] }) {
  useScrollLock(true)
  const { t, lang } = useLanguage()
  const { confirm, toast } = useFeedback()
  const [form, setForm] = useState({ ...emptyExerciseForm, ...initial })
  const dialogRef = useRef(null)
  const [saving, setSaving] = useState(false)
  const [clipError, setClipError] = useState(false)
  // A stray backdrop tap must not throw away typed input.
  const dirty = JSON.stringify({ ...emptyExerciseForm, ...initial }) !== JSON.stringify(form)
  // Escape and Back refuse like a tap outside does while typed input would be lost.
  const tryClose = () => { if (!dirty) onClose() }
  const dialogProps = useDialog(true, tryClose, dialogRef)
  useBackToClose(true, tryClose)

  async function handleSubmit(e) {
    e.preventDefault()
    const cleanName = form.name.trim().replace(/\s+/g, ' ')
    if (!cleanName) return
    // A trainee's own new exercise must have its clip chosen (or "No clip").
    if (!initial.id && !form.clip) {
      setClipError(true)
      document.getElementById('clip-field')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return
    }

    // Two exercises with the same name quietly split your history in two
    // (half your bench sessions under one, half under the other), so warn
    // before creating one — but still allow it, since sometimes it's
    // deliberate (e.g. same movement tracked in kg and in lb).
    const target = normalizeName(cleanName)
    const targetHe = normalizeName(form.nameHe)
    const clash = existingExercises.find(
      (ex) => ex.id !== initial.id && [target, targetHe].filter(Boolean).some((n) => normalizeName(ex.name) === n || normalizeName(ex.name_he) === n),
    )
    if (clash) {
      const ok = await confirm({
        title: t('exercises.duplicateTitle', { name: (lang === 'he' && clash.name_he) || clash.name }),
        body: t('exercises.duplicateBody'),
        confirmLabel: t('exercises.duplicateConfirm'),
      })
      if (!ok) return
    }

    setSaving(true)
    try {
      const data = { ...form, name: cleanName, videoUrl: normalizeVideoUrl(form.videoUrl) }
      // Leave `timed` out unless it matters, so saving an ordinary exercise
      // never touches a column that may not exist yet.
      if (!form.timed && !initial.timed) delete data.timed
      // Same for the rest column: untouched unless a rest is or was set.
      if (form.category === 'cardio') data.restSeconds = null
      if (data.restSeconds == null && initial.restSeconds == null) delete data.restSeconds
      await onSave(data)
    } catch (err) {
      console.error(err)
      // The "timed" column is added in Supabase once; until then only the
      // save that turns timed on can fail, and it says why.
      const msg = `${err?.message || ''} ${err?.details || ''}`
      const missingColumn = /timed/i.test(msg)
      const missingRest = /rest_seconds/i.test(msg)
      toast(missingColumn ? t('exercises.timedNeedsSetup') : missingRest ? t('rest.needsSetup') : t('feedback.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const isCardio = form.category === 'cardio'
  const locked = hasHistory && !!initial.id

  return (
    <div className="fixed inset-0 bg-veil/80 backdrop-blur-sm z-30 flex items-center justify-center p-4" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))', paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }} onClick={tryClose}>
      <div ref={dialogRef} {...dialogProps} aria-label={initial.id ? t('exercises.editExercise') : t('exercises.newExercise')} className="card p-6 w-full max-w-md max-h-[85dvh] overflow-y-auto outline-none" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-2xl mb-4">{initial.id ? t('exercises.editExercise') : t('exercises.newExercise')}</h2>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Field label={t('exercises.name')}>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t('exercises.namePlaceholder')}
              required
              autoFocus
            />
          </Field>

          <Field label={t('exercises.nameHe')}>
            <input
              value={form.nameHe || ''}
              onChange={(e) => setForm({ ...form, nameHe: e.target.value })}
              dir="rtl"
            />
            <p className="text-chalkdim text-xs mt-1">{t('exercises.nameHeHint')}</p>
          </Field>

          {locked && (
            <div className="bg-surface2 rounded-md p-3 flex flex-col gap-2">
              <p className="text-chalkdim text-sm inline-flex items-start gap-1.5">
                <Lock size={14} className="shrink-0 mt-0.5" />
                {t('exercises.lockedExplanation')}
              </p>
              {onCreateVariant && (
                <Button type="button" variant="ghost" onClick={() => onCreateVariant(form)} className="w-fit">
                  {t('exercises.createVariant')}
                </Button>
              )}
            </div>
          )}

          <Field label={t('exercises.category')}>
            <select
              value={form.category}
              disabled={locked}
              onChange={(e) => {
                const category = e.target.value
                setForm({
                  ...form,
                  category,
                  unit: category === 'cardio' ? 'km' : form.unit === 'km' || form.unit === 'mi' ? 'kg' : form.unit,
                })
              }}
            >
              <option value="strength">{t('exercises.catStrength')}</option>
              <option value="mobility">{t('exercises.catMobility')}</option>
              <option value="cardio">{t('exercises.catCardio')}</option>
            </select>
          </Field>

          {!isCardio && (
            <>
              <Field
                label={
                  <>
                    {t('exercises.weightTrackedLabel')} <InfoTip text={t('exercises.weightTrackedTip')} />
                  </>
                }
              >
                <select
                  value={form.timed ? 'timed' : form.bodyweight ? 'bodyweight' : form.unit}
                  // An exercise with history stays locked, except that a
                  // bodyweight move can be flipped to a timed hold and back:
                  // both store the same numbers (the main one is just labelled
                  // seconds instead of reps).
                  disabled={locked && !form.bodyweight}
                  onChange={(e) => {
                    const v = e.target.value
                    if (v === 'timed') setForm({ ...form, bodyweight: true, timed: true })
                    else if (v === 'bodyweight') setForm({ ...form, bodyweight: true, timed: false })
                    else setForm({ ...form, bodyweight: false, timed: false, unit: v })
                  }}
                >
                  {!(locked && form.bodyweight) && <option value="kg">{t('exercises.optKg')}</option>}
                  {!(locked && form.bodyweight) && <option value="lb">{t('exercises.optLb')}</option>}
                  <option value="bodyweight">{t('exercises.optBodyweight')}</option>
                  <option value="timed">{t('exercises.optTimed')}</option>
                </select>
              </Field>

              {form.bodyweight && (
                <Field label={t('exercises.addedWeightUnit')}>
                  <select value={form.unit} disabled={locked} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                    <option value="kg">kg</option>
                    <option value="lb">{t('exercises.optLbShort')}</option>
                  </select>
                </Field>
              )}

              <Field
                label={
                  <>
                    {t('exercises.trackRirLabel')} <InfoTip text={t('exercises.trackRirTip')} />
                  </>
                }
              >
                <select
                  value={form.trackRir ? 'on' : 'off'}
                  onChange={(e) => setForm({ ...form, trackRir: e.target.value === 'on' })}
                >
                  <option value="off">{t('exercises.trackRirOff')}</option>
                  <option value="on">{t('exercises.trackRirOn')}</option>
                </select>
              </Field>

              <Field
                label={
                  <>
                    {t('rest.exerciseLabel')} <InfoTip text={t('rest.exerciseTip')} />
                  </>
                }
              >
                <RestSelect
                  value={form.restSeconds}
                  onChange={(v) => setForm({ ...form, restSeconds: v })}
                  emptyLabel={t('rest.timerDefault')}
                />
              </Field>
            </>
          )}

          {isCardio && (
            <>
              <Field
                label={
                  <>
                    {t('exercises.intensityLabel')} <InfoTip text={t('exercises.intensityTip')} />
                  </>
                }
              >
                <select value={form.intensityType} disabled={locked} onChange={(e) => setForm({ ...form, intensityType: e.target.value })}>
                  <option value="rpe">{t('exercises.optRpe')}</option>
                  <option value="hr_zone">{t('exercises.optHrZone')}</option>
                </select>
              </Field>
              <Field label={t('exercises.distanceUnit')}>
                <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                  <option value="km">{t('exercises.optKm')}</option>
                  <option value="mi">{t('exercises.optMi')}</option>
                </select>
              </Field>
            </>
          )}

          {/* Not a <Field>: that is a <label>, and a tap anywhere on a label
              is passed to its first button, which here plays the clip. */}
          <div className="flex flex-col gap-1.5" id="clip-field">
            <span className="eyebrow">{t('clips.field')}</span>
            {initial.id ? (
              <ClipField
                value={form.clip || ''}
                onChange={(clip) => setForm({ ...form, clip })}
                names={[form.name]}
                label={(lang === 'he' && form.nameHe) || form.name}
              />
            ) : (
              <ClipChooser
                value={form.clip || ''}
                onChange={(clip) => setForm({ ...form, clip })}
                name={form.name}
                nameHe={form.nameHe}
                label={(lang === 'he' && form.nameHe) || form.name}
                error={clipError}
              />
            )}
            <p className="text-chalkdim text-xs mt-1">{initial.id ? t('clips.fieldHint') : t('clips.fieldHintNew')}</p>
          </div>

          <Field label={t('exercises.videoLink')}>
            <input
              type="text"
              inputMode="url"
              dir="ltr"
              value={form.videoUrl}
              onChange={(e) => setForm({ ...form, videoUrl: e.target.value })}
              placeholder={t('exercises.videoPlaceholder')}
            />
          </Field>

          <Field label={t('exercises.notes')}>
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder={t('exercises.notesPlaceholder')}
              rows={2}
            />
          </Field>

          <div className="flex gap-2 justify-end mt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
