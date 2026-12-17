// Autosaves an in-progress workout to the browser's local storage, so if
// Safari (or any browser) reloads the tab after being backgrounded — a
// well-known iOS quirk — the person doesn't lose what they'd logged.
//
// Stored per account AND per routine. It used to be one slot per account,
// which meant opening a second routine silently overwrote an unfinished
// first one — easy to hit now that a day can hold a mobility, strength
// and cardio session. Each routine keeps its own, and a freestyle session
// gets its own slot too.
//
// Per-browser by design: this survives a reload of the same tab, it isn't
// meant to sync across devices.

import { dropExpiredRoutineDrafts } from './routineDraft.js'

const PREFIX = 'ironlog:draft:'
export const FREESTYLE_KEY = 'freestyle'

// Fired whenever a draft is cleared or marked, so Home can drop (or bring
// back) its "In progress" card without waiting for a reload.
export const DRAFTS_CHANGED = 'ironlog:drafts-changed'
function notify() {
  try {
    window.dispatchEvent(new Event(DRAFTS_CHANGED))
  } catch {
    // no window (tests): nothing to tell
  }
}

// While Finish is saving, the draft stays on the phone (it is the copy to
// retry from if the save fails) but isn't offered as something to resume.
// The mark runs out, so a tab killed mid-save can't hide a workout for good.
const FINISHING_MS = 2 * 60 * 1000
const isFinishing = (draft, now = Date.now()) => !!draft?.finishingAt && now - draft.finishingAt < FINISHING_MS

const DAY_MS = 24 * 60 * 60 * 1000
export const STALE_AFTER_DAYS = 3 // worth asking "finish or discard?"
export const EXPIRE_AFTER_DAYS = 14 // dropped on read

// Whole days since the draft was last autosaved (0 when unknown).
export function draftAgeDays(draft, now = Date.now()) {
  if (!draft?.savedAt) return 0
  return Math.max(0, Math.floor((now - draft.savedAt) / DAY_MS))
}
export const isStaleDraft = (draft, now = Date.now()) => draftAgeDays(draft, now) >= STALE_AFTER_DAYS
const isExpired = (draft, now = Date.now()) => draftAgeDays(draft, now) >= EXPIRE_AFTER_DAYS

function storageKey(uid, routineKey) {
  return `${PREFIX}${uid}:${routineKey || FREESTYLE_KEY}`
}

// Drafts saved before the one-per-routine change live under the old
// account-only key. Move them into their proper slot the first time we
// look, so nobody loses a workout they were part-way through when the
// update landed.
function migrateLegacy(uid) {
  try {
    const legacyKey = PREFIX + uid
    const raw = localStorage.getItem(legacyKey)
    if (!raw) return
    const draft = JSON.parse(raw)
    const target = storageKey(uid, draft?.routineId || FREESTYLE_KEY)
    if (!localStorage.getItem(target)) localStorage.setItem(target, raw)
    localStorage.removeItem(legacyKey)
  } catch {
    // ignore
  }
}

export function saveDraft(uid, routineKey, draft) {
  if (!uid) return
  try {
    localStorage.setItem(storageKey(uid, routineKey), JSON.stringify({ ...draft, savedAt: Date.now() }))
  } catch {
    // Storage might be unavailable (private browsing, quota, etc.) —
    // autosave is a nice-to-have, not something that should ever break
    // the actual logging flow, so fail silently.
  }
}

export function loadDraft(uid, routineKey) {
  if (!uid) return null
  try {
    migrateLegacy(uid)
    const key = storageKey(uid, routineKey)
    const raw = localStorage.getItem(key)
    const draft = raw ? JSON.parse(raw) : null
    // An abandoned workout shouldn't come back weeks later with old numbers.
    if (draft && isExpired(draft)) {
      localStorage.removeItem(key)
      return null
    }
    return draft
  } catch {
    return null
  }
}

export function clearDraft(uid, routineKey) {
  if (!uid) return
  try {
    localStorage.removeItem(storageKey(uid, routineKey))
  } catch {
    // ignore
  }
  notify()
}

// Marks the draft as being saved (Finish tapped), or takes the mark off again
// when the save failed and the workout is back to being resumable.
export function markDraftFinishing(uid, routineKey, finishing) {
  if (!uid) return
  try {
    const key = storageKey(uid, routineKey)
    const raw = localStorage.getItem(key)
    if (!raw) return
    const { finishingAt, ...draft } = JSON.parse(raw)
    localStorage.setItem(key, JSON.stringify(finishing ? { ...draft, finishingAt: Date.now() } : draft))
  } catch {
    // ignore
  }
  notify()
}

// Every unfinished workout for this account, newest first — the Dashboard
// lists them so a half-done session is never hidden.
export function listDrafts(uid) {
  if (!uid) return []
  try {
    migrateLegacy(uid)
    const prefix = `${PREFIX}${uid}:`
    const out = []
    const expired = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(prefix)) continue
      try {
        const draft = JSON.parse(localStorage.getItem(key))
        if (draft && isExpired(draft)) expired.push(key)
        else if (draft && !isFinishing(draft)) out.push({ ...draft, routineKey: key.slice(prefix.length) })
      } catch {
        // skip anything unreadable rather than breaking the list
      }
    }
    expired.forEach((key) => localStorage.removeItem(key)) // after the loop, so indexes stay put
    return out.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
  } catch {
    return []
  }
}

// Signing out keeps unfinished workouts, like the queue of finished ones: every
// key holds the account id, so another account on the same phone never sees or
// loads them, and they come back when the same person signs in again. Only
// drafts too old to be offered any more (see EXPIRE_AFTER_DAYS) are swept, of
// every account, so abandoned ones don't pile up on a phone.
export function dropExpiredDrafts() {
  try {
    const keys = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(PREFIX)) continue
      try {
        if (isExpired(JSON.parse(localStorage.getItem(key)))) keys.push(key)
      } catch {
        // unreadable: leave it alone
      }
    }
    keys.forEach((key) => localStorage.removeItem(key))
  } catch {
    // private mode: nothing was stored
  }
  dropExpiredRoutineDrafts()
}

// How many exercises in a saved draft have at least one set ticked or filled
// in. Cardio starts with its duration and intensity pre-filled, so only a tick
// or a typed distance counts there. Planned-but-untouched exercises don't.
export function loggedExerciseCount(draft) {
  return (draft?.entries || []).filter((e) =>
    (e.sets || []).some((s) =>
      s.done || (e.category === 'cardio' ? s.distance !== '' && s.distance != null : [s.weight, s.reps].some((v) => v !== '' && v != null)),
    ),
  ).length
}
