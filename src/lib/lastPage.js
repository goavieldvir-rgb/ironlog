// Remembers the page the person was on, so the app can reopen there.
//
// A phone can close an installed app the moment it goes to the background
// (low memory, or the camera was in use), and opening it again then starts
// from the app's front door: Home. To the person that looks like the app
// throwing them off the page they were on. So the last page is kept on the
// phone, and a fresh start within RESUME_WITHIN_MS of leaving goes back to it.
const KEY = 'ironlog:last-page'
const RESUME_WITHIN_MS = 30 * 60 * 1000

// Pages that must not be reopened by themselves.
const NEVER = /^\/(reset-password|welcome|privacy|delete-account)(\/|$)/

// Only a plain start (the Home Screen icon, or the bare address) resumes.
// A link to a page, an app shortcut ("#/"), or an email or invite link
// (they carry ?parameters) goes where it says. Read once, before the
// router or Supabase touch the address.
const plainStart = (() => {
  try {
    const { hash, search } = window.location
    return (hash === '' || hash === '#') && search === ''
  } catch {
    return false
  }
})()

let used = false

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
    return saved && typeof saved.path === 'string' && typeof saved.at === 'number' ? saved : null
  } catch {
    return null
  }
}

// The page to reopen for this person on this start of the app, or null.
// Gives the same answer until markResumed() is called.
export function pageToResume(uid) {
  if (!plainStart || used || !uid) return null
  const saved = read()
  if (!saved || saved.uid !== uid) return null
  const age = Date.now() - saved.at
  if (age < 0 || age > RESUME_WITHIN_MS) return null
  if (!saved.path.startsWith('/') || saved.path === '/' || NEVER.test(saved.path)) return null
  return saved.path
}

export function markResumed() {
  used = true
}

// Notes the page being shown, and when it was last on screen.
export function rememberPage(uid, path) {
  if (!uid || typeof path !== 'string') return
  try {
    localStorage.setItem(KEY, JSON.stringify({ uid, path, at: Date.now() }))
  } catch {
    // storage unavailable: the app just opens on Home
  }
}

export function forgetPage() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // nothing to forget
  }
}
