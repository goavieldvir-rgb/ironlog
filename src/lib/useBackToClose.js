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

export function useBackToClose(open, onBack) {
  const cb = useRef(onBack)
  cb.current = onBack

  // An entry left over from a sheet that is gone (the page was reloaded with
  // the sheet open, or Back came from a page opened out of it) is stepped
  // over once, so it never costs a pointless extra Back.
  // (`stepping` keeps a development double-run of this effect to one step.)
  useEffect(() => {
    if (open || active !== 0 || !marked() || stepping) return
    stepping = true
    window.addEventListener('popstate', () => { stepping = false }, { once: true })
    window.history.back()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined
    active += 1
    if (!marked()) mark()
    const onPop = () => {
      mark()
      cb.current()
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      active -= 1
      // Next tick, so a sheet swapped for another in the same render keeps
      // its entry; only if nothing (a link, the router) has moved on since.
      setTimeout(() => {
        if (active === 0 && marked()) window.history.back()
      }, 0)
    }
  }, [open])
}
