// Makes the phone's Back button (and the browser's) close an open sheet
// instead of leaving the page behind it.
//
// While `open` is true one extra history entry sits on top, with the same
// address (the hash is never touched, so the router does not move). Back
// then lands on the page underneath, the entry is put back at once, and
// onBack() decides what that Back means (close the sheet, or step back one
// view inside it). When the sheet goes away any other way (X, saving, a
// tap outside) the extra entry is taken off again, once, so the next Back
// goes where it always did.
import { useEffect, useRef } from 'react'

const KEY = 'sheetBack'
const marked = () => !!window.history.state?.[KEY]
const mark = () => window.history.pushState({ ...(window.history.state || {}), [KEY]: true }, '')

let active = 0
let stepping = false
// Open sheets, oldest first. Back only reaches the top one, so a confirm
// dialog on a sheet closes first and the sheet underneath stays.
const stack = []

// Back from a page that a sheet's action opened (a routine started from a
// sheet, a link in a sheet) lands on the entry the sheet left behind. With no
// sheet open any more, that entry is stepped over once, so it never costs a
// pointless extra Back. (Going Forward onto it is stepped back over too; the
// app has no forward button, so this is accepted.) The same once at load,
// for a page reloaded with a sheet open. (Never from a hook instance: a
// closed InfoTip mounting next to a sheet that is swapping must not step.)
if (typeof window !== 'undefined') {
  if (marked() && !import.meta.hot) {
    stepping = true
    window.addEventListener('popstate', () => { stepping = false }, { once: true })
    window.history.back()
  }
  window.addEventListener('popstate', () => {
    if (active !== 0 || stepping || !marked()) return
    stepping = true
    window.addEventListener('popstate', () => { stepping = false }, { once: true })
    window.history.back()
  })
}

export function useBackToClose(open, onBack) {
  const cb = useRef(onBack)
  cb.current = onBack

  useEffect(() => {
    if (!open) return undefined
    const token = {}
    stack.push(token)
    active += 1
    if (!marked()) mark()
    const onPop = () => {
      if (stack[stack.length - 1] !== token) return
      mark()
      cb.current()
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      const i = stack.indexOf(token)
      if (i >= 0) stack.splice(i, 1)
      active -= 1
      // Next tick, so a sheet swapped for another in the same render keeps
      // its entry; only if nothing (a link, the router) has moved on since.
      setTimeout(() => {
        if (active === 0 && marked()) window.history.back()
      }, 0)
    }
  }, [open])
}
