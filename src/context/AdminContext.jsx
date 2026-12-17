import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase.js'
import { useAuth } from './AuthContext.jsx'
import { readMyBrand, applyBrandColor } from '../lib/brand.js'

const AdminContext = createContext(null)

// How often, at most, coming back to the app re-reads the profile.
const RESUME_REFRESH_MS = 60_000
const ACTING_KEY = 'omes:acting'
// Remembers, per account on this phone, that the last profile read showed a
// plain trainee. If a later first read fails (no signal at the gym) the app
// still opens for them as before; coaches, owners, removed and never-seen
// accounts get the "try again" screen instead of the trainee app.
const plainKey = (uid) => `ironlog:plain:${uid}`
function rememberPlain(uid, data) {
  try {
    if (data && !data.is_admin && !data.is_coach && !data.removed_at) localStorage.setItem(plainKey(uid), '1')
    else localStorage.removeItem(plainKey(uid))
  } catch {
    // storage unavailable
  }
}
function wasPlain(uid) {
  try {
    return localStorage.getItem(plainKey(uid)) === '1'
  } catch {
    return false
  }
}

export function AdminProvider({ children }) {
  const { user } = useAuth()
  const [profile, setProfile] = useState(null)
  const [loadingProfile, setLoadingProfile] = useState(true)
  // The first read of the profile failed: the app can't tell a trainee from a
  // coach yet, so it asks to try again instead of opening as a trainee.
  const [profileFailed, setProfileFailed] = useState(false)
  const [profileTick, setProfileTick] = useState(0)
  // Whose profile is loaded (see the profile effect below).
  const loadedFor = useRef(null)
  const [actingAs, setActingAsState] = useState(null)
  // Acting as a trainee lives in memory only, so a reload drops it. A note of
  // who was being viewed (this tab only) lets the app take the coach back to
  // that person's page instead of leaving the trainee's page on the coach's
  // own data. Read once, before anything can clear it.
  const [leftActing, setLeftActing] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(ACTING_KEY) || 'null')
    } catch {
      return null
    }
  })
  // What the person's coach switched off for them (supabase-coach-extras.sql);
  // empty until that runs.
  const [traineeSettings, setTraineeSettings] = useState({})
  // The coach's look (supabase-coach-branding.sql): name, accent, logo.
  const [brand, setBrand] = useState({})
  const [brandTick, setBrandTick] = useState(0)
  // Goes up when the app comes back to the front, so what a coach changed
  // meanwhile (nutrition switched off, a new look) is picked up. Quietly:
  // the screen stays as it is while the answers come in.
  const [resumeTick, setResumeTick] = useState(0)
  useEffect(() => {
    let last = Date.now()
    const onShow = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < RESUME_REFRESH_MS) return
      last = Date.now()
      setResumeTick((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [])

  useEffect(() => {
    if (!user) {
      setBrand({})
      applyBrandColor(null)
      return
    }
    let cancelled = false
    readMyBrand().then((read) => {
      if (cancelled) return
      // A failed re-read on coming back keeps the look already on screen.
      if (!read && resumeTick) return
      const b = read || {}
      setBrand(b)
      applyBrandColor(b.color)
    })
    return () => {
      cancelled = true
    }
  }, [user, brandTick, resumeTick])

  useEffect(() => {
    if (!user) return setTraineeSettings({})
    supabase
      .from('trainee_settings')
      .select('*')
      .eq('user_id', user.uid)
      .maybeSingle()
      .then(
        ({ data, error }) => {
          // A failed re-read keeps what was known.
          if (!error || !resumeTick) setTraineeSettings(data || {})
        },
        () => !resumeTick && setTraineeSettings({}),
      )
  }, [user, resumeTick])

  useEffect(() => {
    if (!user) {
      loadedFor.current = null
      setProfile(null)
      setProfileFailed(false)
      setLoadingProfile(false)
      return
    }
    let cancelled = false
    // A re-read for the same person (their name or email changed) keeps the
    // profile already on screen while it loads, and keeps it if the re-read
    // fails. Screens only wait, and lose their place, for a different person.
    const samePerson = loadedFor.current === user.uid
    if (!samePerson) {
      setProfile(null)
      setLoadingProfile(true)
      setProfileFailed(false)
    }
    supabase
      .from('profiles')
      .select('*')
      .eq('id', user.uid)
      .single()
      .then(
        ({ data, error }) => ({ data, error }),
        (error) => ({ data: null, error }),
      )
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error(error)
        if (data || !samePerson) {
          setProfile(data || null)
          loadedFor.current = data ? user.uid : null
          setProfileFailed(!data && !wasPlain(user.uid))
        }
        if (data) rememberPlain(user.uid, data)
        setLoadingProfile(false)
      })
    return () => {
      cancelled = true
    }
  }, [user, resumeTick, profileTick])

  useEffect(() => {
    setActingAsState(null)
    try {
      sessionStorage.removeItem(ACTING_KEY)
    } catch {
      // storage unavailable
    }
  }, [user?.uid])

  // The owner is the original admin; other coaches only manage their own
  // trainees. isAdmin stays as "any coach" so coach features work for both,
  // and owner-only things (error logs, verifying shared foods) use isOwner.
  const isOwner = !!profile?.is_admin
  // A frozen coach keeps their account but, like a trainee, sees only their
  // own data until the owner unfreezes them.
  const coachFrozen = !isOwner && !!profile?.is_coach && !!profile?.coach_frozen
  // Someone removed from the app can only download their data or delete
  // their account (see Account's removed view).
  const removed = !isOwner && !!profile?.removed_at
  const isCoach = isOwner || (!!profile?.is_coach && !coachFrozen && !removed)
  const isAdmin = isCoach
  // Nutrition is on for everyone by default; a coach can switch it off for
  // one trainee. Coaches always have it.
  const nutritionAllowed = isCoach || profile?.nutrition_enabled !== false

  function setActingAs(uid, name, email) {
    setActingAsState(uid ? { uid, name, email } : null)
    try {
      if (uid && user) sessionStorage.setItem(ACTING_KEY, JSON.stringify({ coach: user.uid, uid }))
      else sessionStorage.removeItem(ACTING_KEY)
    } catch {
      // storage unavailable: a reload then simply lands on the coach's own pages
    }
  }

  const value = {
    profile,
    isAdmin,
    isOwner,
    isCoach,
    coachFrozen,
    removed,
    nutritionAllowed,
    traineeSettings,
    brand,
    refreshBrand: () => setBrandTick((n) => n + 1),
    loadingProfile,
    profileFailed,
    retryProfile: () => setProfileTick((n) => n + 1),
    leftActing,
    clearLeftActing: () => setLeftActing(null),
    actingAs,
    setActingAs,
    effectiveUid: actingAs?.uid || user?.uid,
    effectiveName: actingAs?.name || profile?.full_name || user?.email,
  }

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
}

export function useAdmin() {
  const ctx = useContext(AdminContext)
  if (!ctx) throw new Error('useAdmin must be used within AdminProvider')
  return ctx
}
