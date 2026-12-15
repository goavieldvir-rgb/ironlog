// Follows the phone's text-size setting on iPhone. The page's text is sized
// in rem and index.css sets the root size from --ts (1 = normal). Chrome on
// Android fills --ts itself; iPhone has no such thing, so here we ask the
// system for its body font and compare it with the normal 17px.
//
// --ts is only set on <html> when it is not 1, and removed again when it is.
// For testing on any browser: localStorage['omes:ts'] = '1.3' forces a value.
const MIN = 0.85
const MAX = 1.3
const clamp = (n) => Math.min(MAX, Math.max(MIN, n))

function measure() {
  try {
    const forced = Number(localStorage.getItem('omes:ts'))
    if (forced > 0) return clamp(forced)
  } catch { /* storage blocked: measure instead */ }
  // -apple-system-body only exists on Apple browsers. On a Mac with a mouse
  // it is 13px, so only touch screens are measured.
  if (!window.CSS?.supports?.('font', '-apple-system-body')) return 1
  if (!window.matchMedia?.('(pointer: coarse)').matches) return 1
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;font:-apple-system-body'
  document.body.appendChild(probe)
  const px = parseFloat(getComputedStyle(probe).fontSize)
  probe.remove()
  return px > 0 ? clamp(px / 17) : 1
}

function apply() {
  const scale = Math.round(measure() * 100) / 100
  const root = document.documentElement
  if (scale === 1) root.style.removeProperty('--ts')
  else root.style.setProperty('--ts', String(scale))
}

export function startTextScale() {
  const run = () => document.body && apply()
  if (document.body) apply()
  else document.addEventListener('DOMContentLoaded', run, { once: true })
  // The setting changes in Settings, so look again when the app comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') run()
  })
  window.addEventListener('pageshow', run)
}
