import React from 'react'
import { WORDMARK_LETTERS } from '../lib/wordmarkPaths.js'

// The OMES wordmark from the brand kit (logo/OMES-wordmark-bone.svg), drawn
// with the current text color so it needs no web font. One path per letter so
// the loading screen can bring them in one after another. The same paths are
// copied into the launch screen in index.html: keep the two in step.
export { WORDMARK_LETTERS }

// The full stop that lands after the S in the loading animation.
export const DOT = { cx: 2640, cy: -44, r: 44 }

// Always left-to-right, even inside the Hebrew layout: it is a logo, not text.
export default function Wordmark({ className = '', height = 16, title = 'Omes' }) {
  return (
    <svg
      viewBox="35 -447 2556 473"
      height={height}
      width={(height * 2556) / 473}
      className={className}
      dir="ltr"
      role="img"
      aria-label={title}
      fill="currentColor"
      style={{ display: 'block', flexShrink: 0 }}
    >
      {WORDMARK_LETTERS.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  )
}
