import React from 'react'
import { CloudOff, CloudUpload } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { logQueuedSession } from '../lib/db.js'
import { useOutbox, retryRejected, discardQueued, listRejected } from '../lib/outbox.js'
import { fmtDate } from '../lib/dates.js'

// The quiet line at the top of the screen when the phone is offline, or
// while finished workouts are waiting on this phone for a connection. It
// also does the sending, so it's mounted once, in Layout, for as long as
// someone is signed in.
export default function PendingSync({ online }) {
  const { user } = useAuth()
  const { t, lang } = useLanguage()
  const { toast, confirm } = useFeedback()
  const onSynced = (n) => toast(n === 1 ? t('sync.doneOne') : t('sync.doneMany', { n }))
  const { count, rejected, syncing, syncNow } = useOutbox(user?.uid, logQueuedSession, onSynced)

  if (!count && online && !rejected.length) return null
  const bar = 'sticky top-0 z-30 bg-surface text-chalkdim text-xs px-4 py-2 border-b border-line'
  const pad = { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.5rem)' }

  // A workout the server refused: say so, and let the person try again or
  // delete it. It is never dropped on its own.
  if (!count && rejected.length) {
    const item = rejected[0]
    const s = item.session
    const name = s.routineId ? s.routineName : t('workout.freestyleSession')
    const date = s.date ? fmtDate(lang, new Date(s.date + 'T00:00:00'), { day: 'numeric', month: 'short' }) : ''
    const tryAgain = async () => {
      retryRejected(user?.uid, item.key)
      await syncNow()
      if (listRejected(user?.uid).some((q) => q.key === item.key)) toast(t('sync.stillRefused'), 'error')
    }
    const remove = async () => {
      const ok = await confirm({
        title: t('sync.deleteTitle'),
        body: t('sync.deleteBody', { name, date }),
        confirmLabel: t('sync.deleteConfirm'),
        danger: true,
      })
      if (!ok) return
      discardQueued(user?.uid, item.key)
      toast(t('sync.deleted'))
    }
    return (
      <div className={`${bar} flex flex-col items-center gap-1`} style={pad} role="alert">
        <span className="flex items-center gap-2 text-center">
          <CloudOff size={14} strokeWidth={2.25} className="shrink-0 text-irontext" aria-hidden="true" />
          <span>{t(item.rejected?.code === 'SET_RANGE' ? 'sync.rejectedRange' : item.rejected?.code === 'EMPTY_SESSION' || item.rejected?.message === 'EMPTY_SESSION' ? 'sync.rejectedEmpty' : 'sync.rejected', { name, date })}{rejected.length > 1 ? ` ${t('sync.rejectedMore', { n: rejected.length - 1 })}` : ''}</span>
        </span>
        <span className="flex items-center gap-3">
          <button type="button" onClick={tryAgain} disabled={syncing} className="text-accent font-semibold min-h-[44px] px-2">
            {syncing ? t('sync.syncing') : t('sync.tryAgain')}
          </button>
          <button type="button" onClick={remove} className="text-irontext font-semibold min-h-[44px] px-2">
            {t('sync.deleteWorkout')}
          </button>
        </span>
      </div>
    )
  }
  if (!count) return <div className={`${bar} text-center`} style={pad}>{t('layout.offline')}</div>
  const Icon = online ? CloudUpload : CloudOff
  const label = online
    ? count === 1 ? t('sync.waitingOne') : t('sync.waitingMany', { n: count })
    : count === 1 ? t('sync.offlineOne') : t('sync.offlineMany', { n: count })
  return (
    <div className={`${bar} flex items-center justify-center gap-2`} style={pad}>
      <Icon size={14} strokeWidth={2.25} className={`shrink-0 ${syncing ? 'animate-pulse motion-reduce:animate-none' : ''}`} aria-hidden="true" />
      <span>{syncing ? t('sync.syncing') : label}</span>
      {online && !syncing && (
        <button type="button" onClick={syncNow} className="text-accent font-semibold min-h-[28px] px-1">
          {t('sync.retry')}
        </button>
      )}
    </div>
  )
}
