import React, { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, MessageSquareText, X } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useScrollLock } from '../lib/scrollLock.js'
import { fmtDate } from '../lib/dates.js'
import { sessionTitle, entryName, exerciseMap } from '../lib/names.js'
import { isWarmup, workingSets } from '../lib/warmup.js'
import { recordBaseline } from '../lib/records.js'
import { Badge, Button, LoadError } from './ui.jsx'
import { PageLoader } from './Loading.jsx'
import CardioTotals from './CardioTotals.jsx'
import { useDialog } from './Modal.jsx'
import SheetGrabber from './SheetGrabber.jsx'
import { useSheetDrag } from '../lib/useSheetDrag.js'
import { useBackToClose } from '../lib/useBackToClose.js'
import { formatSet, isEarlier, prSets } from './SessionDetail.jsx'

// How many sets of this workout broke a record, by the same rule as the
// trainee's own workout page: against what they had logged before it.
export function sessionRecordCount(session, all) {
  if (!session?.entries?.length) return 0
  const baseline = recordBaseline((all || []).filter((o) => o.id !== session.id && isEarlier(o, session)))
  return session.entries.reduce((n, e) => n + Object.keys(prSets(e, baseline)).length, 0)
}

// One workout of a trainee, read-only, as a sheet over the coach's page, so
// reviewing it does not need their account. `session` is the light row (shown
// at once); the sets come from `all`, the trainee's full sessions.
export default function SessionReview({
  session,
  all,
  exercises,
  loading,
  error,
  onRetry,
  canMessage,
  onClose,
  onReviewed,
  onMessage,
  onOpenAccount,
}) {
  const { t, lang } = useLanguage()
  const ref = useRef(null)
  const dialogProps = useDialog(true, onClose, ref)
  useBackToClose(true, onClose)
  const drag = useSheetDrag(onClose)
  useScrollLock(true)
  const [busy, setBusy] = useState(false)

  const full = useMemo(() => (all || []).find((s) => s.id === session.id) || null, [all, session.id])
  const exById = useMemo(() => exerciseMap(exercises), [exercises])
  const baseline = useMemo(() => recordBaseline((all || []).filter((o) => o.id !== session.id && full && isEarlier(o, full))), [all, session.id, full])

  const title = sessionTitle(session, t)
  const entries = full?.entries || []
  const totalSets = entries.reduce((n, e) => n + workingSets(e.sets).length, 0)
  const records = full ? entries.reduce((n, e) => n + Object.keys(prSets(e, baseline)).length, 0) : 0
  const meta = [
    fmtDate(lang, new Date(session.date + 'T00:00:00'), { weekday: 'long', month: 'short', day: 'numeric' }),
    session.duration_minutes ? t('workout.durationShort', { min: session.duration_minutes }) : null,
    totalSets > 0 ? `${totalSets} ${t('history.setsLabel')}` : null,
    records > 0 ? t('person2.records')(records) : null,
  ].filter(Boolean)

  async function markReviewed() {
    setBusy(true)
    try {
      await onReviewed(session)
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-veil/80 backdrop-blur-sm" onClick={onClose}>
      <div
        ref={(el) => { ref.current = el; drag.panelRef.current = el }}
        {...dialogProps}
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-[28px] sm:rounded-[24px] bg-ink border border-line shadow-pop outline-none"
      >
        <SheetGrabber drag={drag} />
        <div className="flex items-start gap-3 px-5 pt-1 sm:pt-5 pb-3" {...drag.handleProps}>
          <div className="min-w-0 flex-1">
            <h2 className="text-[1.375rem] leading-7 break-words">{title}</h2>
            <p className="text-chalkdim text-[0.8125rem] mt-0.5 num">{meta.join(' · ')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('person2.reviewClose')}
            title={t('person2.reviewClose')}
            className="press shrink-0 w-11 h-11 -mt-1 -me-2 rounded-full bg-surface2 text-chalk inline-flex items-center justify-center"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 flex flex-col gap-3">
          {session.trainer_comment && (
            <div className="rounded-[16px] bg-surface px-4 py-3 flex items-start gap-2">
              <MessageSquareText size={15} className="text-chalkdim shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="eyebrow">{t('sessionDetail.trainerFeedback')}</div>
                <p className="text-[0.9375rem] mt-0.5 whitespace-pre-wrap break-words">{session.trainer_comment}</p>
              </div>
            </div>
          )}
          {full?.notes && (
            <div className="px-1">
              <div className="eyebrow">{t('person2.theirNote')}</div>
              <p className="text-chalkdim text-[0.9375rem] mt-0.5 whitespace-pre-wrap break-words" dir="auto">
                {full.notes}
              </p>
            </div>
          )}

          {!full && loading && <PageLoader />}
          {!full && !loading && error && <LoadError onRetry={onRetry} />}
          {!full && !loading && !error && <p className="text-chalkdim text-sm">{t('person2.loadFailed')}</p>}
          {full && entries.length === 0 && <p className="text-chalkdim text-sm">{t('person2.noEntries')}</p>}

          {entries.map((entry, i) => {
            const prs = prSets(entry, baseline)
            let n = 0
            return (
              <section key={i} className="bg-surface rounded-[18px] overflow-hidden shrink-0">
                <div className="flex items-center gap-2 flex-wrap px-4 pt-3 pb-2">
                  <h3 className="text-[1rem] leading-6 min-w-0 break-words">{entryName(entry, exById, lang)}</h3>
                  {entry.category === 'cardio' && <Badge tone="cardio">{t('sessionCard.cardioBadge')}</Badge>}
                  {entry.category !== 'cardio' && entry.timed ? (
                    <Badge tone="brass">{t('exercises.timedBadge')}</Badge>
                  ) : (
                    entry.category !== 'cardio' && entry.bodyweight && <Badge tone="brass">{t('sessionCard.bodyweightBadge')}</Badge>
                  )}
                </div>
                <div>
                  {(entry.sets || []).map((s, j) => {
                    const plain = entry.category !== 'cardio' && !entry.timed && !entry.bodyweight
                    const text = formatSet(entry, s, t)
                    return (
                      <div
                        key={j}
                        className={`flex items-center gap-3 min-h-[44px] px-4 border-t border-overlay/[0.06] text-[0.9375rem] tabular-nums ${isWarmup(s) ? 'text-chalkdim' : ''}`}
                      >
                        <span className="w-6 shrink-0 text-chalkdim text-[0.8125rem]">{isWarmup(s) ? t('sessionCard.warmupShort') : ++n}</span>
                        <span className="flex-1 min-w-0">{plain ? <bdi dir="ltr">{text}</bdi> : text}</span>
                        {prs[j] && (
                          <span className="shrink-0 rounded-full bg-accentsoft text-accent text-xs font-semibold px-2 py-0.5">
                            {prs[j] === 'reps' ? t('sessionCard.repsPrBadge') : t('sessionCard.prBadge')}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
                {entry.category === 'cardio' && (entry.sets || []).length > 0 && (
                  <p className="num text-sm px-4 py-3 border-t border-overlay/[0.06]">
                    <span className="text-chalkdim">{t('sessionDetail.cardioTotal')}: </span>
                    <CardioTotals sets={entry.sets} unit={entry.unit} minLabel={t('sessionCard.minUnit')} />
                  </p>
                )}
                {entry.notes && <p className="text-chalkdim text-sm px-4 py-3 border-t border-overlay/[0.06] whitespace-pre-wrap break-words">{entry.notes}</p>}
              </section>
            )
          })}
        </div>

        <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-line flex flex-col gap-1.5">
          <div className="flex gap-2 flex-wrap">
            {session.reviewed_at ? (
              <span className="inline-flex items-center gap-1.5 min-h-[44px] px-1 text-sm text-chalkdim">
                <Check size={15} className="text-good" /> {t('person2.reviewedState')}
              </span>
            ) : (
              <Button variant="brass" onClick={markReviewed} disabled={busy} className="flex-1 min-w-[9rem]">
                <Check size={16} /> {t('person2.markReviewed')}
              </Button>
            )}
            {canMessage && (
              <Button variant="ghost" onClick={() => onMessage(session)} className="flex-1 min-w-[9rem] !px-3 !text-sm">
                <MessageSquareText size={16} /> {t('person2.messageAbout')}
              </Button>
            )}
          </div>
          <button type="button" onClick={() => onOpenAccount(session)} className="press self-center min-h-[44px] px-3 text-[0.8125rem] text-chalkdim underline underline-offset-2">
            {t('person2.openInAccount')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
