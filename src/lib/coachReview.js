import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase.js'

// What the coach needs to read one of a trainee's workouts without switching
// into their account: the full sessions (with their exercises and sets) and
// the trainee's exercise library. Coaches can already read both for their
// trainees; fetchTraineeDetail only brings the light session rows.
const LIMIT = 400

export async function fetchReviewData(uid) {
  const [sessions, exercises] = await Promise.all([
    supabase
      .from('sessions')
      .select('id, date, created_at, routine_id, routine_name, category, entries, notes, trainer_comment, reviewed_at, duration_minutes')
      .eq('user_id', uid)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(LIMIT),
    // Optional: names and the timed flag; the workout still reads without it.
    supabase
      .from('exercises')
      .select('id, name, name_he, timed')
      .eq('user_id', uid)
      .then(({ data, error }) => (error ? [] : data || []), () => []),
  ])
  if (sessions.error) throw sessions.error
  return { sessions: sessions.data || [], exercises }
}

// { data, loading, error, reload } for one trainee; `enabled` false waits.
export function useReviewData(uid, enabled = true) {
  const [state, setState] = useState({ uid: null, data: null, error: null })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!enabled || !uid) return
    let cancelled = false
    fetchReviewData(uid)
      .then((data) => !cancelled && setState({ uid, data, error: null }))
      .catch((error) => {
        console.error(error)
        if (!cancelled) setState({ uid, data: null, error })
      })
    return () => {
      cancelled = true
    }
  }, [uid, enabled, n])
  const mine = state.uid === uid
  const reload = useCallback(() => setN((x) => x + 1), [])
  return { data: mine ? state.data : null, error: mine ? state.error : null, loading: enabled && !!uid && !(mine && (state.data || state.error)), reload }
}
