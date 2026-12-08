// The launch screen in index.html stays up while anything is holding it,
// so the app goes straight from it to a finished screen instead of passing
// through blank or half-loaded states. Once it has gone it never comes back:
// later waits use the in-app loader instead.
//
// It also stays up until its opening animation has played through, however
// fast the app loaded, so the animation is never cut off part-way.
let holds = 0
let gone = false
let pending
let noWait = false
const waiting = new Set()

// How long the opening animation runs (index.html, il-sting: the last dot
// lands at 1800 ms) plus a short rest on the finished wordmark. With reduced
// motion the wordmark only fades in (done at 700 ms).
const STING_MS = 2050
const STING_REDUCED_MS = 900

// Milliseconds until the opening animation has finished. index.html notes
// when the launch screen was put on the page (window.__splashAt).
function stingLeft() {
  if (noWait) return 0
  try {
    const at = typeof window.__splashAt === 'number' ? window.__splashAt : 0
    const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    return Math.max(0, at + (reduced ? STING_REDUCED_MS : STING_MS) - performance.now())
  } catch {
    return 0
  }
}

// For screens where speed matters more than the animation (the public
// landing page, sign-in): the launch screen goes as soon as they are ready.
export function skipSting() {
  noWait = true
  // Already waiting for the animation with nothing holding it: go now.
  if (!gone && holds === 0 && pending) {
    clearTimeout(pending)
    pending = setTimeout(release, 0)
  }
}

export function splashShowing() {
  return !gone && !!document.getElementById('splash')
}

// Calls `fn` once the launch screen has started to leave (straight away if
// it already has). Returns a function that cancels the call.
export function onSplashGone(fn) {
  if (!splashShowing()) {
    fn()
    return () => {}
  }
  waiting.add(fn)
  return () => waiting.delete(fn)
}

// Nothing is holding the launch screen any more: take it down, but not
// before its animation has finished.
function release() {
  if (holds !== 0 || gone) return
  const left = stingLeft()
  if (left > 0) pending = setTimeout(release, left)
  else hideSplash()
}

export function holdSplash() {
  holds++
  clearTimeout(pending)
  return () => {
    holds--
    // Deferred so a hold handed from one screen to the next in the same
    // render doesn't let the splash slip away in between.
    if (holds === 0) pending = setTimeout(release, 0)
  }
}

// Takes the launch screen down right now (an error screen must not wait).
export function hideSplash() {
  if (gone) return
  gone = true
  clearTimeout(pending)
  const el = document.getElementById('splash')
  if (el) {
    el.classList.add('is-out')
    // transitionend doesn't fire if the tab is hidden, so don't rely on it.
    setTimeout(() => el.remove(), 250)
  }
  const fns = [...waiting]
  waiting.clear()
  fns.forEach((fn) => {
    try {
      fn()
    } catch {
      // one listener failing must not stop the others
    }
  })
}
