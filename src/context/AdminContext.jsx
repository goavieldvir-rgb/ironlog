import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase.js'
import { useAuth } from './AuthContext.jsx'
import { readMyBrand, applyBrandColor } from '../lib/brand.js'

const AdminContext = createContext(null)

// How often, at most, coming back to the app re-reads the profile.
const RESUME_REFRESH_MS = 60_000

export function AdminProvider({ children }) {
  const { user } = useAuth()
  const [profile, setProfile] = useState(null)
  const [loadingProfile, setLoadingProfile] = useState(true)
  // Whose profile is loaded (see the profile effect below).
  const loadedFor = useRef(null)
  const [actingAs, setActingAsState] = useState(null)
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
        }
        setLoadingProfile(false)
      })
    return () => {
      cancelled = true
    }
  }, [user, resumeTick])

  useEffect(() => {
    setActingAsState(null)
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
