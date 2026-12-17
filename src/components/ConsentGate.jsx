import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { fetchLatestConsent, recordConsents } from '../lib/db.js'
import { fetchPhotoStatus } from '../lib/photos.js'
import { PHOTOS_DOC_KEY, PHOTOS_VERSION } from '../legal/photos.js'
import { privacyFor } from '../legal/privacy.js'
import { termsFor, termsPlainText, hashText, TERMS_VERSION, TERMS_DOC_KEY } from '../legal/terms.js'
import { Button, Card, Field } from './ui.jsx'
import { useMyCoach } from '../lib/myCoach.js'
import { PrivacySections } from './Privacy.jsx'
import { ScreenLoader } from './Loading.jsx'
import Wordmark from './Wordmark.jsx'

const CHECK_TIMEOUT_MS = 8000

// The accepted version is cached per user so a slow or missing connection
// never locks out someone who has already agreed. localStorage can throw
// (private windows, blocked site data), so every access is guarded.
const consentKey = (uid) => `ironlog:consent:${uid}`

function readCachedConsent(uid) {
  try {
    return Number(localStorage.getItem(consentKey(uid))) || 0
  } catch {
    return 0
  }
}

function writeCachedConsent(uid, version) {
  try {
    localStorage.setItem(consentKey(uid), String(version))
  } catch {
    /* cache is a convenience only */
  }
}

function clearCachedConsent(uid) {
  try {
    localStorage.removeItem(consentKey(uid))
  } catch {
    /* cache is a convenience only */
  }
}

// Shown after signing in, before anything else, until the current version
// of the terms has been accepted. Gating here rather than at signup means
// it also reaches everyone who already has an account, and asks again
// whenever the wording changes.
export default function ConsentGate({ uid, children }) {
  const { logout } = useAuth()
  const { t, lang, setLang } = useLanguage()
  const coach = useMyCoach()
  const { toast } = useFeedback()
  const [state, setState] = useState('checking') // checking | needed | ok | error
  const [isMinor, setIsMinor] = useState(false)
  const [guardianName, setGuardianName] = useState('')
  const [guardianContact, setGuardianContact] = useState('')
  const [readToEnd, setReadToEnd] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showPrivacy, setShowPrivacy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const scrollRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    if (!uid) return
    // An already-accepted trainee must never be blocked by the network:
    // trust the cached acceptance straight away and re-check quietly.
    const cachedOk = readCachedConsent(uid) >= TERMS_VERSION
    setState(cachedOk ? 'ok' : 'checking')
    const check = fetchLatestConsent(uid, TERMS_DOC_KEY)
    const answer = cachedOk
      ? check
      : Promise.race([
          check,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Consent check timed out')), CHECK_TIMEOUT_MS)),
        ])
    answer
      .then((row) => {
        if (cancelled) return
        if (row && row.version >= TERMS_VERSION) {
          writeCachedConsent(uid, row.version)
          setState('ok')
        } else {
          clearCachedConsent(uid)
          setState('needed')
        }
      })
      .catch((err) => {
        console.error(err)
        // A failed background refresh changes nothing when the cache said ok.
        if (cachedOk) return
        // If the check itself fails (offline, or the table isn't there
        // yet), don't let anyone in without a recorded acceptance: show a
        // retry instead. Failing open would let people use the app having
        // never agreed to the terms.
        if (!cancelled) setState('error')
      })
    return () => {
      cancelled = true
    }
  }, [uid, attempt])

  // Switching between the adult and under-18 text means a different
  // document, so the "read it" check starts again.
  useEffect(() => {
    setReadToEnd(false)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [isMinor, lang])

  function onScroll(e) {
    const el = e.currentTarget
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) setReadToEnd(true)
  }

  // A short document on a big screen may not scroll at all — in that case
  // it has already been seen in full.
  useEffect(() => {
    const el = scrollRef.current
    if (el && el.scrollHeight <= el.clientHeight + 24) setReadToEnd(true)
  }, [isMinor, lang, state])

  const variant = isMinor ? 'minor' : 'adult'
  const doc = termsFor(lang, coach)[variant]
  const guardianOk = !isMinor || (guardianName.trim() && guardianContact.trim())

  async function accept() {
    setSaving(true)
    try {
      // Fingerprint of the exact wording shown, so the record says what
      // was agreed to, not just that something was.
      const textSha256 = await hashText(termsPlainText(lang, variant, coach))
      const records = [
        {
          docKey: TERMS_DOC_KEY,
          version: TERMS_VERSION,
          variant,
          lang,
          textSha256,
          guardianName: guardianName.trim(),
          guardianContact: guardianContact.trim(),
        },
      ]
      // The adult terms include progress photos, so accepting them switches
      // photos on in the same step. Not for under-18s (never offered), and
      // not for someone who switched photos off themselves: that choice
      // stands until they turn them back on from the Weight page.
      if (!isMinor) {
        const photos = await fetchPhotoStatus(uid)
        if (!photos.minor && !photos.enabled && !photos.withdrawn) {
          records.push({ docKey: PHOTOS_DOC_KEY, version: PHOTOS_VERSION, variant: 'granted', lang, textSha256 })
        }
      }
      await recordConsents(uid, records)
      writeCachedConsent(uid, TERMS_VERSION)
      setState('ok')
    } catch (err) {
      console.error(err)
      toast(t('feedback.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  if (state === 'checking') return <ScreenLoader />
  if (state === 'ok') return children

  if (state === 'error') {
    return (
      <div className="min-h-dvh bg-ink px-4 pb-8 flex justify-center" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 2rem)' }}>
        <div className="w-full max-w-lg flex flex-col gap-4 items-center text-center">
          <p className="text-chalkdim text-sm">{t('consent.checkFailed')}</p>
          <Button onClick={() => setAttempt((n) => n + 1)}>{t('consent.retry')}</Button>
          <button type="button" onClick={logout} className="text-chalkdim text-xs hover:text-chalk">
            {t('nav.logout')}
          </button>
        </div>
      </div>
    )
  }

  const privacyDoc = privacyFor(lang, coach)

  return (
    <div
      className="min-h-dvh bg-ink px-4 pb-8 flex justify-center"
      style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 2rem)' }}
    >
      <div className="w-full max-w-lg flex flex-col gap-4">
        <div>
          {/* A way out of this screen: the wrong account, or the wrong language. */}
          <div className="flex items-center justify-between gap-3 mb-1">
            <Wordmark height={13} className="text-chalkdim" />
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'he' : 'en')}
                className="hit flex rounded-md bg-surface2 p-0.5 text-xs num"
                title={t('layout.language')}
                aria-label={t('layout.language')}
              >
                <span className={`px-2 py-1 rounded ${lang === 'en' ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>EN</span>
                <span lang="he" className={`px-2 py-1 rounded ${lang === 'he' ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>עב</span>
              </button>
              <button type="button" onClick={logout} className="min-h-[44px] px-3 text-chalkdim text-xs hover:text-chalk">
                {t('nav.logout')}
              </button>
            </div>
          </div>
          <h1 className="text-3xl">{doc.title}</h1>
          <p className="text-chalkdim text-sm mt-1">{doc.intro}</p>
        </div>

        <Card className="flex items-center justify-between gap-3">
          <span className="text-sm">{t('consent.under18')}</span>
          <button
            type="button"
            onClick={() => setIsMinor((v) => !v)}
            aria-pressed={isMinor}
            className="press flex rounded-md bg-surface2 p-0.5 text-xs"
          >
            <span className={`px-3 py-1.5 rounded ${!isMinor ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>{t('common.no')}</span>
            <span className={`px-3 py-1.5 rounded ${isMinor ? 'bg-ink text-chalk' : 'text-chalkdim'}`}>{t('common.yes')}</span>
          </button>
        </Card>

        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="card p-5 max-h-[50dvh] overflow-y-auto flex flex-col gap-4"
        >
          {doc.sections.map((s) => (
            <div key={s.heading}>
              <h2 className="text-base mb-1">{s.heading}</h2>
              <p className="text-chalkdim text-sm leading-relaxed">{s.body}</p>
            </div>
          ))}
        </div>

        {/* Opens in place so nothing typed here is lost. */}
        <button
          type="button"
          onClick={() => setShowPrivacy((v) => !v)}
          aria-expanded={showPrivacy}
          className="text-chalkdim text-xs hover:text-brass w-fit"
        >
          {t('consent.readPrivacy')}
        </button>
        {showPrivacy && (
          <div className="card p-5 max-h-[50vh] overflow-y-auto">
            <PrivacySections doc={privacyDoc} />
          </div>
        )}

        {isMinor && (
          <Card className="flex flex-col gap-3">
            <Field label={doc.guardianName}>
              <input value={guardianName} onChange={(e) => setGuardianName(e.target.value)} enterKeyHint="next" className="w-full" />
            </Field>
            <Field label={doc.guardianContact}>
              <input value={guardianContact} onChange={(e) => setGuardianContact(e.target.value)} dir="ltr" enterKeyHint="done" className="w-full" />
            </Field>
            <p className="text-chalkdim text-xs">{t('consent.guardianNote')}</p>
          </Card>
        )}

        {!readToEnd && <p className="text-chalkdim text-xs text-center">{t('consent.scrollHint')}</p>}

        <Button onClick={accept} disabled={!readToEnd || !guardianOk || saving || coach === undefined} className="w-full">
          {saving ? t('consent.saving') : doc.accept}
        </Button>

        <p className="text-chalkdim text-xs text-center">{t('consent.recordNote')}</p>
      </div>
    </div>
  )
}
