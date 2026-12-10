import { useSyncExternalStore } from 'react'

// Light or dark. The choice ('light', 'dark', or 'system' to follow the
// phone) is kept on this device; index.html reads the same key before the
// first paint so the launch screen already has the right colors. The colors
// themselves are the CSS variables in index.css, switched by data-theme on
// <html>.
const KEY = 'omes:theme'
export const THEME_PREFS = ['system', 'light', 'dark']
export const DEFAULT_PREF = 'dark'
// The page color per theme (index.css --c-ink), for the browser's own bars.
const PAGE = { dark: '#0A0B0C', light: '#F4F2ED' }

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null
const listeners = new Set()
// A page that only exists in dark (the landing page) holds the theme there
// while it is open.
let forcedDark = 0
// The choice made on this page, for when the device won't store it.
let memPref = null

export function themePref() {
  if (memPref) return memPref
  try {
    const v = localStorage.getItem(KEY)
    return THEME_PREFS.includes(v) ? v : DEFAULT_PREF
  } catch {
    return DEFAULT_PREF
  }
}

const resolve = (pref) => (pref === 'system' ? (media?.matches ? 'light' : 'dark') : pref)

// The theme on screen right now: 'light' or 'dark'.
export function currentTheme() {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
}

export function applyTheme() {
  if (typeof document === 'undefined') return
  const theme = forcedDark > 0 ? 'dark' : resolve(themePref())
  const changed = theme !== currentTheme()
  if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light')
  else document.documentElement.removeAttribute('data-theme')
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', PAGE[theme])
  if (changed) window.dispatchEvent(new Event('omes:theme'))
  listeners.forEach((fn) => fn())
}

export function setThemePref(pref) {
  memPref = null
  try {
    if (pref === DEFAULT_PREF) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, pref)
  } catch {
    // Private mode: the choice lasts until the page is closed.
    memPref = pref
  }
  applyTheme()
}

// Holds the dark theme until the returned function is called.
export function forceDark() {
  forcedDark += 1
  applyTheme()
  let released = false
  return () => {
    if (released) return
    released = true
    forcedDark -= 1
    applyTheme()
  }
}

if (media) {
  const onChange = () => applyTheme()
  if (media.addEventListener) media.addEventListener('change', onChange)
  else media.addListener?.(onChange)
}
if (typeof window !== 'undefined') {
  // Another tab changed the setting.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) applyTheme()
  })
}

const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// The theme on screen ('light' or 'dark'), for the few things that can't be
// colored by a CSS variable, such as which of a coach's two logos to show.
export function useTheme() {
  return useSyncExternalStore(subscribe, currentTheme, () => 'dark')
}

// [the saved choice, the setter]
export function useThemePref() {
  const pref = useSyncExternalStore(subscribe, themePref, () => DEFAULT_PREF)
  return [pref, setThemePref]
}
