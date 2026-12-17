import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, FileSpreadsheet, ShieldCheck, Trash2, KeyRound, LogOut, Smartphone, Sun, Moon } from 'lucide-react'
import { useThemePref } from '../lib/themeMode.js'
import { useAuth } from '../context/AuthContext.jsx'
import { applyCurrentTimed } from '../lib/timed.js'
import { useAdmin } from '../context/AdminContext.jsx'
import { useOwnerName } from '../lib/coach.js'
import { useLanguage } from '../context/LanguageContext.jsx'
import { sessionTitle, entryName, exerciseMap } from '../lib/names.js'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { supabase } from '../supabase.js'
import { readAll } from '../lib/readAll.js'
import { deleteAllPhotos } from '../lib/photos.js'
import { clearLocalDataFor } from '../lib/localData.js'
import { confirmedApps, removeApp, recoveryCodesLeft } from '../lib/mfa.js'
import { TwoStepSetup, makeAndShowRecoveryCodes } from './TwoStep.jsx'
import GymSettings from './GymSettings.jsx'
import { Button, Card, Field } from './ui.jsx'
import { friendlyAuthError } from '../lib/authErrors.js'

// Everything a person has in Omes, read fresh from the database (not
// from whatever a page happened to have loaded).
async function fetchAllData(uid) {
  const tables = [
    'exercises', 'routines', 'sessions', 'body_weight_logs', 'waist_logs', 'body_measurements', 'measurement_settings', 'trainee_settings', 'checkin_answers', 'weekly_schedule', 'progress_photos', 'gyms',
    'food_logs', 'nutrition_targets', 'saved_meals', 'food_favorites', 'water_logs', 'water_goals',
  ]
  // Each table's unique column(s), so a long list is read whole, page by page.
  const keyOf = { food_favorites: 'food_id', measurement_settings: 'user_id', trainee_settings: 'user_id', nutrition_targets: 'user_id', water_goals: 'user_id' }
  const results = await Promise.all(tables.map((tb) => readAll(() => supabase.from(tb).select('*').eq('user_id', uid), keyOf[tb] || 'id')))
  const { data: profile, error: pErr } = await supabase.from('profiles').select('*').eq('id', uid).single()
  if (pErr) throw pErr
  const out = { exported_at: new Date().toISOString(), profile }
  const failed = []
  results.forEach(({ data, error }, i) => {
    // A table that doesn't exist yet (a migration not run) shouldn't block
    // exporting everything else, but any other failure is reported, so a
    // file with missing data is never mistaken for a full copy.
    if (error) {
      console.error(tables[i], error)
      if (!['42P01', 'PGRST205'].includes(error.code)) failed.push(tables[i])
    }
    out[tables[i]] = data || []
  })
  return { data: out, failed }
}

function download(filename, text, type) {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// One row per logged set — opens directly in Excel / Google Sheets.
function toCsv(sessions, t, lang, exById) {
  const header = [
    'date', 'routine', 'exercise', 'category', 'set', 'weight', 'unit', 'reps', 'rir',
    'duration_min', 'intensity', 'distance', 'exercise_note', 'session_note', 'workout_minutes', 'warmup', 'seconds',
  ]
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = [header.join(',')]
  const sorted = [...sessions].sort((a, b) => (a.date < b.date ? -1 : 1))
  for (const s of sorted) {
    for (const e of s.entries || []) {
      ;(e.sets || []).forEach((set, i) => {
        const cardio = e.category === 'cardio'
        rows.push(
          [
            s.date, sessionTitle(s, t), entryName(e, exById, lang), e.category || 'strength', i + 1,
            cardio ? '' : set.weight, e.unit, cardio || e.timed ? '' : set.reps, cardio ? '' : set.rir,
            cardio ? set.duration : '', cardio ? set.intensity : '', cardio ? set.distance : '',
            e.notes, s.notes, s.duration_minutes, set.warmup ? 'yes' : '', e.timed ? set.reps : '',
          ].map(esc).join(','),
        )
      })
    }
  }
  // The leading BOM makes Excel read Hebrew exercise names correctly
  // instead of showing garbled characters.
  return '\uFEFF' + rows.join('\n')
}

// Your own sign-in, never the trainee's while viewing their account.
function TwoStepCard() {
  const { refreshMfa } = useAuth()
  const { isAdmin } = useAdmin()
  const { t } = useLanguage()
  const { confirm, toast } = useFeedback()
  const [apps, setApps] = useState(null)
  const [settingUp, setSettingUp] = useState(false)
  const [busy, setBusy] = useState(false)

  // Recovery codes left: null when the database doesn't have them yet (all
  // recovery UI stays hidden then).
  const [codesLeft, setCodesLeft] = useState(null)

  const loadCodes = () => recoveryCodesLeft().then(setCodesLeft).catch(() => setCodesLeft(null))
  const load = () => {
    loadCodes()
    return confirmedApps().then(setApps).catch((err) => { console.error(err); setApps([]) })
  }
  useEffect(() => { load() }, [])

  async function newCodes() {
    // A first set has nothing to replace, so only warn when old codes exist.
    if (codesLeft > 0) {
      const ok = await confirm({
        title: t('twoStep.recConfirmTitle'),
        body: t('twoStep.recConfirmBody'),
        confirmLabel: t('twoStep.recMakeNew'),
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      await makeAndShowRecoveryCodes()
    } catch (err) {
      console.error(err)
      toast(t('twoStep.recFailed'), 'error')
    } finally {
      setBusy(false)
      loadCodes()
    }
  }

  async function turnOff() {
    const ok = await confirm({
      title: t('twoStep.turnOffTitle'),
      body: t('twoStep.turnOffBody'),
      confirmLabel: t('twoStep.turnOff'),
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      for (const app of apps) await removeApp(app.id)
      await refreshMfa()
      await load()
    } catch (err) {
      console.error(err)
      toast(t('twoStep.genericError'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const on = apps?.length > 0
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="eyebrow flex items-center gap-1.5"><ShieldCheck size={14} /> {t('twoStep.title')}</h2>
      {apps === null ? null : settingUp ? (
        <TwoStepSetup onDone={() => { setSettingUp(false); load(); toast(t('twoStep.turnedOn')) }} onCancel={() => setSettingUp(false)} />
      ) : on ? (
        <>
          <p className="text-chalkdim text-sm">{t('twoStep.onBody')}</p>
          {codesLeft !== null && (
            <div className="flex flex-col gap-1.5 border-t border-line pt-3">
              <h3 className="text-sm font-semibold">{t('twoStep.recTitle')}</h3>
              <p className="text-chalkdim text-xs">{t('twoStep.recBody')}</p>
              <p className="text-sm" data-testid="codes-left">
                {codesLeft === 0 ? t('twoStep.recLeftNone') : codesLeft === 1 ? t('twoStep.recLeftOne') : t('twoStep.recLeft', { n: codesLeft })}
              </p>
              <div>
                <Button variant="ghost" onClick={newCodes} disabled={busy}>
                  {codesLeft === 0 ? t('twoStep.recMake') : t('twoStep.recMakeNew')}
                </Button>
              </div>
            </div>
          )}
          {isAdmin ? (
            <p className="text-chalkdim text-xs">{t('twoStep.coachMustKeep')}</p>
          ) : (
            <div>
              <Button variant="danger" onClick={turnOff} disabled={busy}>{t('twoStep.turnOff')}</Button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="text-chalkdim text-sm">{t('twoStep.offBody')}</p>
          <div>
            <Button variant="ghost" onClick={() => setSettingUp(true)}>
              <ShieldCheck size={16} /> {t('twoStep.turnOn')}
            </Button>
          </div>
        </>
      )}
    </Card>
  )
}

export default function Account({ removed = false }) {
  const { user, logout } = useAuth()
  const { actingAs, isAdmin, isOwner, effectiveUid, effectiveName, profile, coachFrozen } = useAdmin()
  const ownerName = useOwnerName(isAdmin && !isOwner)
  const { t, lang } = useLanguage()
  const { confirm, toast } = useFeedback()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(null)
  const [typed, setTyped] = useState('')

  const who = actingAs ? effectiveName : user?.displayName || user?.email
  const stamp = new Date().toISOString().slice(0, 10)

  async function exportJson() {
    setBusy('json')
    try {
      const { data, failed } = await fetchAllData(effectiveUid)
      download(`omes-${stamp}.json`, JSON.stringify(data, null, 2), 'application/json')
      if (failed.length) toast(t('account.exportPartial', { list: failed.join(', ') }), 'error')
    } catch (err) {
      console.error(err)
      toast(t('account.exportFailed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  async function exportCsv() {
    setBusy('csv')
    try {
      const { data, error } = await readAll(() => supabase.from('sessions').select('*').eq('user_id', effectiveUid))
      if (error) throw error
      const { data: exs } = await supabase.from('exercises').select('id, name, name_he, timed').eq('user_id', effectiveUid)
      download(`omes-workouts-${stamp}.csv`, toCsv(applyCurrentTimed(data || [], exs || []), t, lang, exerciseMap(exs)), 'text/csv;charset=utf-8')
    } catch (err) {
      console.error(err)
      toast(t('account.exportFailed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  // Deletion is only ever for your OWN account, never while viewing a
  // trainee — the database function enforces this too, since it only acts
  // on the signed-in user.
  // A coach account can't delete itself, including a frozen or removed coach
  // (isAdmin is false for those): the database refuses it, and the photos
  // would already be gone by then.
  const canDelete = !actingAs && !isAdmin && !profile?.is_coach
  const typedMatches = typed.trim().toLowerCase() === (user?.email || '').toLowerCase()

  async function deleteAccount() {
    const ok = await confirm({
      title: t('account.deleteFinalTitle'),
      body: t('account.deleteFinalBody'),
      confirmLabel: t('account.deleteFinalConfirm'),
      danger: true,
    })
    if (!ok) return
    setBusy('delete')
    try {
      // Image files aren't removed by the database function, so delete them
      // first. Best effort: the nightly purge removes anything left behind.
      await deleteAllPhotos(effectiveUid).catch((err) => console.error(err))
      const { error } = await supabase.rpc('delete_my_account')
      if (error) throw error
      // The account is gone: its unfinished and waiting workouts and drafts
      // must not stay on this phone (or be sent again at sign-out).
      clearLocalDataFor(user?.uid)
      await logout()
      navigate('/')
    } catch (err) {
      console.error(err)
      toast(t('account.deleteFailed'), 'error')
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      {removed ? (
        <Card className="flex flex-col gap-2">
          <h1 className="text-2xl">{t('account.removedTitle')}</h1>
          <p className="text-chalkdim text-sm">{t('account.removedBody')}</p>
          <p className="text-chalkdim text-sm">{who}</p>
        </Card>
      ) : (
        <div>
          <div className="eyebrow mb-1">{t('account.eyebrow')}</div>
          <h1 className="text-3xl">{t('account.title')}</h1>
          <p className="text-chalkdim text-sm mt-1">{who}</p>
        </div>
      )}

      <AppearanceCard />

      {!removed && <GymSettings uid={effectiveUid} />}

      <Card className="flex flex-col gap-3">
        <h2 className="eyebrow">{t('account.exportTitle')}</h2>
        <p className="text-chalkdim text-sm">
          {actingAs ? t('account.exportBodyActing', { name: effectiveName }) : t('account.exportBody')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={exportCsv} disabled={!!busy}>
            <FileSpreadsheet size={16} /> {busy === 'csv' ? t('account.preparing') : t('account.exportCsv')}
          </Button>
          <Button variant="ghost" onClick={exportJson} disabled={!!busy}>
            <Download size={16} /> {busy === 'json' ? t('account.preparing') : t('account.exportJson')}
          </Button>
        </div>
      </Card>

      {!actingAs && !removed && <PasswordCard />}

      {!actingAs && !removed && <TwoStepCard />}

      <Card className="flex flex-col gap-3 border-ironsoft">
        <h2 className="eyebrow text-irontext">{t('account.deleteTitle')}</h2>
        {canDelete ? (
          <>
            <p className="text-chalkdim text-sm">{t('account.deleteBody')}</p>
            <Field label={t('account.typeEmail', { email: user?.email })}>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} dir="ltr" autoComplete="off" />
            </Field>
            <div>
              <Button variant="danger" onClick={deleteAccount} disabled={!typedMatches || !!busy}>
                <Trash2 size={16} /> {busy === 'delete' ? t('account.deleting') : t('account.deleteButton')}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-chalkdim text-sm">{actingAs ? t('account.deleteNotWhileActing') : isOwner ? t('account.deleteAdminBlocked') : removed || coachFrozen ? t('account.deleteRemovedCoach') : t('account.deleteCoachBlocked', { owner: ownerName })}</p>
        )}
      </Card>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        {removed ? (
          <span />
        ) : (
          <span className="flex flex-wrap gap-x-5 gap-y-1">
            <Link to="/privacy" className="text-chalkdim text-sm hover:text-brass w-fit inline-flex items-center min-h-10">
              {t('privacy.link')}
            </Link>
            <Link to="/delete-account" className="text-chalkdim text-sm hover:text-brass w-fit inline-flex items-center min-h-10">
              {t('deleteInfo.link')}
            </Link>
          </span>
        )}
        {!actingAs && (
          <Button variant="ghost" onClick={logout}>
            <LogOut size={16} /> {t('nav.logout')}
          </Button>
        )}
      </div>
    </div>
  )
}

// Change the password while signed in, without the logged-out "forgot
// password" email round trip.
// Light or dark, for this device (src/lib/themeMode.js).
function AppearanceCard() {
  const { t } = useLanguage()
  const [pref, setPref] = useThemePref()
  // Arrow keys move the choice, like any group of radio buttons.
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
    const rtl = sideways && getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1
    const ids = ['system', 'light', 'dark']
    const next = ids[(ids.indexOf(pref) + step * rtl + ids.length) % ids.length]
    setPref(next)
    e.currentTarget.querySelector(`[data-theme-choice="${next}"]`)?.focus()
  }
  const options = [
    { id: 'system', label: t('account.themeSystem'), Icon: Smartphone },
    { id: 'light', label: t('account.themeLight'), Icon: Sun },
    { id: 'dark', label: t('account.themeDark'), Icon: Moon },
  ]
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="eyebrow">{t('account.themeTitle')}</h2>
      <div role="radiogroup" aria-label={t('account.themeTitle')} onKeyDown={onKeyDown} className="grid grid-cols-3 gap-1 p-1 rounded-[14px] bg-surface2">
        {options.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={pref === id}
            tabIndex={pref === id ? 0 : -1}
            data-theme-choice={id}
            onClick={() => setPref(id)}
            className={`press min-h-[44px] px-1 rounded-[11px] text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
              pref === id ? 'bg-chalk text-ink' : 'text-chalkdim hover:text-chalk'
            }`}
          >
            <Icon size={16} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
      <p className="text-chalkdim text-sm">{t('account.themeBody')}</p>
    </Card>
  )
}

function PasswordCard() {
  const { t } = useLanguage()
  const { toast } = useFeedback()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(e) {
    e.preventDefault()
    setError('')
    if (password.length < 8) return setError(t('resetPassword.minChars'))
    if (password !== again) return setError(t('resetPassword.noMatch'))
    setSaving(true)
    try {
      const { error: err } = await supabase.auth.updateUser({ password })
      if (err) throw err
      toast(t('resetPassword.passwordUpdated'))
      setOpen(false)
      setPassword('')
      setAgain('')
    } catch (err) {
      setError(friendlyAuthError(err, t, 'account.passwordFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="eyebrow">{t('account.passwordTitle')}</h2>
      {!open ? (
        <div>
          <Button variant="ghost" onClick={() => setOpen(true)}>
            <KeyRound size={16} /> {t('account.changePassword')}
          </Button>
        </div>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-3">
          <Field label={t('resetPassword.newPassword')}>
            <input type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
          </Field>
          <Field label={t('resetPassword.confirmPassword')}>
            <input type="password" dir="ltr" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required />
          </Field>
          {error && <p className="text-irontext text-sm">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? t('resetPassword.saving') : t('resetPassword.updatePassword')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}
