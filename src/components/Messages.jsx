import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { SendHorizontal, RotateCw, X, BellRing, Flag } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { dateLocale } from '../lib/dates.js'
import { fetchThread, THREAD_LIMIT, sendMessage, markThreadRead, clearUnread, refreshUnread, useMessagesState, reportMessage, fetchBlocked, setBlocked, MESSAGE_MAX } from '../lib/messages.js'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { LoadError } from './ui.jsx'
import { PageLoader } from './Loading.jsx'
import { pushStatus } from '../lib/push.js'

const POLL_MS = 30000

// Time for today's messages, date and time for older ones.
function stamp(lang, iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const loc = dateLocale(lang)
  const time = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return time
  const date = d.toLocaleDateString(loc, d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
  return `${date}, ${time}`
}

// The chat itself, used by the trainee's Messages screen and by a trainee's
// coach page. `side` is who is looking: 'trainee' or 'coach'.
export function MessageThread({ traineeId, viewerId, side, listClass = 'max-h-[28rem]', onRead, readOnlyNote = null }) {
  const { t, lang } = useLanguage()
  const { confirm, toast } = useFeedback()
  const [blocked, setBlockedState] = useState(false)
  const [rows, setRows] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [pending, setPending] = useState([])
  const [text, setText] = useState('')
  const listRef = useRef(null)
  const areaRef = useRef(null)
  const stick = useRef(true)
  const seq = useRef(0)
  // Messages sent from here: a poll that was already on its way when one was
  // sent must not take it off the screen.
  const sent = useRef(new Set())
  const [hasEarlier, setHasEarlier] = useState(null)
  const [loadingEarlier, setLoadingEarlier] = useState(false)

  // A coach arriving from "Message about this" (?draft=...) gets the text in
  // the composer once: never sent for them, never over what they already
  // typed, and gone from the URL so a refresh does not put it back.
  const [search, setSearch] = useSearchParams()
  const draftParam = search.get('draft')
  const draftDone = useRef(false)
  useEffect(() => {
    if (draftParam == null) {
      draftDone.current = false
      return
    }
    if (side !== 'coach' || draftDone.current) return
    draftDone.current = true
    if (draftParam) setText((cur) => (cur ? cur : draftParam.slice(0, MESSAGE_MAX)))
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('draft')
        return next
      },
      { replace: true },
    )
  }, [side, draftParam, setSearch])

  const isOther = useCallback((m) => (side === 'trainee' ? m.sender_id !== traineeId : m.sender_id === traineeId), [side, traineeId])

  const load = useCallback(
    async (quiet) => {
      try {
        const data = await fetchThread(traineeId)
        const full = data.length >= THREAD_LIMIT
        const ids = new Set(data.map((m) => m.id))
        for (const id of ids) sent.current.delete(id)
        setRows((prev) => {
          if (!prev) return data
          // Keep what this poll cannot know about: a message just sent, and
          // older ones already loaded with "Load earlier".
          const keep = prev.filter((m) => !ids.has(m.id) && (sent.current.has(m.id) || (full && m.created_at < data[0].created_at)))
          return keep.length ? [...keep, ...data].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0)) : data
        })
        setHasEarlier((h) => (h === null ? full : h))
        setLoadError(null)
        // Opening (or still watching) the thread is what marks the other
        // side's messages read.
        if (document.visibilityState === 'visible' && data.some((m) => !m.read_at && isOther(m))) {
          markThreadRead(traineeId)
            .then(() => {
              clearUnread(side === 'coach' ? traineeId : undefined)
              onRead?.()
            })
            .catch((e) => console.error(e))
        }
      } catch (e) {
        console.error(e)
        if (!quiet) setLoadError(e)
      }
    },
    [traineeId, side, isOther, onRead],
  )

  // Fresh thread when the trainee changes, then every 30 s while visible.
  useEffect(() => {
    setRows(null)
    setPending([])
    setLoadError(null)
    setHasEarlier(null)
    sent.current = new Set()
    setBlockedState(false)
    let cancelled = false
    fetchBlocked(traineeId).then((b) => !cancelled && setBlockedState(b))
    load(false)
    const tick = () => document.visibilityState === 'visible' && load(true)
    const id = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      cancelled = true
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [load, traineeId])

  // Keep the newest message in view, unless the reader scrolled up to read.
  useLayoutEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [rows, pending])

  function onScroll() {
    const el = listRef.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  function grow() {
    const el = areaRef.current
    if (!el) return
    el.style.height = 'auto'
    // scrollHeight leaves out the border: add it so the last line isn't cut off.
    el.style.height = `${Math.min(el.scrollHeight + el.offsetHeight - el.clientHeight, 144)}px`
  }
  // The composer mounts only once the thread has loaded, so grow again then too.
  const composerShown = !!rows && !readOnlyNote && !blocked
  useLayoutEffect(grow, [text, composerShown])

  async function deliver(tmp) {
    try {
      const saved = await sendMessage({ id: tmp.uuid, traineeId, senderId: viewerId, body: tmp.body })
      setPending((p) => p.filter((m) => m.id !== tmp.id))
      if (saved) {
        sent.current.add(saved.id)
        setRows((r) => (r && !r.some((m) => m.id === saved.id) ? [...r, saved] : r))
      } else load(true)
      if (side === 'trainee') refreshUnread(viewerId)
    } catch (e) {
      // The same message id was already stored: an earlier try of this very
      // message did arrive, so it is sent, not failed. Show the stored one.
      if (e?.code === '23505') {
        setPending((p) => p.filter((m) => m.id !== tmp.id))
        sent.current.add(tmp.uuid)
        load(true)
        return
      }
      console.error(e)
      setPending((p) => p.map((m) => (m.id === tmp.id ? { ...m, failed: true } : m)))
    }
  }

  function send() {
    const body = text.trim()
    if (!body || body.length > MESSAGE_MAX) return
    const tmp = { id: `tmp-${++seq.current}`, uuid: newMessageId(), body, created_at: new Date().toISOString(), sender_id: viewerId }
    stick.current = true
    setPending((p) => [...p, tmp])
    setText('')
    deliver(tmp)
  }

  async function loadEarlier() {
    const oldest = rows?.[0]?.created_at
    if (!oldest || loadingEarlier) return
    setLoadingEarlier(true)
    try {
      const older = await fetchThread(traineeId, oldest)
      // Keep the reader where they were instead of jumping to the newest.
      stick.current = false
      setRows((r) => [...older.filter((m) => !r.some((x) => x.id === m.id)), ...r])
      setHasEarlier(older.length >= THREAD_LIMIT)
    } catch (e) {
      console.error(e)
      toast(t('messages.loadEarlierFailed'), 'error')
    } finally {
      setLoadingEarlier(false)
    }
  }

  function retry(tmp) {
    setPending((p) => p.map((m) => (m.id === tmp.id ? { ...m, failed: false } : m)))
    deliver(tmp)
  }

  async function report(m) {
    const ok = await confirm({ title: t('messages.reportTitle'), body: t('messages.reportBody'), confirmLabel: t('messages.reportConfirm') })
    if (!ok) return
    try {
      await reportMessage(m.id)
      toast(t('messages.reportDone'))
    } catch (e) {
      // Already reported by this person: say the same thing, not an error.
      if (e?.code === '23505') return toast(t('messages.reportDone'))
      console.error(e)
      toast(t('messages.reportFailed'), 'error')
    }
  }

  async function toggleBlock() {
    const next = !blocked
    const ok = await confirm({
      title: next ? t('messages.blockTitle') : t('messages.unblockTitle'),
      body: next ? t('messages.blockBody') : t('messages.unblockBody'),
      confirmLabel: next ? t('messages.blockConfirm') : t('messages.unblockConfirm'),
      danger: next,
    })
    if (!ok) return
    try {
      await setBlocked(traineeId, next)
      setBlockedState(next)
    } catch (e) {
      console.error(e)
      toast(t('messages.blockFailed'), 'error')
    }
  }

  function onKeyDown(e) {
    // Enter sends only where there is a physical keyboard; on phones it
    // stays a newline, and the button sends.
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return
    e.preventDefault()
    send()
  }

  if (loadError && !rows) return <LoadError onRetry={() => (setLoadError(null), load(false))} />
  if (!rows) return <PageLoader />

  const empty = rows.length === 0 && pending.length === 0
  const tooLong = text.length > MESSAGE_MAX

  return (
    <div className="flex flex-col gap-3">
      <div ref={listRef} onScroll={onScroll} role="log" aria-label={t('messages.title')} className={`overflow-y-auto overscroll-contain flex flex-col gap-2 ${listClass}`}>
        {empty && (
          <p className="text-chalkdim text-sm text-center py-8 px-4 my-auto">{side === 'trainee' ? t('messages.emptyTrainee') : t('messages.emptyCoach')}</p>
        )}
        {hasEarlier === true && (
          <button type="button" onClick={loadEarlier} disabled={loadingEarlier} className="press self-center min-h-11 px-3 rounded-[14px] bg-surface2 text-chalk text-sm font-semibold shrink-0">
            {t('messages.loadEarlier')}
          </button>
        )}
        {rows.map((m) => (
          <Bubble key={m.id} own={m.sender_id === viewerId} body={m.body} meta={stamp(lang, m.created_at)} seen={m.sender_id === viewerId && !!m.read_at} t={t}
            onReport={m.sender_id !== viewerId ? () => report(m) : undefined} />
        ))}
        {pending.map((m) => (
          <Bubble key={m.id} own body={m.body} meta={m.failed ? t('messages.notSent') : t('messages.sending')} failed={m.failed} t={t}
            onRetry={() => retry(m)} onDiscard={() => setPending((p) => p.filter((x) => x.id !== m.id))} />
        ))}
      </div>

      {readOnlyNote ? (
        <p className="text-chalkdim text-sm">{readOnlyNote}</p>
      ) : blocked ? (
        <div className="flex flex-col gap-2">
          <p className="text-chalkdim text-sm">{side === 'trainee' ? t('messages.blockedTrainee') : t('messages.blockedCoach')}</p>
          {side === 'trainee' && (
            <button type="button" onClick={toggleBlock} className="press self-start min-h-11 px-3 rounded-[14px] bg-surface2 text-chalk text-sm font-semibold">
              {t('messages.unblockButton')}
            </button>
          )}
        </div>
      ) : (
      <div className="flex items-end gap-2">
        <textarea
          ref={areaRef}
          value={text}
          rows={1}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('messages.placeholder')}
          aria-label={t('messages.placeholder')}
          className="flex-1 min-w-0 min-h-11 max-h-36 resize-none"
        />
        <button
          type="button"
          onClick={send}
          disabled={!text.trim() || tooLong}
          aria-label={t('messages.send')}
          title={t('messages.send')}
          className="press shrink-0 w-11 h-11 rounded-full bg-accent text-onaccent flex items-center justify-center disabled:opacity-40 disabled:pointer-events-none"
        >
          <SendHorizontal size={20} className="rtl:-scale-x-100" aria-hidden="true" />
        </button>
      </div>
      )}
      {side === 'trainee' && !readOnlyNote && !blocked && (
        <button type="button" onClick={toggleBlock} className="press self-start min-h-11 px-1 text-chalkdim text-xs underline underline-offset-2">
          {t('messages.blockButton')}
        </button>
      )}
      {!readOnlyNote && tooLong && <p className="text-xs text-accent num">{t('messages.tooLong')(MESSAGE_MAX)}</p>}
    </div>
  )
}

function Bubble({ own, body, meta, seen, failed, onRetry, onDiscard, onReport, t }) {
  return (
    <div className={`flex flex-col gap-0.5 ${own ? 'items-end' : 'items-start'}`}>
      <div className={`max-w-[85%] rounded-[18px] px-3.5 py-2 text-[15px] leading-5 whitespace-pre-wrap break-words ${own ? 'bg-accent text-onaccent' : 'bg-surface2 text-chalk'} ${failed ? 'opacity-60' : ''}`}>
        <bdi dir="auto">{body}</bdi>
      </div>
      <div className="flex items-center gap-2 px-1 text-[11px] text-chalkdim">
        <span className={failed ? 'text-accent' : ''}>
          <bdi>{meta}</bdi>
          {seen && <> · {t('messages.seen')}</>}
        </span>
        {onReport && (
          <button type="button" onClick={onReport} className="press inline-flex items-center gap-1 min-h-11 px-1 text-chalkdim text-xs">
            <Flag size={12} aria-hidden="true" /> {t('messages.report')}
          </button>
        )}
        {failed && (
          <>
            <button type="button" onClick={onRetry} className="press inline-flex items-center gap-1 min-h-11 px-1 text-chalk text-xs">
              <RotateCw size={13} aria-hidden="true" /> {t('messages.retry')}
            </button>
            <button type="button" onClick={onDiscard} className="press inline-flex items-center justify-center min-h-11 min-w-11 text-chalkdim" aria-label={t('messages.discard')}>
              <X size={14} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// The trainee's screen: the thread with their coach.
// One id per message, made here so a retried send saves once. Older phones
// and insecure pages have no crypto.randomUUID: build a v4-shaped id by hand.
function newMessageId() {
  try {
    return crypto.randomUUID()
  } catch {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0
      return (c === 'x' ? r : (r & 3) | 8).toString(16)
    })
  }
}

export default function Messages() {
  const { user } = useAuth()
  const { isAdmin } = useAdmin()
  const { t } = useLanguage()
  const { enabled } = useMessagesState()
  // A coach has the thread on each trainee's page; before the SQL runs
  // there is nothing to show.
  if (isAdmin || !enabled) return <Navigate to="/" replace />

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="eyebrow mb-1">{t('messages.coach')}</div>
        <h1 className="text-[30px] leading-9">{t('messages.title')}</h1>
      </div>
      <NotifyHint t={t} />
      <MessageThread traineeId={user.uid} viewerId={user.uid} side="trainee" listClass="min-h-[40dvh] max-h-[calc(100dvh-22rem)]" />
    </div>
  )
}

// Push for messages rides on this phone's notification subscription. When
// there is none, say so once here, with the way to turn it on.
function NotifyHint({ t }) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const status = pushStatus()
        if (status === 'unsupported') return
        if (status === 'ready' && Notification.permission === 'granted') {
          const reg = await navigator.serviceWorker.getRegistration()
          if (await reg?.pushManager.getSubscription()) return
        }
        if (!cancelled) setShow(true)
      } catch {
        // Can't tell: say nothing.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])
  if (!show) return null
  return (
    <Link to="/notifications" className="press-row card !p-3.5 flex items-start gap-3">
      <BellRing size={18} className="text-accent shrink-0 mt-0.5" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold leading-5">{t('messages.notifyTitle')}</span>
        <span className="block text-[13px] text-chalkdim leading-5 mt-0.5">{t('messages.notifyBody')}</span>
        <span className="block text-[13px] text-accent font-medium mt-1">{t('messages.notifyAction')}</span>
      </span>
    </Link>
  )
}
