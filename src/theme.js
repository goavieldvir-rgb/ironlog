// Mirrors the CSS custom properties in index.css for places that need a
// literal colour (chart libraries). Change the accent in both places.
export const ACCENT = '#FF5B3A'

// The accent right now: the coach's brand color when one is set (brand.js
// writes it to --accent), else ACCENT. Read it while rendering, never once at
// load, so the share card follows the coach's look. Charts use ACCENT_FILL.
export function accentNow(name = '--accent', fallback = ACCENT) {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const m = v.match(/^(\d+)\s+(\d+)\s+(\d+)$/)
  if (!m) return fallback
  return '#' + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase()
}
// For chart parts (SVG attributes and inline styles): they follow the theme
// and the coach's color by themselves, with no re-render. Not for a canvas.
export const ACCENT_FILL = 'rgb(var(--accent))'
export const DANGER = 'rgb(var(--c-iron))'
export const CHALK = 'rgb(var(--c-chalk))'
export const CHALKDIM = 'rgb(var(--c-chalkdim))'
export const MUTED = 'rgb(var(--c-mutedbar))'
export const GRID = 'rgb(var(--c-line))'
// A chart's tooltip box.
export const SURFACE = 'rgb(var(--c-tip))'
