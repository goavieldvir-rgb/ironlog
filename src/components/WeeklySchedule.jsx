import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { Play, CalendarDays, Check, Pencil } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { setScheduleDay } from '../lib/db.js'
import { sessionTitle } from '../lib/names.js'
import { Button, Field } from './ui.jsx'
import { toLocalISODate } from '../lib/dates.js'
import { InfoTip } from './InfoTip.jsx'
import { useScrollLock } from '../lib/scrollLock.js'
import { useDialog } from './Modal.jsx'
import SheetGrabber from './SheetGrabber.jsx'
import { useSheetDrag } from '../lib/useSheetDrag.js'
import { useBackToClose } from '../lib/useBackToClose.js'
import Tour, { useFirstTour } from './Tour.jsx'

// 0 = Sunday ... 6 = Saturday — matches JS's native Date.getDay() and the
// weekly_schedule table's day_of_week column directly.
const DAYS = [0, 1, 2, 3, 4, 5, 6]
const SLOTS = [0, 1, 2]
const SLOT_LABEL_KEYS = ['slotMobility', 'slotStrength', 'slotCardio']

// `schedule` is loaded by Dashboard (it also drives the "Start today's
// workout" button), so both always agree and an edit here refreshes both.
//
// `coach` is the coach's view of a trainee (their page under People): the
// whole week is listed so it reads at a glance, tapping a day opens the same
// editor the trainee uses (same slots, same rules), and nothing starts a
// workout. `readOnly` shows the plan without the editor.
export default function WeeklySchedule({ effectiveUid, routines, routinesLoading = false, sessions = [], schedule, scheduleLoading = false, refreshSchedule, openRequest = null, coach = false, readOnly = false }) {
  const { t } = useLanguage()
  const { toast, confirm } = useFeedback()
  const navigate = useNavigate()

  // One panel for a day, in one of two modes. Tapping a day always opens
  // it — nothing starts a workout on its own — and starting is an explicit
  // button inside.
  const [openDay, setOpenDay] = useState(null)
  const [mode, setMode] = useState('view')
  // Unsaved edits, per day. Switching days in "Edit week" used to reload
  // the next day's slots over the top of your changes, so editing Monday,
  // then tapping Tuesday, silently threw Monday away. Now every day you
  // touch keeps its edits until Save (which saves them all) or Cancel.
  const [pending, setPending] = useState({})
  // What was just saved, shown straight away while the fresh copy of the
  // plan loads — otherwise the old routines flashed back for a moment
  // after tapping Save.
  const [justSaved, setJustSaved] = useState({})
  useEffect(() => setJustSaved({}), [schedule])
  const [showOther, setShowOther] = useState(false)
  const [saving, setSaving] = useState(false)

  const today = new Date().getDay()
  // Until the plan and routines arrive, every day would read "Rest day" and
  // then flip — show a quiet placeholder instead. Only before the first load
  // finishes: a later refresh (after Save) keeps showing the current plan.
  const loadedFor = useRef(null)
  if (!scheduleLoading && !routinesLoading) loadedFor.current = effectiveUid
  const planLoading = loadedFor.current !== effectiveUid

  // The plan and the log stay separate — a plan isn't a claim about what
  // happened — but showing nothing at all meant a day you'd already
  // trained still read "Rest day". So the plan is what it was, with a tick
  // for what was actually logged this week.
  const weekDates = (() => {
    const base = new Date()
    base.setDate(base.getDate() - base.getDay()) // back to Sunday
    return DAYS.map((dow) => {
      const d = new Date(base)
      d.setDate(base.getDate() + dow)
      return toLocalISODate(d)
    })
  })()

  function loggedOnDay(dow) {
    return sessions.filter((s) => s.date === weekDates[dow])
  }
  useScrollLock(openDay != null)
  const panelRef = useRef(null)
  const dialogProps = useDialog(openDay != null, () => backdropClose(), panelRef)
  useBackToClose(openDay != null, () => backdropClose())
  const drag = useSheetDrag(() => backdropClose(), { canClose: () => !(mode === 'edit' && dirtyDays.length > 0) })

  // The home screen can ask for a day's panel (the rest-day card's link).
  useEffect(() => {
    if (openRequest) {
      openDayPanel(openRequest.day)
      // "Train anyway" lands straight on the routine list — no second tap.
      if (openRequest.other) setShowOther(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest])

  // Every routine actually assigned to a day, across all 3 slots, in
  // slot order — filters out empty slots entirely, so an empty slot 1
  // with something in slot 2 doesn't show as a confusing gap.
  function routinesForDay(dow) {
    return savedSlots(dow)
      .map((id) => (id ? routines.find((r) => r.id === id) || null : null))
      .filter(Boolean)
  }

  function savedSlots(dow) {
    if (justSaved[dow]) return justSaved[dow]
    // A deleted routine's id would show as "Empty" yet still be resent, so
    // unknown ids become ''. Skip the check until routines have loaded.
    return SLOTS.map((slot) => {
      const id = schedule.find((s) => s.day_of_week === dow && s.slot === slot)?.routine_id || ''
      return id && (routinesLoading || routines.some((r) => r.id === id)) ? id : ''
    })
  }
  const pickIds = openDay == null ? ['', '', ''] : pending[openDay] || savedSlots(openDay)
  const dirtyDays = Object.keys(pending)
    .map(Number)
    .filter((dow) => pending[dow].some((id, slot) => id !== savedSlots(dow)[slot]))

  function setPick(slot, id) {
    setPending((prev) => ({ ...prev, [openDay]: pickIds.map((v, i) => (i === slot ? id : v)) }))
  }

  function openDayPanel(dow, startMode = 'view') {
    setPending({})
    setShowOther(false)
    setMode(startMode)
    setOpenDay(dow)
  }

  function switchDay(dow) {
    setShowOther(false)
    setOpenDay(dow)
  }

  function close() {
    setOpenDay(null)
    setShowOther(false)
    setMode('view')
    setPending({})
  }

  // Tapping outside closes the panel, but never on top of unsaved edits —
  // that's what Cancel is for.
  function backdropClose() {
    if (mode === 'edit' && dirtyDays.length > 0) return
    close()
  }

  async function saveDay() {
    setSaving(true)
    try {
      // Days and slots are independent rows, so save them together.
      await Promise.all(
        dirtyDays.flatMap((dow) => SLOTS.map((slot) => setScheduleDay(effectiveUid, dow, slot, pending[dow][slot] || null))),
      )
      setJustSaved((prev) => ({ ...prev, ...Object.fromEntries(dirtyDays.map((d) => [d, pending[d]])) }))
      setPending({})
      refreshSchedule?.()
      toast(t('feedback.saved'))
      // The coach's view has no day panel to go back to (it would offer to
      // start the trainee's workout), so saving closes the editor.
      if (coach) close()
      else setMode('view')
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  function startRoutine(id) {
    close()
    navigate(`/workout/${id}`)
  }

  // Another day's workout can be started too, after a quick heads-up that
  // it will be logged as today's session (the plan itself is untouched).
  async function startOtherDay(r, dow) {
    const day = t(`dashboard.day${dow}`)
    const ok = await confirm({
      title: t('dashboard.otherDayTitle', { day }),
      body: t('dashboard.otherDayBody', { day, name: r.name }),
      confirmLabel: t('dashboard.otherDayConfirm'),
    })
    if (ok) startRoutine(r.id)
  }

  const dayRoutines = openDay == null ? [] : routinesForDay(openDay)
  const isTodayOpen = openDay === today

  // First time the week editor opens: pick a day, fill its slots, save.
  const [tourOpen, closeTour] = useFirstTour('week', !coach && openDay != null && mode === 'edit')
  const tourSteps = ['days', 'slots', 'save'].map((k) => ({ target: `w-${k}`, ...t(`tour.w.${k}`) }))

  return (
    <div className="relative flex flex-col gap-2">
      {tourOpen && openDay != null && mode === 'edit' && <Tour steps={tourSteps} onClose={closeTour} />}
      {coach ? (
        <CoachWeek
          t={t}
          today={today}
          weekDates={weekDates}
          planLoading={planLoading}
          hasRoutines={routines.length > 0}
          readOnly={readOnly}
          routinesForDay={routinesForDay}
          loggedOnDay={loggedOnDay}
          onEdit={(dow) => openDayPanel(dow, 'edit')}
        />
      ) : (
      <>
      <button
        type="button"
        onClick={() => openDayPanel(today, 'edit')}
        aria-label={t('dashboard.editWeek')}
        title={t('dashboard.editWeek')}
        className="press absolute end-0 -top-[60px] w-11 h-11 rounded-full flex items-center justify-center text-chalkdim hover:text-chalk bg-surface"
      >
        <Pencil size={17} aria-hidden="true" />
      </button>

      <div className="grid grid-cols-7 gap-1">
        {DAYS.map((dow) => {
          const isToday = dow === today
          const logged = loggedOnDay(dow).length > 0
          const dateNum = Number(weekDates[dow].slice(8))
          return (
            <button
              key={dow}
              type="button"
              onClick={() => openDayPanel(dow)}
              aria-label={`${t(`dashboard.day${dow}`)} ${dateNum}${logged ? ` · ${t('dashboard.alreadyLogged')}` : ''}`}
              aria-current={isToday ? 'date' : undefined}
              className="press flex flex-col items-center gap-2 min-h-11 py-1"
            >
              <span className="text-xs leading-4 text-chalkdim">{t(`dashboard.dayShort${dow}`).charAt(0)}</span>
              <span
                className={`w-9 h-9 rounded-full flex items-center justify-center text-[0.9375rem] tabular-nums ${
                  isToday ? 'bg-chalk text-ink font-semibold' : logged ? 'bg-surface2 text-chalk font-medium' : 'text-chalkdim font-medium'
                }`}
              >
                {dateNum}
              </span>
              <span className={`w-1 h-1 rounded-full ${logged ? 'bg-accent' : 'bg-transparent'}`} aria-hidden="true" />
            </button>
          )
        })}
      </div>
      </>
      )}

      {/* Rendered at the top level of the page so nothing it sits inside
          (a card, a pressed row) can shift or clip the panel. */}
      {openDay != null && createPortal(
        <div className="fixed inset-0 bg-veil/80 backdrop-blur-sm z-40 flex items-end sm:items-center justify-center p-0 sm:p-4" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))' }} onClick={backdropClose}>
          <div
            ref={(el) => { panelRef.current = el; drag.panelRef.current = el }}
            {...dialogProps}
            aria-label={t(`dashboard.day${openDay}`)}
            className="card p-6 pt-0 sm:pt-6 w-full max-w-none sm:max-w-sm max-h-[85dvh] overflow-y-auto rounded-t-[28px] rounded-b-none sm:rounded-[20px] outline-none"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 0px))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <SheetGrabber drag={drag} className="-mx-6" />
            <div className="flex items-center justify-between gap-2 mb-4" {...drag.handleProps}>
              <h2 className="text-xl inline-flex items-center gap-2">
                {t(`dashboard.day${openDay}`)}
                {isTodayOpen && <span className="eyebrow">{t('dashboard.today')}</span>}
              </h2>
              {mode === 'view' && (
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className="hit text-chalkdim text-xs hover:text-chalk inline-flex items-center gap-1 shrink-0"
                >
                  {t('dashboard.editDay')}
                </button>
              )}
            </div>

            {mode === 'view' ? (
              <>
                {dayRoutines.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {dayRoutines.map((r) => (
                      <Button
                        key={r.id}
                        type="button"
                        variant={isTodayOpen ? undefined : 'subtle'}
                        onClick={() => (isTodayOpen ? startRoutine(r.id) : startOtherDay(r, openDay))}
                        className="justify-between min-h-[44px]"
                      >
                        <span className="truncate">{r.name}</span>
                        <Play size={15} className="shrink-0" />
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="text-chalkdim text-sm">{isTodayOpen ? t('dashboard.restDayToday') : t('dashboard.restDayPlanned')}</p>
                )}

                {loggedOnDay(openDay).length > 0 && (
                  <div className="mt-4 pt-4 border-t border-overlay/[0.06] flex flex-col gap-1.5">
                    <p className="eyebrow">{t('dashboard.alreadyLogged')}</p>
                    {loggedOnDay(openDay).map((s) => (
                      <Link
                        key={s.id}
                        to={`/history/${s.id}`}
                        onClick={close}
                        className="text-sm text-chalk hover:text-chalkdim truncate inline-flex items-center gap-1.5"
                      >
                        <Check size={14} className="text-chalkdim shrink-0" />
                        {sessionTitle(s, t)}
                      </Link>
                    ))}
                  </div>
                )}

                {/* Life happens — a meeting moves leg day to Thursday. You
                    can train anything today without touching the plan,
                    which stays as it is for next week. */}
                {isTodayOpen && (
                  <div className="mt-4 pt-4 border-t border-overlay/[0.06]">
                    {showOther ? (
                      <div className="flex flex-col gap-2">
                        <p className="text-chalkdim text-xs">{t('dashboard.startAnythingHint')}</p>
                        {routines.length === 0 && <p className="text-chalkdim text-sm">{t('dashboard.noRoutinesYet')}</p>}
                        {routines.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => startRoutine(r.id)}
                            className="press-row w-full text-start rounded-[10px] bg-surface2 hover:bg-surface2/70 px-3 py-2.5 text-sm flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{r.name}</span>
                            <Play size={14} className="shrink-0 text-chalkdim" />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowOther(true)}
                        className="press text-chalk text-sm min-h-11 inline-flex items-center gap-1.5"
                      >
                        <CalendarDays size={14} />
                        {dayRoutines.length > 0 ? t('dashboard.startSomethingElse') : t('dashboard.trainAnyway')}
                      </button>
                    )}
                  </div>
                )}

                <div className="flex justify-end mt-5">
                  <Button type="button" variant="ghost" onClick={close}>
                    {t('common.close')}
                  </Button>
                </div>
              </>
            ) : (
              <>
                {/* Day switcher so the whole week can be set up without
                    closing and reopening seven times. */}
                <div className="grid grid-cols-7 gap-1 mb-4" data-tour="w-days">
                  {DAYS.map((dow) => (
                    <button
                      key={dow}
                      type="button"
                      onClick={() => switchDay(dow)}
                      className={`press min-h-11 rounded-[10px] text-xs ${
                        dow === openDay ? 'bg-chalk text-ink font-semibold' : 'bg-surface2 text-chalkdim hover:text-chalk'
                      }`}
                    >
                      {t(`dashboard.dayShort${dow}`)}
                      {dirtyDays.includes(dow) && <span className="ms-0.5">•</span>}
                    </button>
                  ))}
                </div>

                <p className="text-chalkdim text-xs mb-3">{t('dashboard.upToThree')}</p>
                <div className="flex flex-col gap-3" data-tour="w-slots">
                  {SLOTS.map((slot) => (
                    <Field key={slot} label={t(`dashboard.${SLOT_LABEL_KEYS[slot]}`)}>
                      <select
                        value={pickIds[slot]}
                        onChange={(e) => setPick(slot, e.target.value)}
                        className="w-full"
                      >
                        <option value="">{t('dashboard.slotEmpty')}</option>
                        {/* A routine already picked in another slot can't be picked twice. */}
                        {routines
                          .filter((r) => r.id === pickIds[slot] || !pickIds.includes(r.id))
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                      </select>
                    </Field>
                  ))}
                </div>

                <div className="flex justify-end gap-2 mt-5">
                  <Button type="button" variant="ghost" onClick={close}>
                    {t('common.cancel')}
                  </Button>
                  <Button type="button" data-tour="w-save" onClick={saveDay} disabled={saving || dirtyDays.length === 0}>
                    {t('common.save')}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

// The coach's list: every day with what's planned on it, so the week reads
// without opening anything. A tick marks a day they already trained this week.
function CoachWeek({ t, today, weekDates, planLoading, hasRoutines, readOnly, routinesForDay, loggedOnDay, onEdit }) {
  const canEdit = !readOnly && hasRoutines
  const empty = !planLoading && DAYS.every((dow) => routinesForDay(dow).length === 0)
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base text-chalk">{t('person.schedule')}</h2>
          <p className="text-xs text-chalkdim mt-0.5">
            {readOnly
              ? t('person.scheduleReadOnly')
              : !hasRoutines && !planLoading
                ? t('person.scheduleNoRoutines')
                : empty
                  ? t('person.scheduleEmptyHint')
                  : t('person.scheduleHint')}
          </p>
        </div>
        {canEdit && (
          <Button type="button" variant="ghost" className="shrink-0" onClick={() => onEdit(today)}>
            <Pencil size={14} /> {t('dashboard.editWeek')}
          </Button>
        )}
      </div>
      <ul className="flex flex-col gap-1 mt-1">
        {DAYS.map((dow) => {
          const isToday = dow === today
          const list = planLoading ? [] : routinesForDay(dow)
          const logged = loggedOnDay(dow).length > 0
          const plan = planLoading ? '…' : list.length > 0 ? list.map((r) => r.name).join(' · ') : t('dashboard.restDay')
          const Row = canEdit ? 'button' : 'div'
          return (
            <li key={dow}>
              <Row
                {...(canEdit
                  ? { type: 'button', onClick: () => onEdit(dow), 'aria-label': t('person.scheduleDayAria')(t(`dashboard.day${dow}`), plan) }
                  : {})}
                aria-current={isToday ? 'date' : undefined}
                className={`w-full text-start rounded-[10px] px-3 min-h-11 py-2 flex items-center gap-3 ${
                  isToday ? 'bg-surface2' : ''
                } ${canEdit ? 'press-row hover:bg-surface2/70' : ''}`}
              >
                <span className={`w-10 shrink-0 text-xs ${isToday ? 'text-chalk font-semibold' : 'text-chalkdim'}`}>
                  {t(`dashboard.dayShort${dow}`)}
                  <span className="block num text-[0.6875rem] text-chalkdim/70 font-normal">{Number(weekDates[dow].slice(8))}</span>
                </span>
                <span className={`flex-1 min-w-0 text-sm break-words ${list.length > 0 ? 'text-chalk' : 'text-chalkdim'}`}>{plan}</span>
                {logged && (
                  <span className="shrink-0 inline-flex items-center gap-1 text-[0.6875rem] text-chalkdim" title={t('dashboard.alreadyLogged')}>
                    <Check size={13} className="text-good" />
                    <span className="sr-only">{t('dashboard.alreadyLogged')}</span>
                  </span>
                )}
                {canEdit && <Pencil size={13} className="shrink-0 text-chalkdim/60" aria-hidden="true" />}
              </Row>
            </li>
          )
        })}
      </ul>
    </>
  )
}
