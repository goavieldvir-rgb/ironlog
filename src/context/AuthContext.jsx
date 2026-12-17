import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { supabase, isPasswordRecovery, clearPasswordRecovery, signupRedirect } from '../supabase.js'
import { removeDeviceReminder } from '../lib/push.js'
import { dropExpiredDrafts } from '../lib/draft.js'
import { flushOutbox } from '../lib/outbox.js'
import { logQueuedSession, clearCollectionCache } from '../lib/db.js'
import { assurance } from '../lib/mfa.js'
import { forgetPage } from '../lib/lastPage.js'

const AuthContext = createContext(null)

// How long the saved sign-in may take to come back before the launch screen
// gives way to a "can't connect" screen, and how often it is tried again.
const SLOW_START_MS = 8000
const RETRY_MS = 5000

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  // True while the person is signed in only through a reset-password link
  // and hasn't chosen a new password yet.
  const [recovery, setRecovery] = useState(isPasswordRecovery)
  // Two-step verification: { currentLevel, nextLevel } for this session, or
  // null while it's being read. Changes on every sign-in and code check.
  const [mfa, setMfa] = useState(null)
  const [authEvents, setAuthEvents] = useState(0)

  // True while someone has a saved sign-in on this phone but the sign-in
  // service can't be reached to renew it (it has expired, so no data can be
  // read yet). The app keeps trying by itself rather than showing the login
  // form, where a password would fail for the same reason.
  const [unreachable, setUnreachable] = useState(false)
  const [retryNow, setRetryNow] = useState(() => () => {})

  useEffect(() => {
    let stopped = false
    let retry
    let settled = false

    const settle = (session) => {
      settled = true
      clearTimeout(retry)
      clearTimeout(slow)
      setUser(session?.user ?? null)
      setRecovery(isPasswordRecovery())
      setUnreachable(false)
      setLoading(false)
    }

    const check = () => {
      clearTimeout(retry)
      supabase.auth
        .getSession()
        // Anything unexpected: the login form, as before.
        .catch(() => ({ data: { session: null }, error: null }))
        .then(({ data, error }) => {
          if (stopped) return
          const session = data?.session ?? null
          // Only a saved sign-in is ever renewed, so this error means there is
          // one and the server didn't answer (offline, or the service is
          // down). Supabase keeps the saved sign-in in that case. A sign-in
          // the server refused is removed instead and comes back as plain
          // "no session".
          if (!session && error && isAuthRetryableFetchError(error)) {
            // Signed in meanwhile (the listener below): nothing to wait for.
            if (settled) return
            setUnreachable(true)
            // One chain only, even when Try again overlapped an earlier try.
            clearTimeout(retry)
            retry = setTimeout(check, RETRY_MS)
            return
          }
          settle(session)
        })
    }

    // The first try can hang for most of a minute when the service is down.
    const slow = setTimeout(() => {
      if (!stopped && !settled) setUnreachable(true)
    }, SLOW_START_MS)

    setRetryNow(() => check)
    check()

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      // The start-up report of "nobody signed in" is left to the check above,
      // which can tell a real sign-out from a server that didn't answer.
      if (event === 'INITIAL_SESSION' && !session) return
      settle(session)
      setAuthEvents((n) => n + 1)
    })

    return () => {
      stopped = true
      clearTimeout(retry)
      clearTimeout(slow)
      listener.subscription.unsubscribe()
    }
  }, [])

  // Read outside the auth callback: calling Supabase from inside it can stall.
  const refreshMfa = () =>
    assurance()
      .then(setMfa)
      .catch((err) => {
        console.error(err)
        // Unknown: carry on with what was known before (coming back to the
        // app re-reads this, and a failed re-read must not change the
        // screen). On a first read, assume no two-step: without the code the
        // database still refuses the data of anyone who has it on.
        setMfa((known) => known || { currentLevel: 'aal1', nextLevel: 'aal1' })
      })

  useEffect(() => {
    if (!user) {
      setMfa(null)
      return
    }
    refreshMfa()
  }, [user?.id, authEvents])

  // The same object for as long as the person is the same. Supabase reports
  // "signed in" again every time the app comes back to the front, and a new
  // object each time would make every screen reload the profile and lose
  // its place.
  const uid = user?.id || null
  const email = user?.email || null
  const displayName = user?.user_metadata?.full_name || ''
  const createdAt = user?.created_at || null
  const publicUser = useMemo(
    () => (uid ? { uid, email, displayName, createdAt } : null),
    [uid, email, displayName, createdAt],
  )

  const value = {
    user: publicUser,
    loading: loading || (!!user && !mfa),
    // Still on the launch screen because the server isn't answering.
    unreachable: loading && unreachable,
    retryNow,
    // Gives up on the saved sign-in and shows the login form. Signing out
    // the usual way asks the server first, which is the thing not answering,
    // so this phone's copy is dropped directly and the app starts over.
    // Unfinished workouts stay: they are kept per account.
    forgetSavedLogin: () => {
      const key = supabase.auth.storageKey
      try {
        if (key) {
          localStorage.removeItem(key)
          localStorage.removeItem(`${key}-user`)
        }
      } catch { /* storage unavailable */ }
      forgetPage()
      window.location.reload()
    },
    recovery,
    mfa,
    // Signed in with the password but not yet with the authenticator code.
    needsCode: !!mfa && mfa.nextLevel === 'aal2' && mfa.currentLevel !== 'aal2',
    hasTwoStep: mfa?.nextLevel === 'aal2',
    refreshMfa,
    finishRecovery: () => {
      clearPasswordRecovery()
      setRecovery(false)
    },
    login: async (email, password, captchaToken) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } })
      if (error) throw error
    },
    // Resolves true when the account still needs its email confirmed.
    signup: async (email, password, displayName, captchaToken) => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: displayName }, captchaToken, emailRedirectTo: signupRedirect() },
      })
      if (error) throw error
      return !data?.session
    },
    resendConfirmation: async (email, captchaToken) => {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: signupRedirect(), captchaToken },
      })
      if (error) throw error
    },
    logout: async () => {
      // Best effort, but never let a slow connection stall signing out.
      // Workouts still waiting to sync get one more try while signed in;
      // whatever can't be sent stays on this phone for the next sign-in.
      if (user) {
        await Promise.race([
          Promise.all([removeDeviceReminder(user.id), flushOutbox(user.id, logQueuedSession).catch(() => {})]),
          new Promise((r) => setTimeout(r, 3000)),
        ])
      }
      // Unfinished workouts stay on the phone for the next sign-in (see draft.js).
      dropExpiredDrafts()
      clearCollectionCache()
      forgetPage()
      return supabase.auth.signOut()
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
