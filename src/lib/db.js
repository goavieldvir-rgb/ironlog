import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase.js'
import { readAll } from './readAll.js'
import { workingSets } from './warmup.js'
import { findOutOfRange } from './setLimits.js'
import { collectionCache, forgetCollection, clearCollectionCache, fetchRows, REUSE_MS } from './collectionCache.js'
export { forgetCollection, clearCollectionCache }

// Generic live-ish collection hook: fetches rows owned by `uid` from `table`,
// ordered by `orderField`. Call the returned refresh() after any mutation
// made from the same screen so the list updates immediately. When the same
// query was loaded earlier, those rows show at once (loading stays false)
// while it re-checks. A screen that builds its own state once from the rows,
// and so must never start from older ones, passes { fresh: true }.
// { columns } reads only those columns (kept under its own cache entry, so a
// screen that wants whole rows never gets the slimmer ones).
export function useCollection(uid, table, orderField = 'created_at', direction = 'desc', { fresh = false, columns = '*' } = {}) {
  const suffix = columns === '*' ? '' : `|${columns}`
  const cacheKey = `${uid}|${table}|${orderField}|${direction}${suffix}`
  const hit = () => (fresh ? null : collectionCache.get(cacheKey))
  const [data, setData] = useState(() => hit()?.rows || [])
  const [loading, setLoading] = useState(() => !hit())
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  // Which query `data` belongs to, so a failed refresh keeps the rows already
  // loaded for it but never shows another account's rows after a switch.
  const loadedKey = useRef(hit() ? cacheKey : '')
  // Which query the rows on screen belong to.
  const shownKey = useRef(cacheKey)

  useEffect(() => {
    if (!uid) return
    let cancelled = false
    const key = `${uid}|${table}|${orderField}|${direction}${suffix}`
    const cached = fresh ? null : collectionCache.get(key)
    // A switch to another account (or query): the old rows go at once; the
    // new one's remembered rows take their place, or nothing.
    if (shownKey.current !== key) {
      shownKey.current = key
      setData(cached?.rows || [])
    } else if (cached && reload === 0) {
      setData(cached.rows)
    }
    if (cached) {
      loadedKey.current = key
      setLoading(false)
      // Just loaded: nothing to re-check yet. An explicit refresh() always asks.
      if (reload === 0 && Date.now() - cached.at < REUSE_MS) return
    } else {
      setLoading(true)
    }

    fetchRows(key, uid, table, orderField, direction, columns).then(({ data, error }) => {
      if (cancelled) return
      if (error) {
        console.error(error)
        setError(error)
        if (loadedKey.current !== key) setData([])
      } else {
        setError(null)
        loadedKey.current = key
        setData(data || [])
      }
      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [uid, table, orderField, direction, columns, reload])

  // 4th element is the last load error (null when fine); data is kept on a
  // failed refresh so a bad connection doesn't look like lost data.
  return [data, loading, () => setReload((r) => r + 1), error]
}

// Every column of a workout except the sets (`entries`, by far the biggest
// part). For screens that only need dates, names, durations and coach
// feedback, like Home.
export const SESSION_LIGHT_COLUMNS =
  'id, user_id, routine_id, routine_name, category, date, notes, created_at, trainer_comment, started_at, duration_minutes, reviewed_at, trainer_comment_at, trainer_comment_seen_at, gym_id'

// One workout by id, read fresh (the edit screen starts its form from it).
// Returns [session, loading, refresh, error]; session is null when there is
// no such workout.
export function useSession(uid, id) {
  const [state, setState] = useState({ key: '', session: null, error: null })
  const [reload, setReload] = useState(0)
  const key = `${uid}|${id}`
  useEffect(() => {
    if (!uid || !id) return
    let cancelled = false
    supabase.from('sessions').select('*').eq('id', id).eq('user_id', uid).maybeSingle().then(({ data, error }) => {
      if (cancelled) return
      if (error) console.error(error)
      setState((prev) => ({ key, session: error ? (prev.key === key ? prev.session : null) : data || null, error: error || null }))
    })
    return () => {
      cancelled = true
    }
  }, [uid, id, key, reload])
  const mine = state.key === key
  return [mine ? state.session : null, !mine, () => setReload((r) => r + 1), mine ? state.error : null]
}

// Reads the shared global_exercises table — no user_id filter, since it's
// readable by every signed-in account (see supabase-global-library-upgrade.sql).
export function useGlobalExercises() {
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    readAll(() => supabase.from('global_exercises').select('*').order('name', { ascending: true }))
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) {
          console.error(error)
          setError(error)
        } else {
          setError(null)
          setData(data || [])
        }
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reload])

  return [data, loading, () => setReload((r) => r + 1), error]
}

// Fetches a single profile row (for the effective/acted-as user, which
// AdminContext's own `profile` doesn't cover — that one is always the
// logged-in admin's own row). Used for per-person settings that a
// trainee sets for themselves, like which Dashboard style they prefer.
export function useProfile(uid) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!uid) return
    let cancelled = false
    setLoading(true)
    supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .single()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error(error)
        setData(data || null)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [uid, reload])

  return [data, loading, () => setReload((r) => r + 1)]
}

export async function updateDashboardStyle(uid, style) {
  const { error } = await supabase.from('profiles').update({ dashboard_style: style }).eq('id', uid)
  if (error) throw error
}

// ---- Consent (terms acceptance) ----
// Reads the newest acceptance for this person. The table only allows
// inserts, so accepting again simply adds a row and the history is kept.
export async function fetchLatestConsent(uid, docKey) {
  const { data, error } = await supabase
    .from('consents')
    .select('*')
    .eq('user_id', uid)
    .eq('doc_key', docKey)
    .order('version', { ascending: false })
    .order('accepted_at', { ascending: false })
    .limit(1)
  if (error) throw error
  return data?.[0] || null
}

export async function recordConsent(uid, consent) {
  return recordConsents(uid, [consent])
}

// Several acceptances saved together: either all are recorded or none.
export async function recordConsents(uid, consents) {
  const { error } = await supabase.from('consents').insert(
    consents.map((consent) => ({
      user_id: uid,
      doc_key: consent.docKey,
      version: consent.version,
      variant: consent.variant,
      lang: consent.lang,
      text_sha256: consent.textSha256,
      guardian_name: consent.guardianName || null,
      guardian_contact: consent.guardianContact || null,
    })),
  )
  if (error) throw error
}

// ---- Weekly schedule (recurring — "Sunday is always Pull Day") ----
// day_of_week: 0 = Sunday ... 6 = Saturday. slot: 0-2, up to three
// independent routines per day (e.g. cardio + strength on the same day).
// A day with no row for a slot, or a row with routine_id null, both mean
// that slot is empty — a day only counts as a full rest day when every
// slot is empty.
export async function setScheduleDay(uid, dayOfWeek, slot, routineId) {
  const { error } = await supabase
    .from('weekly_schedule')
    .upsert(
      { user_id: uid, day_of_week: dayOfWeek, slot, routine_id: routineId, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,day_of_week,slot' },
    )
  if (error) throw error
}

// ---- Exercises ----
export async function addExercise(uid, exercise) {
  forgetCollection('exercises')
  const { data, error } = await supabase
    .from('exercises')
    .insert({
      user_id: uid,
      name: exercise.name,
      name_he: (exercise.nameHe || '').trim() || null,
      category: exercise.category || 'strength', // 'strength' | 'mobility' | 'cardio'
      video_url: exercise.videoUrl || '',
      notes: exercise.notes || '',
      unit: exercise.unit || 'kg', // weight unit, or distance unit (km/mi) for cardio
      bodyweight: !!exercise.bodyweight,
      // Only sent when on, so adding a normal exercise works even before the
      // `timed` column exists in Supabase.
      ...(exercise.timed ? { timed: true } : {}),
      intensity_type: exercise.intensityType || 'rpe', // 'rpe' | 'hr_zone', cardio only
      track_rir: !!exercise.trackRir, // strength/bodyweight only — reps in reserve per set
      // Own rest between sets. Only sent when set, so adding an exercise works
      // even before the `rest_seconds` column exists in Supabase.
      ...(exercise.restSeconds != null ? { rest_seconds: exercise.restSeconds } : {}),
      // The coach's pick of demo clip. Only sent when set, so adding an
      // exercise works even before the `clip` column exists in Supabase.
      ...(exercise.clip ? { clip: exercise.clip } : {}),
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateExercise(uid, id, patch) {
  forgetCollection('exercises')
  const row = {}
  if (patch.name !== undefined) row.name = patch.name
  if ('nameHe' in patch) row.name_he = (patch.nameHe || '').trim() || null
  if (patch.category !== undefined) row.category = patch.category
  if (patch.videoUrl !== undefined) row.video_url = patch.videoUrl
  if (patch.notes !== undefined) row.notes = patch.notes
  if (patch.unit !== undefined) row.unit = patch.unit
  if (patch.bodyweight !== undefined) row.bodyweight = patch.bodyweight
  if (patch.timed !== undefined) row.timed = patch.timed
  if (patch.intensityType !== undefined) row.intensity_type = patch.intensityType
  if (patch.trackRir !== undefined) row.track_rir = patch.trackRir
  if (patch.restSeconds !== undefined) row.rest_seconds = patch.restSeconds
  if (patch.clip !== undefined) row.clip = patch.clip || null
  const { error } = await supabase.from('exercises').update(row).eq('id', id).eq('user_id', uid)
  if (error) throw error
}

// Forgets the note that resurfaces on an exercise. Notes already saved in
// past workouts stay as they are.
export async function clearExerciseNote(uid, id) {
  const { error } = await supabase
    .from('exercises')
    .update({ last_note: null, last_note_date: null })
    .eq('id', id)
    .eq('user_id', uid)
  if (error) throw error
}

export async function deleteExercise(uid, id) {
  forgetCollection('exercises')
  const { error } = await supabase.from('exercises').delete().eq('id', id).eq('user_id', uid)
  if (error) throw error
}

// ---- Routines ----

// Copies a routine into ANOTHER person's account (admin → trainee). The
// routine's items point at exercise IDs, and those IDs belong to the
// source account — a trainee can't read or update someone else's
// exercises, so copying the IDs as-is left the trainee with a routine
// whose "previously logged" hints never worked and whose exercises never
// appeared in their own library. This maps every item onto the target
// person's own library instead: reuse their exercise if they already
// have one with the same name and category, otherwise create it.
export async function copyRoutineToUser(targetUid, routine) {
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase()
  const sourceIds = [...new Set((routine.exercises || []).map((it) => it.exerciseId).filter(Boolean))]

  const [{ data: targetExercises, error: e1 }, { data: sourceExercises, error: e2 }] = await Promise.all([
    supabase.from('exercises').select('*').eq('user_id', targetUid),
    sourceIds.length ? supabase.from('exercises').select('*').in('id', sourceIds) : Promise.resolve({ data: [] }),
  ])
  if (e1) throw e1
  if (e2) throw e2

  const pool = [...(targetExercises || [])]
  const mapped = []
  for (const it of routine.exercises || []) {
    const src = (sourceExercises || []).find((e) => e.id === it.exerciseId)
    const name = src?.name || it.name
    const category = src?.category || it.category || routine.category || 'strength'
    let match = pool.find((e) => norm(e.name) === norm(name) && e.category === category)
    if (!match) {
      match = await addExercise(targetUid, {
        name,
        nameHe: src?.name_he || null,
        category,
        unit: src?.unit || it.unit,
        bodyweight: src?.bodyweight ?? it.bodyweight,
        timed: src?.timed ?? it.timed,
        intensityType: src?.intensity_type || it.intensityType,
        trackRir: src?.track_rir,
        restSeconds: src?.rest_seconds ?? null,
        videoUrl: src?.video_url || it.videoUrl || '',
        notes: src?.notes || '',
        clip: src?.clip || null,
      })
      pool.push(match)
    }
    mapped.push({ ...it, exerciseId: match.id, name: match.name })
  }
  return addRoutine(targetUid, { name: routine.name, category: routine.category, exercises: mapped })
}
// Returns the new routine's id.
export async function addRoutine(uid, routine) {
  const { data, error } = await supabase
    .from('routines')
    .insert({
      user_id: uid,
      name: routine.name,
      category: routine.category || 'strength',
      exercises: routine.exercises || [],
    })
    .select('id')
    .single()
  if (error) throw error
  return data?.id
}

export async function updateRoutine(uid, id, patch) {
  const row = {}
  if (patch.name !== undefined) row.name = patch.name
  if (patch.category !== undefined) row.category = patch.category
  if (patch.exercises !== undefined) row.exercises = patch.exercises
  const { error } = await supabase.from('routines').update(row).eq('id', id).eq('user_id', uid)
  if (error) throw error
}

export async function deleteRoutine(uid, id) {
  const { error } = await supabase.from('routines').delete().eq('id', id).eq('user_id', uid)
  if (error) throw error
}

// A completed set/interval: strength & mobility need reps (weight optional
// for bodyweight exercises); cardio needs a duration (intensity/distance
// optional).
export function isCompletedSet(entry, s) {
  if (entry.category === 'cardio') {
    return s.duration !== '' && s.duration !== null && s.duration !== undefined && Number(s.duration) > 0
  }
  // Zero reps is not a set that was done.
  const repsOk = s.reps !== '' && s.reps !== null && s.reps !== undefined && Number(s.reps) >= 1
  const weightOk = entry.bodyweight ? true : s.weight !== '' && s.weight !== null
  return repsOk && weightOk
}

// Throws before anything is saved when a set holds a number outside its limits
// (see setLimits.js), so nothing absurd is stored and nothing typed is dropped
// or changed behind the person's back. Every number checked is one the person
// can see (it carries a range hint under its set) and fix, and the screens say
// which exercise and set. Not used for a workout sent from the offline queue.
export function assertSetsInRange(entries) {
  if (findOutOfRange(entries)) {
    const err = new Error('SET_RANGE')
    err.code = 'SET_RANGE'
    throw err
  }
}

// Same check for an edit of a saved workout: a set that is exactly as it was
// saved is not checked again (an old workout may hold a number from before
// the limits existed and must still be re-savable after editing something
// else); a set that was added or changed here is checked as usual.
// Returns where the first bad one is (see findOutOfRange), or null.
const SET_KEYS = ['weight', 'reps', 'rir', 'duration', 'intensity', 'distance']
const setSig = (s) => SET_KEYS.map((k) => (s?.[k] === '' || s?.[k] == null ? '' : String(s[k]))).join('|')
export function findChangedOutOfRange(entries, original) {
  const used = new Set()
  const changed = (entries || []).map((entry, i) => {
    const orig = (original || [])[i]?.exerciseId === entry.exerciseId ? original[i] : (original || []).find((o, j) => !used.has(j) && o.exerciseId === entry.exerciseId)
    const pool = (orig?.sets || []).map(setSig)
    if (orig) used.add((original || []).indexOf(orig))
    return {
      ...entry,
      sets: (entry.sets || []).map((s) => {
        const at = pool.indexOf(setSig(s))
        if (at === -1) return s
        pool.splice(at, 1)
        return {} // exactly as saved: nothing to check
      }),
    }
  })
  return findOutOfRange(changed)
}

// Strips sets that were planned but never filled in (e.g. a routine that
// targets 3 sets when only 2 were done), and exercises left with no
// completed sets at all. Without this, blank sets were stored permanently —
// inflating set counts in History, showing empty rows on the session page,
// and tripping up anything that reads history later (the admin PR alert
// crashed on exactly this once).
export function cleanEntries(entries) {
  return (entries || [])
    .map((e) => ({ ...e, sets: (e.sets || []).filter((s) => isCompletedSet(e, s)) }))
    .filter((e) => e.sets.length > 0)
}

// ---- Sessions (a completed workout log) ----
// `skipRangeCheck` is for a workout sent from the offline queue: it was made
// (maybe by an older version of the app) before the person could be asked to
// fix a number, so it is sent as it was. The limits are for new input.
export async function logSession(uid, session, { skipRangeCheck = false } = {}) {
  forgetCollection('sessions')
  forgetCollection('exercises')
  if (!skipRangeCheck) assertSetsInRange(session.entries)
  session = { ...session, entries: cleanEntries(session.entries) }
  if (session.entries.length === 0) {
    const err = new Error('EMPTY_SESSION')
    err.code = 'EMPTY_SESSION'
    throw err
  }
  // The id is made once per workout on the client, so a Finish retried after
  // a timeout (the first request may have landed) can't create a second row.
  const row = {
    ...(session.id ? { id: session.id } : {}),
    user_id: uid,
    routine_id: session.routineId || null,
    routine_name: session.routineName || 'Freestyle',
    category: session.category || 'strength',
    date: session.date,
    notes: session.notes || '',
    entries: session.entries,
    // Only sent for an extra gym, so someone with one gym never needs the
    // gyms migration to log a workout.
    ...(session.gymId ? { gym_id: session.gymId } : {}),
    ...(session.startedAt ? { started_at: session.startedAt } : {}),
    ...(session.durationMinutes != null ? { duration_minutes: session.durationMinutes } : {}),
  }
  const { error: sessionError, status } = session.id
    ? await supabase.from('sessions').upsert(row, { onConflict: 'id' })
    : await supabase.from('sessions').insert(row)
  if (sessionError) {
    // The HTTP status tells a refusal (4xx) from a server hiccup (5xx), which
    // the offline queue needs to know (see outbox.js).
    if (status && sessionError.status == null) sessionError.status = status
    throw sessionError
  }

  // Only overwrite an exercise's remembered note when a new one was
  // actually written — a session with no note shouldn't erase "seat on 4".
  const noteFields = (entry) =>
    entry.notes && entry.notes.trim() ? { last_note: entry.notes.trim(), last_note_date: session.date } : {}

  // Denormalize "last performance" onto each exercise for quick lookup
  // when building the next session.
  // In parallel: the session is already saved, so a failed update here only
  // logs (the hint just stays stale) and never fails the Finish.
  // "Last time" is the newest workout, not the one saved last: a workout
  // logged for an earlier date (or an old one sent late from the offline
  // queue) leaves it alone. On the same day the later-saved workout wins.
  const exerciseIds = [...new Set(session.entries.map((e) => e.exerciseId).filter(Boolean))]
  const lastDates = new Map()
  let lastDatesKnown = false
  if (exerciseIds.length) {
    try {
      const { data, error } = await supabase.from('exercises').select('id, last_date').in('id', exerciseIds).eq('user_id', uid)
      if (error) console.error(error)
      else {
        lastDatesKnown = true
        for (const row of data || []) lastDates.set(row.id, row.last_date || null)
      }
    } catch (err) {
      console.error(err)
    }
  }
  await Promise.all(
    session.entries.map(async (entry) => {
      if (!entry.exerciseId) return
      // Can't tell which is newer: keep what's there rather than risk
      // putting an old workout over a newer one.
      if (!lastDatesKnown) return
      const currentLast = lastDates.get(entry.exerciseId)
      if (currentLast && session.date < currentLast) return
      const completedSets = workingSets(entry.sets).filter((s) => isCompletedSet(entry, s))
      if (completedSets.length === 0) return
      const last = completedSets[completedSets.length - 1]

      const fields =
        entry.category === 'cardio'
          ? {
              last_weight: Number(last.duration) || 0, // minutes
              last_reps: Number(last.intensity) || 0,
              last_distance: last.distance !== '' && last.distance != null ? Number(last.distance) : null,
              last_date: session.date,
              ...noteFields(entry),
              last_sets: completedSets.map((s) => ({
                duration: Number(s.duration) || 0,
                intensity: Number(s.intensity) || 0,
                distance: s.distance !== '' && s.distance != null ? Number(s.distance) : null,
              })),
            }
          : {
              last_weight: Number(last.weight) || 0,
              last_reps: Number(last.reps),
              last_date: session.date,
              ...noteFields(entry),
              last_sets: completedSets.map((s) => ({
                weight: Number(s.weight) || 0,
                reps: Number(s.reps),
                ...(s.rir !== '' && s.rir != null ? { rir: Number(s.rir) } : {}),
              })),
            }
      try {
        const { error } = await supabase.from('exercises').update(fields).eq('id', entry.exerciseId).eq('user_id', uid)
        if (error) console.error(error)
      } catch (err) {
        console.error(err)
      }
    }),
  )
}

// What the offline queue sends with (see outbox.js).
export const logQueuedSession = (uid, session) => logSession(uid, session, { skipRangeCheck: true })

export async function deleteSession(uid, id) {
  forgetCollection('sessions')
  // Note which exercises this session touched BEFORE it's gone, so their
  // "previously logged" hint can be recalculated afterwards.
  // If this read fails nothing has been deleted yet, so failing here is true.
  const { data: existing, error: readError } = await supabase.from('sessions').select('entries').eq('id', id).eq('user_id', uid).maybeSingle()
  if (readError) throw readError
  const { error } = await supabase.from('sessions').delete().eq('id', id).eq('user_id', uid)
  if (error) throw error
  // The workout is gone: from here on the delete succeeded, whatever happens
  // to the hint (see refreshLastKnown).
  await refreshLastKnown(uid, (existing?.entries || []).map((e) => e.exerciseId))
}

// The "last time" hint is a follow-up to a save or delete that already
// worked, so it never makes that save or delete report a failure. It is
// retried once; if it still fails the exercises are remembered on this device
// and repaired by the next edit or delete (and the hint is never worse than
// the stale value it was).
// One key per person, holding the account id as a ":" piece so deleting the
// account clears it (see localData.js).
const pendingHintsKey = (uid) => `omes:hintRepair:${uid}`
function pendingHints(uid) {
  try {
    const ids = JSON.parse(localStorage.getItem(pendingHintsKey(uid)) || '[]')
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}
function setPendingHints(uid, ids) {
  try {
    if (ids.length) localStorage.setItem(pendingHintsKey(uid), JSON.stringify(ids))
    else localStorage.removeItem(pendingHintsKey(uid))
  } catch {
    // storage unavailable: the hint just stays as it was
  }
}
async function refreshLastKnown(uid, exerciseIds) {
  const ids = [...new Set([...(exerciseIds || []), ...pendingHints(uid)].filter(Boolean))]
  if (!ids.length) return
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await recomputeLastKnown(uid, ids)
      setPendingHints(uid, [])
      return
    } catch (err) {
      console.error(err)
      if (attempt === 0) await new Promise((r) => setTimeout(r, 400))
    }
  }
  setPendingHints(uid, ids)
}

// Rebuilds the cached "last time you did this" values on an exercise from
// whatever sessions actually exist now.
//
// Those values are a snapshot written when a session is logged, which is
// fine for new sessions but wrong the moment history changes underneath
// them: edit last Monday's bench from 80 to 82.5, or delete a session
// entirely, and the hint kept showing the old number — the very number
// people use to decide what to lift. This recomputes it from the real
// sessions instead.
export async function recomputeLastKnown(uid, exerciseIds) {
  const ids = [...new Set((exerciseIds || []).filter(Boolean))]
  if (ids.length === 0) return

  const { data: sessions, error } = await readAll(() =>
    supabase
      .from('sessions')
      .select('date, created_at, entries')
      .eq('user_id', uid)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false }),
  )
  if (error) throw error

  let failure = null
  for (const exerciseId of ids) {
    let found = null
    for (const s of sessions || []) {
      const entry = (s.entries || []).find((e) => e.exerciseId === exerciseId)
      if (!entry) continue
      const completed = workingSets(entry.sets).filter((set) => isCompletedSet(entry, set))
      if (completed.length === 0) continue
      found = { session: s, entry, completed }
      break
    }

    // No sessions left for this exercise — clear the hint rather than
    // leaving a number from a workout that no longer exists.
    if (!found) {
      const { error: clearError } = await supabase
        .from('exercises')
        .update({ last_weight: null, last_reps: null, last_distance: null, last_date: null, last_sets: null })
        .eq('id', exerciseId)
        .eq('user_id', uid)
      if (clearError) failure = clearError
      continue
    }

    const { session, entry, completed } = found
    const last = completed[completed.length - 1]
    const isCardio = entry.category === 'cardio'
    const { error: hintError } = await supabase
      .from('exercises')
      .update({
        last_weight: isCardio ? Number(last.duration) || 0 : Number(last.weight) || 0,
        last_reps: isCardio ? Number(last.intensity) || 0 : Number(last.reps),
        ...(isCardio ? { last_distance: last.distance === '' || last.distance == null ? null : Number(last.distance) } : {}),
        last_date: session.date,
        last_sets: completed.map((s) =>
          isCardio
            ? {
                duration: Number(s.duration) || 0,
                intensity: Number(s.intensity) || 0,
                ...(s.distance === '' || s.distance == null ? {} : { distance: Number(s.distance) }),
              }
            : {
                weight: Number(s.weight) || 0,
                reps: Number(s.reps),
                ...(s.rir !== '' && s.rir != null ? { rir: Number(s.rir) } : {}),
              },
        ),
      })
      .eq('id', exerciseId)
      .eq('user_id', uid)
    if (hintError) failure = hintError
  }
  // After trying every exercise, so one refusal doesn't leave the rest stale.
  if (failure) throw failure
}

// Trainer feedback on a specific session — kept separate from the
// trainee's own notes. The UI only exposes this to admins, but it rides on
// the existing sessions RLS policy (admin can update any row) rather than
// needing its own.
export async function updateTrainerComment(uid, sessionId, comment) {
  forgetCollection('sessions')
  const { error } = await supabase
    .from('sessions')
    .update({ trainer_comment: comment })
    .eq('id', sessionId)
    .eq('user_id', uid)
  if (error) throw error
}

// Feedback the trainee hasn't opened since the coach last wrote it. Feedback
// from before trainer_comment_at existed has no time and counts as read.
export function hasUnreadFeedback(s) {
  return !!(s?.trainer_comment && s.trainer_comment_at && (!s.trainer_comment_seen_at || new Date(s.trainer_comment_seen_at) < new Date(s.trainer_comment_at)))
}

export async function markFeedbackSeen(uid, sessionId) {
  forgetCollection('sessions')
  const { error } = await supabase
    .from('sessions')
    .update({ trainer_comment_seen_at: new Date().toISOString() })
    .eq('id', sessionId)
    .eq('user_id', uid)
  if (error) throw error
}

// Editing a past session changes that session's own row, then rebuilds the
// "last time" hint of every exercise it had or now has from the sessions that
// actually exist (recomputeLastKnown), so a corrected number shows up there.
export async function updateSession(uid, id, patch) {
  forgetCollection('sessions')
  const row = {}
  if (patch.date !== undefined) row.date = patch.date
  if (patch.notes !== undefined) row.notes = patch.notes
  if (patch.gymId !== undefined) row.gym_id = patch.gymId || null

  // Exercises in the session before the edit, so one removed by the edit
  // still gets its hint recalculated; also what counts as "untouched" for
  // the range check.
  // If this read fails nothing has been saved yet, so failing here is true.
  const { data: before, error: readError } = await supabase.from('sessions').select('entries').eq('id', id).eq('user_id', uid).maybeSingle()
  if (readError) throw readError
  if (patch.entries !== undefined) {
    if (findChangedOutOfRange(patch.entries, before?.entries)) {
      const err = new Error('SET_RANGE')
      err.code = 'SET_RANGE'
      throw err
    }
    row.entries = cleanEntries(patch.entries)
  }

  const { error } = await supabase.from('sessions').update(row).eq('id', id).eq('user_id', uid)
  if (error) throw error

  const touched = [
    ...(before?.entries || []).map((e) => e.exerciseId),
    ...(row.entries || []).map((e) => e.exerciseId),
  ]
  // Saved: the hint is best effort and never turns this into a failure.
  await refreshLastKnown(uid, touched)
}

// ---- Body weight tracking ----
export async function addBodyWeightEntry(uid, entry) {
  const { error } = await supabase.from('body_weight_logs').insert({
    user_id: uid,
    date: entry.date,
    weight: Number(entry.weight),
    unit: entry.unit || 'kg',
  })
  if (error) throw error
}

export async function updateBodyWeightEntry(uid, id, patch) {
  const row = {}
  if (patch.date !== undefined) row.date = patch.date
  if (patch.weight !== undefined) row.weight = Number(patch.weight)
  if (patch.unit !== undefined) row.unit = patch.unit
  const { data, error } = await supabase.from('body_weight_logs').update(row).eq('id', id).eq('user_id', uid).select('id')
  if (error) throw error
  // false when the entry is gone (deleted here or elsewhere): nothing was saved.
  return !!data?.length
}

export async function deleteBodyWeightEntry(uid, id) {
  const { error } = await supabase.from('body_weight_logs').delete().eq('id', id).eq('user_id', uid)
  if (error) throw error
}
