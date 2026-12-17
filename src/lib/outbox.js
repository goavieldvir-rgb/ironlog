// Finished workouts that couldn't reach the server yet (no signal at the
// gym, a dropped connection mid-save). Each one waits in this browser's
// local storage and is sent again as soon as the connection is back, so a
// workout is never lost just because Finish was tapped in a basement.
//
// Sending twice is harmless: every workout carries an id made on the phone
// when it starts, and logSession upserts on that id.
//
// Kept per signed-in account (the one holding the phone), with the account
// the workout belongs to stored inside, so a coach logging for a trainee
// offline still syncs it to the trainee. Signing out keeps the queue: it's
// only sent, or shown, when that same account signs in again.

import { useCallback, useEffect, useRef, useState } from 'react'

const PREFIX = 'ironlog:outbox:'
export const CHANGED = 'ironlog:outbox-changed'

const keyFor = (authUid, sessionId) => `${PREFIX}${authUid}:${sessionId}`

function notify() {
  try {
    window.dispatchEvent(new Event(CHANGED))
  } catch {
    // no window (tests): nothing to tell
  }
}

// True when a failed save looks like the network, not the data: the phone
// says it's offline, or the request never got an answer. Supabase reports
// those with an empty code and a "TypeError: Failed to fetch"-style message.
export function isNetworkError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (!err) return false
  if (err instanceof TypeError) return true
  const msg = String(err.message || '')
  if (/failed to fetch|load failed|networkerror|network request failed|network connection was lost/i.test(msg)) return true
  return !err.code && /^(TypeError|FetchError|AbortError)\b/.test(msg)
}

// True when the server looked at the workout and refused it for what is in it,
// so sending it again will not help: a Postgres answer (4xx with a five
// character SQLSTATE code) of class 22 (value out of range, bad format) or 23
// (a database rule failed), or the app's own "nothing to save" error. Anything
// else keeps retrying: network trouble, 5xx, sign-in or permission answers
// (401, 403, 42501 can clear once login or two-step renews), 404/408/409/429,
// PostgREST schema-cache codes, and any answer with no code at all (a hotel
// or café sign-in page answering in place of the server). Those are not
// retried without end either: see REFUSALS_BEFORE_ASKING below.
// Numbers outside the set limits are never checked for a queued workout (see
// logQueuedSession in db.js), so SET_RANGE only counts if it ever arrives.
export function isPermanentRejection(err) {
  if (!err || isNetworkError(err)) return false
  if (err.code === 'SET_RANGE' || err.code === 'EMPTY_SESSION' || err.message === 'EMPTY_SESSION') return true
  const status = Number(err.status)
  if (!(status >= 400 && status < 500)) return false
  const code = String(err.code || '')
  // P0001 is a database rule written by hand ("raise exception"), also final.
  return /^2[23][0-9A-Z]{3}$/.test(code) || (status === 400 && code === 'P0001')
}

// Any other answer from a server that is not a success (a 4xx such as a lost
// permission, an unknown column, a too-large request, or a sign-in page from a
// café network) may clear by itself, so it is retried. But not for ever with
// no word: after REFUSALS_BEFORE_ASKING such answers spread over at least
// REFUSAL_WINDOW_MS the workout is set aside like a final refusal, and the
// person gets the same bar with "Try again" and "Delete this workout".
const REFUSALS_BEFORE_ASKING = 5
const REFUSAL_WINDOW_MS = 60 * 60 * 1000
const isRefusal = (err) => {
  if (!err || isNetworkError(err)) return false
  const status = Number(err.status)
  return status >= 400 && status < 500
}

// Puts a finished workout in the queue. Returns false when storage isn't
// available, so the caller can keep the draft instead.
export function queueSession(authUid, targetUid, session) {
  if (!authUid || !targetUid || !session?.id) return false
  try {
    localStorage.setItem(keyFor(authUid, session.id), JSON.stringify({ targetUid, session, queuedAt: Date.now() }))
    notify()
    return true
  } catch {
    return false
  }
}

// Everything waiting for this account, oldest first.
export function listQueued(authUid) {
  if (!authUid) return []
  const prefix = `${PREFIX}${authUid}:`
  const out = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(prefix)) continue
      try {
        const item = JSON.parse(localStorage.getItem(key))
        if (item?.session && item?.targetUid) out.push({ ...item, key })
      } catch {
        // skip anything unreadable rather than breaking the queue
      }
    }
  } catch {
    return []
  }
  return out.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0))
}

function remove(key) {
  try {
    localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

// Returns true when this failure used up the workout's patience (see
// REFUSALS_BEFORE_ASKING) and it should be set aside for the person.
function markFailed(item, err) {
  try {
    const { key, ...rest } = item
    const now = Date.now()
    const next = { ...rest, attempts: (rest.attempts || 0) + 1, lastTriedAt: now }
    if (isRefusal(err)) {
      next.refusals = (rest.refusals || 0) + 1
      next.firstRefusedAt = rest.firstRefusedAt || now
      if (next.refusals >= REFUSALS_BEFORE_ASKING && now - next.firstRefusedAt >= REFUSAL_WINDOW_MS) return true
    }
    localStorage.setItem(key, JSON.stringify(next))
  } catch {
    // ignore
  }
  return false
}

function markRejected(item, err) {
  try {
    const { key, ...rest } = item
    const rejected = { at: Date.now(), code: err?.code || null, status: err?.status || null, message: String(err?.message || '').slice(0, 200) }
    localStorage.setItem(key, JSON.stringify({ ...rest, rejected, attempts: (rest.attempts || 0) + 1, lastTriedAt: Date.now() }))
  } catch {
    // ignore
  }
}

// Workouts the server refused, which wait for the person to decide.
export const listRejected = (authUid) => listQueued(authUid).filter((q) => q.rejected)
const listWaiting = (authUid) => listQueued(authUid).filter((q) => !q.rejected)

// "Try again": puts a refused workout back in the line to be sent.
export function retryRejected(authUid, key) {
  const item = listQueued(authUid).find((q) => q.key === key)
  if (!item) return
  try {
    // A fresh start: the count of earlier refusals goes too.
    const { key: k, rejected, refusals, firstRefusedAt, ...rest } = item
    localStorage.setItem(k, JSON.stringify(rest))
  } catch {
    // ignore
  }
  notify()
}

// "Delete this workout": only ever called after the person confirmed.
export function discardQueued(authUid, key) {
  if (!listQueued(authUid).some((q) => q.key === key)) return
  remove(key)
  notify()
}

// Sends what's waiting, one at a time. Stops at the first network failure
// (the rest would fail the same way). A workout the server refuses for good
// is set aside (see isPermanentRejection) and kept for the person to retry
// or delete; any other failure stays queued and is retried. A workout is
// never thrown away here.
// `send(targetUid, session)` is logSession; passed in so this file has no
// database import. Returns how many this call sent: a call made while a
// send is already under way waits for it and returns 0, so it's only
// announced once.
let running = null
export function flushOutbox(authUid, send) {
  if (running) return running.then(() => 0)
  running = (async () => {
    let sent = 0
    let setAside = false
    for (const item of listWaiting(authUid)) {
      try {
        await send(item.targetUid, item.session)
        remove(item.key)
        sent++
      } catch (err) {
        console.error(err)
        if (isPermanentRejection(err) || markFailed(item, err)) {
          markRejected(item, err)
          setAside = true
        }
        if (isNetworkError(err)) break
      }
    }
    if (sent || setAside) notify()
    return sent
  })().finally(() => {
    running = null
  })
  return running
}

const RETRY_MS = 30 * 1000

// How many workouts are waiting, kept up to date, and sends them whenever
// the app is open with a connection: on start, when the phone comes back
// online or the app back to the front, and every half minute while any wait.
// `onSynced(n)` runs after n were sent.
export function useOutbox(authUid, send, onSynced) {
  const [count, setCount] = useState(() => listWaiting(authUid).length)
  const [rejected, setRejected] = useState(() => listRejected(authUid))
  const [syncing, setSyncing] = useState(false)
  // Latest callbacks, so a new function each render doesn't restart syncing.
  const cb = useRef({ send, onSynced })
  cb.current = { send, onSynced }

  const syncNow = useCallback(async () => {
    if (!authUid || !listWaiting(authUid).length) return 0
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0
    setSyncing(true)
    try {
      const sent = await flushOutbox(authUid, cb.current.send)
      if (sent) cb.current.onSynced?.(sent)
      return sent
    } finally {
      setSyncing(false)
      setCount(listWaiting(authUid).length)
      setRejected(listRejected(authUid))
    }
  }, [authUid])

  useEffect(() => {
    const refresh = () => {
      setCount(listWaiting(authUid).length)
      setRejected(listRejected(authUid))
    }
    const onStorage = (e) => {
      if (!e.key || e.key.startsWith(PREFIX)) refresh()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncNow()
    }
    refresh()
    syncNow()
    window.addEventListener(CHANGED, refresh)
    window.addEventListener('storage', onStorage)
    window.addEventListener('online', syncNow)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener(CHANGED, refresh)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('online', syncNow)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [authUid, syncNow])

  useEffect(() => {
    if (!count) return
    const timer = setInterval(syncNow, RETRY_MS)
    return () => clearInterval(timer)
  }, [count, syncNow])

  return { count, rejected, syncing, syncNow }
}
