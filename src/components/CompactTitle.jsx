import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { BackChevron } from './DirectionalIcon.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'

// The small title bar that takes over when a page's big title has scrolled
// away (the large title collapsing, as in iOS). One shared piece, not code in
// each page:
//   - the title is the first <h1> in the routed content, or an element marked
//     data-page-title where a page has no usable h1;
//   - a page's back control (the link at its top) is marked data-page-back;
//     the bar's chevron clicks that same element, so it goes exactly where the
//     page's own link goes. Tab-root pages have none, so no chevron;
//   - a page that has its own header (the workout) is left alone: it is not
//     shown on /workout/*, nor where anything inside is marked
//     data-no-compact-title.
// The bar is aria-hidden for the title (the real h1 stays the accessible
// title); only its back button is reachable, and only while the bar shows.
// Phones only (md and up have the sticky top header).
const IN_DIALOG = '[role="dialog"],[role="alertdialog"],[aria-modal="true"]'

export default function CompactTitle({ mainRef, statusRef, disabled, stickKey }) {
  const { t, lang } = useLanguage()
  const location = useLocation()
  const barRef = useRef(null)
  const [title, setTitle] = useState('')
  const [back, setBack] = useState(null) // the back control's own words, or null
  const [shown, setShown] = useState(false)
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const main = mainRef.current
    setShown(false)
    setTitle('')
    setBack(null)
    if (!main || disabled) return undefined

    let io = null
    let target = null
    let limit = -1
    let raf = 0
    const find = (sel) => [...main.querySelectorAll(sel)].find((el) => !el.closest(IN_DIALOG)) || null

    // Banners that stick to the very top (offline notice, "managing
    // account"): the bar sits right under them instead of on top.
    const stuck = () => {
      let h = 0
      document.querySelectorAll('[data-sticky-top]').forEach((el) => {
        h = Math.max(h, Math.round(el.getBoundingClientRect().height))
      })
      return h
    }

    const attach = (el, top) => {
      io?.disconnect()
      io = null
      target = el
      limit = top
      setShown(false)
      if (!el || !('IntersectionObserver' in window)) return
      // The heading counts as gone once it is entirely above the bar's lower edge.
      io = new IntersectionObserver(
        ([e]) => setShown(!e.isIntersecting && e.boundingClientRect.height > 0 && e.boundingClientRect.bottom <= top + 1),
        { rootMargin: `-${top}px 0px 0px 0px`, threshold: 0 },
      )
      io.observe(el)
    }

    const sync = () => {
      raf = 0
      const off = stuck()
      setOffset(off)
      if (main.querySelector('[data-no-compact-title]')) {
        setTitle('')
        setBack(null)
        if (target) attach(null, 0)
        return
      }
      const h = find('[data-page-title],h1')
      setTitle((h?.textContent || '').replace(/\s+/g, ' ').trim())
      const b = find('[data-page-back]')
      setBack(b ? (b.textContent || '').replace(/\s+/g, ' ').trim() || ' ' : null)
      const top = off + (barRef.current?.offsetHeight || 0)
      if (h !== target || top !== limit) attach(h, top)
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(sync)
    }

    sync()
    const mo = new MutationObserver(schedule)
    mo.observe(main, { childList: true, subtree: true, characterData: true })
    if (statusRef?.current) mo.observe(statusRef.current, { childList: true, subtree: true })
    window.addEventListener('resize', schedule)
    document.fonts?.ready.then(schedule).catch(() => {})
    return () => {
      mo.disconnect()
      io?.disconnect()
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('resize', schedule)
    }
    // Route change, language change and the sticky banners re-run it; text
    // changes inside the page are caught by the observer.
  }, [location.pathname, lang, disabled, stickKey, mainRef, statusRef])

  const visible = shown && !!title && !disabled

  function goBack() {
    const el = mainRef.current && [...mainRef.current.querySelectorAll('[data-page-back]')].find((x) => !x.closest(IN_DIALOG))
    el?.click()
  }

  return (
    <div
      ref={barRef}
      data-compact-title
      className={`compact-bar border-b border-line md:hidden fixed inset-x-0 z-[24] transition-[opacity,transform,visibility] duration-base ease-out motion-reduce:transition-none ${
        visible ? 'opacity-100 translate-y-0 visible' : 'opacity-0 -translate-y-1 invisible pointer-events-none'
      }`}
      style={{ top: offset, paddingTop: offset ? 0 : 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="relative h-11 flex items-center justify-center px-14">
        {back != null && (
          <button
            type="button"
            onClick={goBack}
            aria-label={back.trim() || t('tour.back')}
            tabIndex={visible ? 0 : -1}
            className="press absolute start-1 top-0 h-11 min-w-11 px-2 inline-flex items-center justify-center text-accent"
          >
            <BackChevron size={24} strokeWidth={2.25} aria-hidden="true" />
          </button>
        )}
        <span aria-hidden="true" className="truncate text-[1.0625rem] leading-6 font-semibold text-chalk">
          {title}
        </span>
      </div>
    </div>
  )
}
