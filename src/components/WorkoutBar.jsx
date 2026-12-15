import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { DRAFTS_CHANGED } from '../lib/draft.js'
import { liveDraft, elapsedMinutes } from '../lib/liveWorkout.js'
import { isFreestyleSession } from '../lib/names.js'
import { clearRestNotification, isIOS, setRestPush, showRestNotification } from '../lib/push.js'
import { beep, savedEnd } from './RestTimer.jsx'

// The workout going on while the person is on another page, re-read every
// second: `{ draft, restEnd, now }`, or null when there is none. Nothing is
// counted here. The clock and the rest come from stored times, so they are
// right however long the page was away.
export function useLiveWorkout(uid, enabled) {
  const read = () => {
    if (!enabled || !uid) return null
    const now = Date.now()
    const restEnd = savedEnd()
    const draft = liveDraft(uid, now, !!restEnd && restEnd > now)
    return draft ? { draft, restEnd, now } : null
  }
  const [live, setLive] = useState(read)
  useEffect(() => {
    const refresh = () => setLive(read())
    refresh()
    if (!enabled || !uid) return
    const id = setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener(DRAFTS_CHANGED, refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener(DRAFTS_CHANGED, refresh)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, enabled])
  return live
}

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted'

// "Workout in progress", floating above the tab bar on every page but the
// workout itself. One tap goes back. Shows how long the workout has run and,
// while resting, the countdown; when the rest ends it sounds here too.
export default function WorkoutBar({ live }) {
  const { t, lang } = useLanguage()
  const { draft, restEnd, now } = live

  // Toasts at the bottom of the screen move up out of the bar's way.
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--live-bar', '64px')
    return () => root.style.removeProperty('--live-bar')
  }, [])

  // The rest ends while on another page: same alert the workout screen
  // gives, once. A rest that had already ended when the bar appeared has
  // alerted before.
  const alertedRef = useRef(restEnd && restEnd <= Date.now() ? restEnd : null)
  useEffect(() => {
    if (!restEnd || now < restEnd || alertedRef.current === restEnd) return
    alertedRef.current = restEnd
    beep()
    if (navigator.vibrate) navigator.vibrate([200, 100, 200])
    const away = document.visibilityState !== 'visible'
    // Seen on screen, or sounded by the app's own notification below (not on
    // iPhone, which freezes the app): the server's push would only repeat it.
    if (!away || (!isIOS() && canNotify())) setRestPush(null)
    if (away && canNotify())
      showRestNotification({ title: t('restTimer.doneTitle'), body: t('restTimer.doneBody'), endsAt: restEnd, alert: now - restEnd < 15000, lang })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restEnd, now])

  // Back on screen, the bar shows the rest is over: the notification can go.
  useEffect(() => {
    if (!restEnd) return
    const onVisible = () => document.visibilityState === 'visible' && clearRestNotification()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [restEnd])

  const name = isFreestyleSession(draft) ? t('workout.freestyleSession') : draft.routineName
  const min = elapsedMinutes(draft, now)
  const left = restEnd ? Math.ceil((restEnd - now) / 1000) : null
  const over = left != null && left <= 0
  const shown = Math.abs(left ?? 0)
  const clock = `${over ? '+' : ''}${Math.floor(shown / 60)}:${String(shown % 60).padStart(2, '0')}`

  return (
    <Link
      to={`/workout/${draft.routineId || 'freestyle'}`}
      aria-label={t('workoutBar.back', { name })}
      className="workout-bar press fixed inset-x-4 mx-auto max-w-[460px] z-[24] h-14 ps-4 pe-2.5 flex items-center gap-3 rounded-[20px] bg-raised text-chalk shadow-pop bottom-[calc(env(safe-area-inset-bottom,0px)+88px)] md:bottom-6"
    >
      <span aria-hidden="true" className="live-dot shrink-0 w-2 h-2 rounded-full bg-accent" />
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="text-[15px] leading-5 font-semibold truncate">{name}</span>
        <span className="text-[12px] leading-4 text-chalkdim truncate">
          {min != null ? t('workout.elapsed', { min }) : t('workoutBar.inProgress')}
        </span>
      </span>
      {left != null && (
        <span className="shrink-0 flex items-baseline gap-1.5" role="timer" aria-live="off">
          <span className={`text-[12px] ${over ? 'text-irontext' : 'text-chalkdim'}`}>{over ? t('restTimer.over') : t('restTimer.rest')}</span>
          <span dir="ltr" className={`num text-[19px] leading-none font-semibold tracking-[-0.01em] ${over ? 'text-irontext' : ''}`}>
            {clock}
          </span>
        </span>
      )}
      <ChevronRight size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-chalkdim rtl:-scale-x-100" />
    </Link>
  )
}
