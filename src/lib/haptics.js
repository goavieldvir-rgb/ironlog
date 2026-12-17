// The app's buzzes, in one place. Android (and most desktop Chromes) can
// vibrate a web page; iPhone Safari has no vibrate API, so on iPhone every
// call here does nothing, except `tick`, which keeps the one workaround the
// app already had (see below). On iPhone the feel comes from the press
// animations.
//
// `vibrate` is the plain call the workout screens always made, kept as it was.
export function vibrate(pattern) {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(pattern)
  } catch {
    // No buzz is fine.
  }
}

export const haptics = {
  // A control was pressed: adding a food, ticking water.
  tap: () => vibrate(10),
  // A choice moved: a switch, a segmented tab.
  select: () => vibrate(6),
  // Something finished well: a saved workout.
  success: () => vibrate([20, 50, 35]),
  // Something that can't be undone is about to go: a confirmed delete.
  warning: () => vibrate([30, 60, 30]),
  // Something failed: an error toast.
  error: () => vibrate([60, 50, 60]),
}

// Moved here unchanged from EntryReorder. A short buzz where the phone lets
// a web page make one (Android vibrates). iPhones have no vibration for web
// pages; a hidden switch gives a tick on some iOS versions (17.4 up to about
// 26.4) and does nothing on the rest.
let hapticLabel = null
export function tick(ms) {
  try {
    if (navigator.vibrate) return void navigator.vibrate(ms)
    if (!hapticLabel) {
      hapticLabel = document.createElement('label')
      hapticLabel.setAttribute('aria-hidden', 'true')
      hapticLabel.style.display = 'none'
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.setAttribute('switch', '')
      input.tabIndex = -1
      hapticLabel.appendChild(input)
      document.body.appendChild(hapticLabel)
    }
    hapticLabel.click()
  } catch {
    // No buzz is fine.
  }
}

// Switches, checkboxes and segmented tabs/radios all buzz from one listener
// instead of a call in each of them. It runs before the control's own handler,
// so a tab that is already selected (aria-selected / aria-checked) stays quiet.
let started = false
export function startHaptics() {
  if (started || typeof document === 'undefined') return
  started = true
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest('[role="switch"],[role="tab"],[role="radio"],input[type="checkbox"]') : null
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return
      const role = el.getAttribute('role')
      if (role === 'tab' && el.getAttribute('aria-selected') === 'true') return
      if (role === 'radio' && el.getAttribute('aria-checked') === 'true') return
      haptics.select()
    },
    true,
  )
}
