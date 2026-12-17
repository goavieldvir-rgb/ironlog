import React, { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { MessageSquare, Check, StickyNote, ListChecks, CalendarCheck, Target, UserRound, Star, X, RotateCw, Trash2, Bell } from 'lucide-react'
import { ForwardChevron } from './DirectionalIcon.jsx'
import { useDialog } from './Modal.jsx'
import SheetGrabber from './SheetGrabber.jsx'
import { useSheetDrag } from '../lib/useSheetDrag.js'
import { useBackToClose } from '../lib/useBackToClose.js'
import { useScrollLock } from '../lib/scrollLock.js'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { Button } from './ui.jsx'
import { addCoachNote } from '../lib/coach.js'

// The three-dot sheet on a People row: quick actions for one trainee, or for
// one pending invite. It slides up from the bottom on a phone and sits
// centred on a desktop. Closes on the backdrop, the X and Escape.
//
// Everything that changes data lives in the page that opens it and arrives
// as a callback; the note is the one thing saved here.
export default function TraineeActions({
  p, // trainee row (null for an invite)
  invite, // { email } for a pending invite
  name,
  status,
  lead, // the ring or avatar, drawn by the page
  messagesOn,
  canEdit, // coach_settings can be saved
  onClose,
  onOpenAccount,
  onTogglePriority,
  onToggleAttention,
  onResend,
  onCancelInvite,
}) {
  const { t } = useLanguage()
  const { toast } = useFeedback()
  useScrollLock(true)
  const ref = useRef(null)
  const dialogProps = useDialog(true, onClose, ref)
  useBackToClose(true, onClose)
  const drag = useSheetDrag(onClose)
  const [noting, setNoting] = useState(false)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const base = p ? `/people/${p.id}` : null

  async function saveNote(e) {
    e.preventDefault()
    const body = note.trim()
    if (!body || saving) return
    setSaving(true)
    try {
      await addCoachNote(p.id, body)
      toast(t('roster.sheet.noteSaved'))
      onClose()
    } catch (err) {
      console.error(err)
      toast(t('roster.sheet.noteFailed'), 'error')
      setSaving(false)
    }
  }

  const tile = 'press flex flex-col items-center justify-center gap-1.5 rounded-[14px] min-h-[68px] px-1 py-2 text-[0.8125rem] font-medium text-center leading-tight bg-surface2 text-chalk'
  const row = 'press w-full flex items-center gap-3 min-h-[52px] py-2 text-start text-[0.9375rem] text-chalk border-t border-line first:border-t-0'

  return createPortal(
    <div
      className="fixed inset-0 bg-veil/80 backdrop-blur-sm z-40 flex items-end sm:items-center justify-center sm:p-4"
      style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))' }}
      onClick={onClose}
    >
      <div
        ref={(el) => { ref.current = el; drag.panelRef.current = el }}
        {...dialogProps}
        aria-label={name}
        className="card w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-t-[20px] rounded-b-none sm:rounded-b-[inherit] px-4 pt-0 sm:pt-2 animate-sheet motion-reduce:animate-none"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <SheetGrabber drag={drag} />
        <div className="flex items-center gap-3 pb-3" {...drag.handleProps}>
          {lead}
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold leading-tight break-words">{name}</h2>
            {status && <p className="text-sm text-chalkdim leading-snug">{status}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={t('roster.sheet.close')} className="press shrink-0 w-11 h-11 rounded-full bg-surface2 text-chalk flex items-center justify-center">
            <X size={18} />
          </button>
        </div>

        {invite ? (
          <div className="flex flex-col">
            <button type="button" className={row} onClick={() => { onClose(); onResend() }}>
              <RotateCw size={18} className="text-chalkdim shrink-0" />
              <span className="flex-1">{t('roster.resend')}</span>
            </button>
            <button type="button" className={`${row} text-irontext`} onClick={() => { onClose(); onCancelInvite() }}>
              <Trash2 size={18} className="shrink-0" />
              <span className="flex-1">{t('roster.sheet.cancelInvite')}</span>
            </button>
          </div>
        ) : (
          <>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${2 + (messagesOn ? 1 : 0) + (p.to_review > 0 ? 1 : 0)}, minmax(0, 1fr))` }}>
              {messagesOn && (
                <Link to={`${base}?tab=messages`} onClick={onClose} className={tile}>
                  <MessageSquare size={20} aria-hidden="true" /> {t('roster.sheet.message')}
                </Link>
              )}
              {p.to_review > 0 && (
                <Link to={`${base}?tab=overview`} onClick={onClose} className={`${tile} !bg-accent !text-onaccent`}>
                  <Check size={20} aria-hidden="true" /> {t('roster.sheet.reviewN')(p.to_review)}
                </Link>
              )}
              <button type="button" aria-expanded={noting} onClick={() => setNoting((v) => !v)} className={tile}>
                <StickyNote size={20} aria-hidden="true" /> {t('roster.sheet.addNote')}
              </button>
              <Link to={`${base}?tab=training`} onClick={onClose} className={tile}>
                <ListChecks size={20} aria-hidden="true" /> {t('roster.sheet.routine')}
              </Link>
            </div>

            {noting && (
              <form onSubmit={saveNote} className="mt-3 flex flex-col gap-2">
                <label className="flex flex-col gap-1.5">
                  <span className="eyebrow">{t('roster.sheet.noteLabel')}</span>
                  <textarea
                    data-autofocus
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={t('roster.sheet.notePlaceholder')}
                    className="w-full"
                  />
                </label>
                <Button type="submit" variant="brass" disabled={!note.trim() || saving}>
                  {t('roster.sheet.noteSave')}
                </Button>
              </form>
            )}

            <div className="flex flex-col mt-2">
              <Link to={`${base}?tab=settings&focus=checkin`} onClick={onClose} className={row}>
                <CalendarCheck size={18} className="text-chalkdim shrink-0" />
                <span className="flex-1">{t('roster.sheet.nextCheckin')}</span>
              </Link>
              <Link to={`${base}?tab=settings&focus=targets`} onClick={onClose} className={row}>
                <Target size={18} className="text-chalkdim shrink-0" />
                <span className="flex-1">{t('roster.sheet.targets')}</span>
              </Link>
              <button type="button" className={row} onClick={() => { onClose(); onOpenAccount() }}>
                <UserRound size={18} className="text-chalkdim shrink-0" />
                <span className="flex-1">{t('roster.sheet.account')}</span>
                <ForwardChevron size={16} className="text-chalkdim" />
              </button>
              <button type="button" className={`${row} disabled:opacity-50`} disabled={!canEdit} onClick={() => onTogglePriority(p.id)}>
                <Star size={18} className={`shrink-0 ${p.priority ? 'text-accent fill-current' : 'text-chalkdim'}`} />
                <span className="flex-1">{p.priority ? t('roster.sheet.unstar') : t('roster.sheet.star')}</span>
              </button>
              {!canEdit && <p className="text-xs text-chalkdim pb-2 ps-[30px] -mt-1">{t('roster.sheet.starHint')}</p>}
              <button
                type="button"
                role="switch"
                aria-checked={!p.attentionOff}
                className={`${row} disabled:opacity-50`}
                disabled={!canEdit}
                onClick={() => onToggleAttention(p.id)}
              >
                <Bell size={18} className="text-chalkdim shrink-0" />
                <span className="flex-1">
                  {t('roster.sheet.include')}
                </span>
                <span aria-hidden="true" className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${!p.attentionOff ? 'bg-ironbtn' : 'bg-surface2 ring-1 ring-inset ring-line'}`}>
                  <span className={`absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-knob transition-transform ${!p.attentionOff ? 'ltr:translate-x-5 rtl:-translate-x-5' : ''}`} />
                </span>
              </button>
              {!canEdit && <p className="text-xs text-chalkdim pb-2 ps-[30px] -mt-1">{t('roster.sheet.includeHint')}</p>}
              {/* The remove flow (with its confirmation) lives on the trainee's own page. */}
              {!p.removed && !p.is_coach && !p.is_admin && (
                <Link to={`${base}?tab=settings&focus=remove`} onClick={onClose} className={`${row} text-irontext`}>
                  <X size={18} className="shrink-0" />
                  <span className="flex-1">{t('roster.sheet.remove')}</span>
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
