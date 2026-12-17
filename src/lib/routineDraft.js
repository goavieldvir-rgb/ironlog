// Keeps a routine that is being built or edited in the browser's local
// storage, so leaving by the phone's Back button, the tab bar or a reload
// does not lose it. Same idea as draft.js (which keeps a workout in
// progress) but under its own prefix, so the Dashboard's list of unfinished
// workouts never shows these.
//
// `owner` is the signed-in account together with the person the routine
// belongs to (a coach builds for a trainee), so a draft is never offered to
// another account or to the other side of a coach and trainee.

const PREFIX = 'ironlog:routinedraft:'
const EXPIRE_MS = 14 * 24 * 60 * 60 * 1000

const keyFor = (owner, routineKey) => `${PREFIX}${owner}:${routineKey || 'new'}`

export function saveRoutineDraft(owner, routineKey, draft) {
  if (!owner) return
  try {
    localStorage.setItem(keyFor(owner, routineKey), JSON.stringify({ ...draft, savedAt: Date.now() }))
  } catch {
    // Storage unavailable (private mode, quota): the draft is a nicety.
  }
}

export function loadRoutineDraft(owner, routineKey) {
  if (!owner) return null
  try {
    const key = keyFor(owner, routineKey)
    const raw = localStorage.getItem(key)
    const draft = raw ? JSON.parse(raw) : null
    if (!draft || !Array.isArray(draft.items) || typeof draft.name !== 'string') return null
    if (draft.savedAt && Date.now() - draft.savedAt >= EXPIRE_MS) {
      localStorage.removeItem(key)
      return null
    }
    return draft
  } catch {
    return null
  }
}

// Drops builder drafts nobody came back to (of every account on this phone),
// run with the workout drafts' sweep at sign-out.
export function dropExpiredRoutineDrafts() {
  try {
    const keys = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(PREFIX)) continue
      try {
        const savedAt = JSON.parse(localStorage.getItem(key))?.savedAt
        if (savedAt && Date.now() - savedAt >= EXPIRE_MS) keys.push(key)
      } catch {
        // unreadable: leave it alone
      }
    }
    keys.forEach((key) => localStorage.removeItem(key))
  } catch {
    // private mode: nothing was stored
  }
}

export function clearRoutineDraft(owner, routineKey) {
  if (!owner) return
  try {
    localStorage.removeItem(keyFor(owner, routineKey))
  } catch {
    // ignore
  }
}
