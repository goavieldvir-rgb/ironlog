import ExerciseThumb from './ExerciseThumb.jsx'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { Plus, Trash2, ArrowUp, ArrowDown, Library, Video, StickyNote, Link2 } from 'lucide-react'
import { BackChevron } from './DirectionalIcon.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { useCollection, addRoutine, updateRoutine, addExercise, updateExercise } from '../lib/db.js'
import { Button, Card, Field } from './ui.jsx'
import ExercisePicker from './ExercisePicker.jsx'
import ExerciseSelect from './ExerciseSelect.jsx'
import { normalizeVideoUrl, safeVideoUrl } from '../lib/url.js'
import { ExerciseModal, emptyExerciseForm } from './ExerciseLibrary.jsx'
import { InfoTip } from './InfoTip.jsx'
import Tour, { useFirstTour } from './Tour.jsx'
import { disambiguateLabels } from '../lib/disambiguate.js'
import { useScrollLock } from '../lib/scrollLock.js'
import RestSelect from './RestSelect.jsx'
import { cleanRest, formatRest } from '../lib/rest.js'
import { clearRoutineDraft, loadRoutineDraft, saveRoutineDraft } from '../lib/routineDraft.js'

export default function RoutineBuilder() {
  const { effectiveUid } = useAdmin()
  const { user } = useAuth()
  const { t, lang } = useLanguage()
  const { toast, confirm } = useFeedback()
  const { id } = useParams()
  const navigate = useNavigate()
  const [exercises, , refreshExercises] = useCollection(effectiveUid, 'exercises', 'name', 'asc')
  const [routines, loading] = useCollection(effectiveUid, 'routines', 'created_at', 'desc', { fresh: true })
  const [picking, setPicking] = useState(false)
  const [creatingCustom, setCreatingCustom] = useState(false)

  const existing = useMemo(() => routines.find((r) => r.id === id), [routines, id])

  const [name, setName] = useState('')
  const [category, setCategory] = useState('strength')
  const [items, setItems] = useState([])
  const [pickId, setPickId] = useState('')
  const [saving, setSaving] = useState(false)

  // What the form looked like when it was loaded (or empty for a new one) —
  // anything different is an unsaved change worth a confirm before leaving.
  const baseline = useRef(JSON.stringify({ name: '', category: 'strength', items: [] }))
  const savedRef = useRef(false)

  // An unsaved routine is kept in this browser (per signed-in account, per
  // person it is built for, per routine) and offered again on return.
  const draftOwner = user?.uid && effectiveUid ? `${user.uid}:${effectiveUid}` : null
  const draftKey = id || 'new'
  const draftTag = draftOwner ? `${draftOwner}|${draftKey}` : null
  // The draft the form was last filled from; autosave waits for it, so a form
  // never writes into another routine's (or account's) slot.
  const [readyTag, setReadyTag] = useState(null)
  const [restored, setRestored] = useState(false)
  const loadedTag = useRef(null)

  useEffect(() => {
    if (id && !existing) return // still loading
    if (!draftOwner) return
    // A refresh of the saved routine never overwrites what is being edited.
    const fresh = loadedTag.current !== draftTag
    if (!fresh && JSON.stringify({ name, category, items }) !== baseline.current) return
    const base = id
      ? { name: existing.name, category: existing.category, items: existing.exercises || [] }
      : { name: '', category: 'strength', items: [] }
    baseline.current = JSON.stringify(base)
    const d = loadRoutineDraft(draftOwner, draftKey)
    const useDraft = !!d && JSON.stringify({ name: d.name, category: d.category, items: d.items }) !== baseline.current
    const v = useDraft ? d : base
    setName(v.name)
    setCategory(v.category)
    setItems(v.items)
    if (fresh) setRestored(useDraft)
    loadedTag.current = draftTag
    setReadyTag(draftTag)
  }, [existing, id, draftOwner, draftKey])

  const dirty = !savedRef.current && JSON.stringify({ name, category, items }) !== baseline.current

  // Keep the draft in step with the form; nothing to keep once it matches
  // what is saved.
  useEffect(() => {
    if (!draftTag || readyTag !== draftTag || savedRef.current) return
    if (dirty) saveRoutineDraft(draftOwner, draftKey, { name, category, items })
    else clearRoutineDraft(draftOwner, draftKey)
  }, [readyTag, draftTag, dirty, name, category, items, draftOwner, draftKey])

  async function discardDraft() {
    const ok = await confirm({ title: t('routines.leaveTitle'), body: t('routines.leaveBody'), confirmLabel: t('routines.leaveConfirm'), danger: true })
    if (!ok) return
    const base = JSON.parse(baseline.current)
    clearRoutineDraft(draftOwner, draftKey)
    setName(base.name)
    setCategory(base.category)
    setItems(base.items)
    setRestored(false)
  }

  // Closing the tab or reloading with unsaved work also asks first.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  async function leave(e) {
    e?.preventDefault()
    if (dirty) {
      const ok = await confirm({
        title: t('routines.leaveTitle'),
        body: t('routines.leaveBody'),
        confirmLabel: t('routines.leaveConfirm'),
        danger: true,
      })
      if (!ok) return
    }
    savedRef.current = true
    clearRoutineDraft(draftOwner, draftKey)
    navigate('/routines')
  }

  // A routine holds one category (the weekly plan has one slot per category,
  // and the logging screen shows sets x reps or minutes by category), so
  // switching never leaves exercises of the old one behind unasked: it asks,
  // and only removes them on a yes.
  const itemCategory = (it) => exercises.find((e) => e.id === it.exerciseId)?.category || (it.category === 'cardio' ? 'cardio' : null)
  // Cardio items are timed, the others are sets and reps: never mixed.
  const fitsCategory = (it, cat) => {
    const own = itemCategory(it)
    return (!own || own === cat) && (it.category === 'cardio') === (cat === 'cardio')
  }
  async function changeCategory(next) {
    if (next === category) return
    const misfits = items.filter((it) => !fitsCategory(it, next))
    if (misfits.length) {
      const label = { strength: t('tabs.strength'), mobility: t('tabs.mobility'), cardio: t('tabs.cardio') }[next]
      const ok = await confirm({
        title: t('routines.switchCategoryTitle', { category: label }),
        body: t('routines.switchCategoryBody', { category: label }),
        confirmLabel: t('routines.switchCategoryConfirm'),
        cancelLabel: t('routines.switchCategoryKeep'),
        danger: true,
      })
      if (!ok) return
      setItems(items.filter((it) => fitsCategory(it, next)))
    }
    setCategory(next)
  }

  const availableExercises = exercises.filter((e) => e.category === category)
  const availableExerciseLabels = disambiguateLabels(availableExercises, (e) => (lang === 'he' && e.name_he) || e.name, t)
  const isCardio = category === 'cardio'
  const categoryLabel = { strength: t('tabs.strength'), mobility: t('tabs.mobility'), cardio: t('tabs.cardio') }[category]

  function makeItem(ex) {
    if (isCardio) {
      return {
        exerciseId: ex.id,
        name: ex.name,
        unit: ex.unit,
        category: 'cardio',
        intensityType: ex.intensity_type || ex.intensityType || 'rpe',
        videoUrl: ex.video_url || ex.videoUrl || '',
        targetDuration: 20,
        targetIntensity: ex.intensity_type === 'hr_zone' ? 3 : 5,
      }
    }
    return {
      exerciseId: ex.id,
      name: ex.name,
      unit: ex.unit,
      bodyweight: !!ex.bodyweight,
      timed: !!ex.timed,
      videoUrl: ex.video_url || ex.videoUrl || '',
      targetSets: 3,
      targetReps: ex.timed ? 30 : 10, // seconds for a timed hold
    }
  }

  function addItem() {
    const ex = exercises.find((e) => e.id === pickId)
    if (!ex) return
    setItems([...items, makeItem(ex)])
    setPickId('')
  }

  async function addFromLibrary(g) {
    let ex = exercises.find((e) => e.name.toLowerCase() === g.name.toLowerCase())
    if (!ex) {
      ex = await addExercise(effectiveUid, {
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
      refreshExercises()
    }
    setItems((prev) => [...prev, makeItem(ex)])
  }

  // Bulk-toggles RIR tracking for every strength/bodyweight exercise
  // currently in this routine (cardio already has its own effort metric,
  // so it's excluded) — updates each exercise's own setting, same as
  // toggling it individually in Exercises, just all at once.
  const rirEligibleIds = [...new Set(items.filter((it) => it.category !== 'cardio').map((it) => it.exerciseId))]
  const rirEligibleExercises = rirEligibleIds.map((id) => exercises.find((e) => e.id === id)).filter(Boolean)
  const allRirOn = rirEligibleExercises.length > 0 && rirEligibleExercises.every((e) => e.track_rir)

  // Demo videos belong to the exercise, not to this routine — setting one
  // here updates the exercise itself, so it shows up everywhere that
  // exercise appears (while logging, in past sessions, in My exercises).
  const [videoFor, setVideoFor] = useState(null)
  const [videoUrl, setVideoUrl] = useState('')
  const [videoSaving, setVideoSaving] = useState(false)
  useScrollLock(videoFor != null)

  function openVideo(exerciseId) {
    const ex = exercises.find((e) => e.id === exerciseId)
    setVideoUrl(ex?.video_url || '')
    setVideoFor(exerciseId)
  }

  async function saveVideo() {
    setVideoSaving(true)
    try {
      await updateExercise(effectiveUid, videoFor, { videoUrl: normalizeVideoUrl(videoUrl) })
      refreshExercises()
      setVideoFor(null)
      toast(t('feedback.saved'))
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      setVideoSaving(false)
    }
  }

  async function setRirForRoutine(enable) {
    try {
      await Promise.all(rirEligibleIds.map((id) => updateExercise(effectiveUid, id, { trackRir: enable })))
      toast(enable ? t('routines.rirOnDone') : t('routines.rirOffDone'))
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      refreshExercises()
    }
  }

  function updateItem(i, patch) {
    setItems(items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)))
  }

  function removeItem(i) {
    setItems(items.filter((_, idx) => idx !== i))
  }

  function move(i, dir) {
    const j = i + dir
    if (j < 0 || j >= items.length) return
    const copy = [...items]
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
    setItems(copy)
  }

  // Target sets 1 to 20 (strength and mobility); minutes at least 1 and effort
  // 1 up to the scale's top (10 RPE, 5 heart-rate zone) for cardio. A saved
  // item with no value is shown, and checked, as the builder's default.
  const effortMax = (it) => (it.intensityType === 'hr_zone' ? 5 : 10)
  const itemInvalid = (it) =>
    isCardio
      ? !((it.targetDuration ?? 20) >= 1 && (it.targetIntensity ?? 5) >= 1 && (it.targetIntensity ?? 5) <= effortMax(it))
      : !((it.targetSets ?? 3) !== '' && Number.isInteger(Number(it.targetSets ?? 3)) && Number(it.targetSets ?? 3) >= 1 && Number(it.targetSets ?? 3) <= 20)
  const hasInvalid = items.some(itemInvalid)

  async function handleSave() {
    if (!name.trim() || items.length === 0 || hasInvalid) return
    setSaving(true)
    try {
      // Drop the optional coach fields when empty, and a superset link on the
      // last item (nothing to link to), so routines stay free of dead keys.
      const cleaned = items.map((it, i) => {
        const { coachNote, targetRir, supersetWithNext, restSeconds, ...rest } = it
        const note = (coachNote || '').trim()
        const rir = targetRir === '' || targetRir == null ? null : Number(targetRir)
        const restSecs = it.category === 'cardio' || isCardio ? null : cleanRest(restSeconds)
        return {
          ...rest,
          ...(restSecs != null ? { restSeconds: restSecs } : {}),
          ...(note ? { coachNote: note } : {}),
          ...(rir != null && isFinite(rir) ? { targetRir: Math.min(5, Math.max(0, rir)) } : {}),
          ...(supersetWithNext && i < items.length - 1 ? { supersetWithNext: true } : {}),
        }
      })
      const payload = { name: name.trim(), category, exercises: cleaned }
      if (id) {
        await updateRoutine(effectiveUid, id, payload)
      } else {
        await addRoutine(effectiveUid, payload)
      }
      toast(t('routines.routineSaved'))
      savedRef.current = true
      clearRoutineDraft(draftOwner, draftKey)
      navigate('/routines')
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  // First new routine: what each part of the form is for.
  const [tourOpen, closeTour] = useFirstTour('builder', !id && !loading)
  const tourSteps = ['name', 'category', 'catalogue', 'save'].map((k) => ({ target: `b-${k}`, ...t(`tour.b.${k}`) }))

  if (id && !loading && !existing) {
    return <p className="text-chalkdim">{t('routines.notFound')}</p>
  }

  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      {tourOpen && <Tour steps={tourSteps} onClose={closeTour} />}
      <Link to="/routines" onClick={leave} className="text-chalkdim text-sm inline-flex items-center gap-1 hover:text-chalk w-fit min-h-11">
        <BackChevron size={15} /> {t('routines.title')}
      </Link>

      <h1 className="text-3xl">{id ? t('routines.editTitle') : t('routines.buildTitle')}</h1>

      {restored && (
        <div className="flex items-center justify-between gap-2 flex-wrap bg-surface2 rounded-md p-2.5" role="status">
          <span className="text-sm text-chalkdim">{t('routines.draftRestored')}</span>
          <Button type="button" variant="ghost" onClick={discardDraft}>
            {t('routines.leaveConfirm')}
          </Button>
        </div>
      )}

      <Card className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div data-tour="b-name">
          <Field label={t('routines.routineName')}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('routines.routineNamePlaceholder')} required />
          </Field>
          </div>
          <div data-tour="b-category">
          <Field
            label={
              <>
                {t('routines.category')} <InfoTip text={t('routines.categoryTip')} />
              </>
            }
          >
            <select value={category} onChange={(e) => changeCategory(e.target.value)}>
              <option value="strength">{t('tabs.strength')}</option>
              <option value="mobility">{t('exercises.catMobility')}</option>
              <option value="cardio">{t('tabs.cardio')}</option>
            </select>
          </Field>
          </div>
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="eyebrow">{t('routines.exercisesInRoutine')}</h2>

        {rirEligibleIds.length > 0 && (
          <div className="flex items-center justify-between gap-2 flex-wrap bg-surface2 rounded-md p-2.5">
            <span className="text-sm text-chalkdim inline-flex items-center gap-1">
              {t('routines.rirForAll')} <InfoTip text={t('routines.rirForAllTip')} />
            </span>
            <Button type="button" variant="ghost" onClick={() => setRirForRoutine(!allRirOn)}>
              {allRirOn ? t('routines.rirTurnOff') : t('routines.rirTurnOn')}
            </Button>
          </div>
        )}

        {items.length === 0 && (
          <p className="text-chalkdim text-sm">{t('routines.noExercisesAdded')}</p>
        )}

        <div className="flex flex-col gap-2">
          {items.map((it, i) => (
            <div
              key={i}
              className={`relative flex flex-col gap-1 bg-surface2 rounded-md p-2.5 ${
                // Same edge and connector as superset cards on the workout screen.
                (it.supersetWithNext && i < items.length - 1) || items[i - 1]?.supersetWithNext ? 'border-s-[3px] border-s-chalkdim/50' : ''
              }`}
            >
              {it.supersetWithNext && i < items.length - 1 && (
                <span className="absolute -start-[3px] top-full w-[3px] h-2 bg-chalkdim/50" aria-hidden="true" />
              )}
              {/* Name and video button on their own line, so a long exercise
                  name wraps instead of being cut to a few letters. */}
              <div className="flex items-center gap-2.5">
              {(() => {
                const found = exercises.find((e) => e.id === it.exerciseId)
                const label = (lang === 'he' && found?.name_he) || found?.name || it.name
                return (
                  <>
                    <ExerciseThumb
                      size={40}
                      chosen={found?.clip}
                      names={[found?.name, it.name]}
                      videoUrl={found?.video_url || it.videoUrl}
                      label={label}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="break-words">{label}</p>
                    </div>
                  </>
                )
              })()}
              <button
                type="button"
                onClick={() => openVideo(it.exerciseId)}
                title={t('routines.videoFor')} aria-label={t('routines.videoFor')}
                className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded hover:bg-ink shrink-0 ${
                  exercises.find((e) => e.id === it.exerciseId)?.video_url ? 'text-brass' : 'text-chalkdim hover:text-chalk'
                }`}
              >
                <Video size={15} />
              </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
              {isCardio ? (
                <>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={it.targetDuration ?? 20}
                    onChange={(e) => updateItem(i, { targetDuration: e.target.value === '' ? '' : Number(e.target.value) })}
                    className="w-16 text-center num"
                    title={t('routines.targetDuration')}
                  />
                  <span className="text-chalkdim text-xs">{t('routines.minLabel')}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={effortMax(it)}
                    value={it.targetIntensity ?? 5}
                    onChange={(e) => updateItem(i, { targetIntensity: e.target.value === '' ? '' : Number(e.target.value) })}
                    className="w-14 text-center num"
                    title={it.intensityType === 'hr_zone' ? t('routines.targetHrZone') : t('routines.targetIntensity')}
                  />
                  <span className="text-chalkdim text-xs">{it.intensityType === 'hr_zone' ? t('exercises.hrZone') : t('exercises.rpe')}</span>
                </>
              ) : (
                <>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={it.targetSets ?? 3}
                    max={20}
                    onChange={(e) => updateItem(i, { targetSets: e.target.value === '' ? '' : Number(e.target.value) })}
                    className="w-14 text-center num"
                    title={t('routines.targetSets')}
                    aria-label={t('routines.targetSets')}
                  />
                  <span className="text-chalkdim text-xs">{t('routines.setsUnit')} ×</span>
                  {/* Reps can be a range like 8-12, so only seconds get the digits-only keyboard. */}
                  <input
                    inputMode={it.timed ? 'numeric' : undefined}
                    aria-label={it.timed ? t('routines.targetSeconds') : t('routines.targetReps')}
                    value={it.targetReps}
                    onChange={(e) => updateItem(i, { targetReps: e.target.value })}
                    className="w-16 text-center num"
                    title={it.timed ? t('routines.targetSeconds') : t('routines.targetReps')}
                    placeholder={it.timed ? '30' : '10'}
                  />
                  <span className="text-chalkdim text-xs">{it.timed ? t('routines.secUnit') : t('routines.repsUnit')}</span>
                  {category === 'strength' && !it.timed && (
                    <>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={5}
                        value={it.targetRir ?? ''}
                        onChange={(e) => updateItem(i, { targetRir: e.target.value === '' ? '' : Math.min(5, Math.max(0, Number(e.target.value))) })}
                        className="w-14 text-center num ms-1"
                        title={t('routines.targetRir')}
                        aria-label={t('routines.targetRir')}
                        placeholder="–"
                      />
                      <span className="text-chalkdim text-xs">{t('routines.rirShort')}</span>
                    </>
                  )}
                  {/* Rest after each set of this exercise. Empty falls back to
                      the exercise's own default, then the timer's last length. */}
                  {(() => {
                    const exRest = cleanRest(exercises.find((e) => e.id === it.exerciseId)?.rest_seconds)
                    return (
                      <RestSelect
                        compact
                        value={it.restSeconds}
                        onChange={(v) => updateItem(i, { restSeconds: v })}
                        emptyLabel={exRest != null ? t('rest.exerciseDefault', { time: formatRest(exRest) }) : t('rest.timerDefault')}
                        className="text-sm num ms-1 max-w-[9.5rem]"
                      />
                    )
                  })()}
                </>
              )}
              <div className="flex items-center ms-auto">
                <button onClick={() => move(i, -1)} title={t('sessionCard.moveUp')} aria-label={t('sessionCard.moveUp')} className="inline-flex items-center justify-center min-w-[40px] min-h-[44px] text-chalkdim hover:text-chalk disabled:opacity-30" disabled={i === 0}>
                  <ArrowUp size={15} />
                </button>
                <button
                  onClick={() => move(i, 1)}
                  title={t('sessionCard.moveDown')}
                  aria-label={t('sessionCard.moveDown')}
                  className="inline-flex items-center justify-center min-w-[40px] min-h-[44px] text-chalkdim hover:text-chalk disabled:opacity-30"
                  disabled={i === items.length - 1}
                >
                  <ArrowDown size={15} />
                </button>
                <button onClick={() => removeItem(i)} title={t('common.remove')} aria-label={t('common.remove')} className="inline-flex items-center justify-center min-w-[40px] min-h-[44px] text-chalkdim hover:text-irontext">
                  <Trash2 size={15} />
                </button>
              </div>
              </div>
              {itemInvalid(it) && (
                <p className="text-sm text-irontext" role="alert">
                  {t(isCardio ? 'routines.cardioInvalid' : 'routines.setsInvalid', { max: effortMax(it) })}
                </p>
              )}
              {/* Optional coach extras: a cue shown on the workout screen, and a
                  link to the next exercise. Collapsed to a link until used. */}
              {it.coachNote == null ? (
                <button
                  type="button"
                  onClick={() => updateItem(i, { coachNote: '' })}
                  className="inline-flex items-center gap-1 text-xs text-brass hover:underline w-fit min-h-[32px]"
                >
                  <StickyNote size={12} /> {t('routines.addNote')}
                </button>
              ) : (
                <textarea
                  rows={2}
                  ref={(el) => {
                    if (el) {
                      el.style.height = 'auto'
                      el.style.height = `${el.scrollHeight}px`
                    }
                  }}
                  value={it.coachNote}
                  onChange={(e) => updateItem(i, { coachNote: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                  maxLength={140}
                  className="w-full text-sm resize-none overflow-hidden"
                  placeholder={t('routines.coachNotePlaceholder')}
                  aria-label={t('routines.coachNoteLabel')}
                />
              )}
              {i < items.length - 1 && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!it.supersetWithNext}
                  onClick={() => updateItem(i, { supersetWithNext: !it.supersetWithNext })}
                  className={`inline-flex items-center gap-1.5 text-xs w-fit min-h-[32px] ${it.supersetWithNext ? 'text-brass' : 'text-chalkdim hover:text-chalk'}`}
                >
                  <Link2 size={12} />
                  <span className={`inline-block w-3.5 h-3.5 rounded-sm border ${it.supersetWithNext ? 'bg-brass border-brass' : 'border-line'}`} aria-hidden="true" />
                  {t('routines.supersetNext')}
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex gap-2 items-end pt-2 border-t border-line flex-wrap">
          <Field label={t('routines.yourExercisesLabel')(categoryLabel)}>
            <ExerciseSelect
              value={pickId}
              onChange={setPickId}
              options={availableExercises.map((e, i) => ({ id: e.id, label: availableExerciseLabels[i] }))}
              placeholder={t('routines.chooseAlreadyAdded')}
              className="w-full sm:w-72"
            />
          </Field>
          <Button type="button" variant="ghost" onClick={addItem} disabled={!pickId}>
            <Plus size={16} /> {t('common.add')}
          </Button>
          <Button type="button" variant="brass" data-tour="b-catalogue" onClick={() => setPicking(true)}>
            <Library size={16} /> {t('routines.browseLibrary')}
          </Button>
        </div>
        {availableExercises.length === 0 && (
          <p className="text-chalkdim text-xs">{t('routines.nothingInList')(categoryLabel)}</p>
        )}
      </Card>

      {videoFor && (
        <div className="fixed inset-0 bg-veil/80 backdrop-blur-sm z-30 flex items-center justify-center p-4" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))', paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }} onClick={() => setVideoFor(null)}>
          <div className="card p-6 w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-xl mb-1">{t('routines.videoTitle')}</h2>
            <p className="text-chalkdim text-sm mb-4">{t('routines.videoBody')}</p>
            <Field label={t('exercises.videoLink')}>
              <input
                type="text"
                inputMode="url"
                dir="ltr"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder={t('exercises.videoPlaceholder')}
                className="w-full"
              />
            </Field>
            {safeVideoUrl(normalizeVideoUrl(videoUrl)) && (
              <a href={safeVideoUrl(normalizeVideoUrl(videoUrl))} target="_blank" rel="noreferrer" className="text-brass text-sm hover:underline mt-2 inline-block">
                {t('routines.videoPreview')}
              </a>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <Button type="button" variant="ghost" onClick={() => setVideoFor(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="button" onClick={saveVideo} disabled={videoSaving}>
                {t('common.save')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {picking && (
        <ExercisePicker
          existingNames={exercises.map((e) => e.name)}
          onAdd={addFromLibrary}
          lockCategory={category}
          onCreateCustom={() => {
            setPicking(false)
            setCreatingCustom(true)
          }}
          onClose={() => setPicking(false)}
        />
      )}

      {creatingCustom && (
        <ExerciseModal
          initial={{ ...emptyExerciseForm, category }}
          existingExercises={exercises}
          onClose={() => setCreatingCustom(false)}
          onSave={async (data) => {
            const ex = await addExercise(effectiveUid, data)
            refreshExercises()
            setItems((prev) => [...prev, makeItem(ex)])
            setCreatingCustom(false)
          }}
        />
      )}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={leave}>
          {t('common.cancel')}
        </Button>
        <Button onClick={handleSave} data-tour="b-save" disabled={saving || !name.trim() || items.length === 0 || hasInvalid}>
          {saving ? t('common.saving') : t('routines.saveRoutine')}
        </Button>
      </div>
      {(!name.trim() || items.length === 0) && <p className="text-chalkdim text-xs text-end -mt-3">{t('routines.saveHint')}</p>}
    </div>
  )
}
