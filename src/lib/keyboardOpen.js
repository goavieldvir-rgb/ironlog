// Adds class "kb-open" to <html> while the on-screen keyboard is up, so the
// floating bottom bar can step aside (it would otherwise sit above the
// keyboard on Android, where the keyboard shrinks the visual viewport).
// The keyboard counts as open when the visual viewport is more than 150px
// shorter than the window, or than the tallest it has been at this
// orientation. Pinch-zoom also shrinks the visual viewport, so a zoomed page
// (scale above 1) never counts. A window that was simply made shorter
// (split screen, a folded phone) shrinks it too, so a text field must also
// have the focus.
const GAP = 150

// Pure so it can be tested with made-up sizes.
export function keyboardIsOpen({ viewport, inner, tallest, scale = 1, typing = true }) {
  if (!typing || scale > 1.01) return false
  return inner - viewport > GAP || tallest - viewport > GAP
}

export function startKeyboardOpen() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let tallest = 0
  let wide = window.innerWidth > window.innerHeight
  const typing = () => {
    const el = document.activeElement
    if (!el) return false
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
    // Only fields that bring up a keyboard: not a tick box, slider or picker.
    return el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|image|range|color|file|date|time|datetime-local|month|week)$/.test(el.type)
  }
  const check = () => {
    const isWide = window.innerWidth > window.innerHeight
    if (isWide !== wide) { wide = isWide; tallest = 0 } // turned the phone
    tallest = Math.max(tallest, vv.height)
    const open = keyboardIsOpen({ viewport: vv.height, inner: window.innerHeight, tallest, scale: vv.scale, typing: typing() })
    root.classList.toggle('kb-open', open)
  }
  vv.addEventListener('resize', check)
  window.addEventListener('orientationchange', () => { tallest = 0 })
  // Leaving the field brings the bar back even if no resize follows.
  document.addEventListener('focusin', check)
  document.addEventListener('focusout', () => setTimeout(check, 0))
  check()
}
