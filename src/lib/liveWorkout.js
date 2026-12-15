// A workout that is going on right now, as the rest of the app sees it.
//
// The workout keeps running while the person looks at other pages: the clock
// counts from the stored start time and the rest timer from its stored end
// time, so nothing has to stay mounted for them to be right.
//
// It doesn't run forever, though. After IDLE_STOP_MS away from the workout screen (longer for cardio) the
// workout counts as stopped: the "workout in progress" bar goes away and the
// clock stops at the last thing logged. Opening the workout again carries on
// from there, and the time away is left out of the duration (`pausedMs`).
import { listDrafts } from './draft.js'
import { workingSets } from './warmup.js'

export const IDLE_STOP_MS = 45 * 60 * 1000
// A cardio workout is often one long stretch with the phone locked in a
// pocket, so it gets much longer before it counts as stopped.
export const CARDIO_IDLE_STOP_MS = 3 * 60 * 60 * 1000
export const idleStopMs = (category) => (category === 'cardio' ? CARDIO_IDLE_STOP_MS : IDLE_STOP_MS)
// A workout opened but never logged in is more likely a look than a session.
export const UNTOUCHED_STOP_MS = 20 * 60 * 1000
// Same cap the workout screen uses: past this a duration means nothing.
export const MAX_ELAPSED_MIN = 300

const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const hasTickedSet = (draft) => (draft.entries || []).some((e) => workingSets(e.sets || []).some((s) => s.done))

// Whether this unfinished workout still counts as going on. `resting` keeps
// it alive too: a rest that is counting down is activity.
export function isLiveDraft(draft, now = Date.now(), resting = false) {
  if (!draft?.startedAt || !draft.savedAt) return false
  if (resting) return true
  const idle = now - draft.savedAt
  return idle < (hasTickedSet(draft) ? idleStopMs(draft.category) : UNTOUCHED_STOP_MS)
}

// The workout going on for this account (the one touched last), or null.
export function liveDraft(uid, now = Date.now(), resting = false) {
  return listDrafts(uid).find((d) => isLiveDraft(d, now, resting)) || null
}

// Minutes the workout has run, without the time it stood stopped. Null when a
// duration makes no sense (logging a past date, or far too long).
export function elapsedMinutes({ startedAt, pausedMs = 0, date }, now = Date.now()) {
  if (!startedAt || (date && date !== todayISO())) return null
  const m = Math.max(0, Math.round((now - startedAt - (pausedMs || 0)) / 60000))
  return m <= MAX_ELAPSED_MIN ? m : null
}

// The moment the clock should be read at: now, or the last activity once the
// workout has stood untouched long enough to count as stopped.
export function clockNow(lastActive, category, now = Date.now()) {
  return lastActive && now - lastActive > idleStopMs(category) ? lastActive : now
}

// Time to leave out of the duration when activity resumes at `now`.
export function idleGap(lastActive, category, now = Date.now()) {
  return lastActive && now - lastActive > idleStopMs(category) ? now - lastActive : 0
}
