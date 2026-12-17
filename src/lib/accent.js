// Color math for the accent, with no app imports so the share card and the
// charts can use it too. See brand.js for where a coach's color comes from.
export const PALETTE = {
  ember: '255 91 58',
  red: '220 38 38',
  gold: '250 204 21',
  lime: '163 230 53',
  green: '22 163 74',
  mint: '74 222 128',
  teal: '45 212 191',
  sky: '56 189 248',
  royal: '37 99 235',
  navy: '30 58 138',
  violet: '167 139 250',
  purple: '124 58 237',
  pink: '244 114 182',
  grey: '142 142 150',
  mono: '237 234 227',
}

const DEFAULT_ACCENT = PALETTE.ember
const BG = [10, 11, 12] // the app's background (ink)
const INK = [10, 11, 12]
const WHITE = [255, 255, 255]

const toRgb = (color) => {
  if (/^#[0-9a-fA-F]{6}$/.test(color || '')) {
    const n = parseInt(color.slice(1), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  return (PALETTE[color] || DEFAULT_ACCENT).split(' ').map(Number)
}
const lum = ([r, g, b]) => {
  const ch = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}
export const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
// Raise the lightness (keeping the hue and saturation, so navy stays a
// blue rather than going grey) until the color stands out from the
// background by `min`.
const toHsl = ([r, g, b]) => {
  ;[r, g, b] = [r / 255, g / 255, b / 255]
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  const l = (mx + mn) / 2
  if (mx === mn) return [0, 0, l]
  const d = mx - mn
  const sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn)
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, sat, l]
}
const fromHsl = ([h, sat, l]) => {
  if (!sat) return [l, l, l].map((v) => Math.round(v * 255))
  const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat
  const p = 2 * l - q
  const f = (t) => {
    t = (t + 1) % 1
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
  }
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255))
}
const BGS = { dark: BG, light: WHITE }
const LIGHT_PAGE = [244, 242, 237] // the light theme's page (index.css --c-ink)
// Moves the lightness away from the background, a step at a time: up on
// dark, down on light.
const liftTo = (rgb, min, bg = BG, dir = 1) => {
  if (contrast(rgb, bg) >= min) return rgb
  const [h, sat, l0] = toHsl(rgb)
  for (let l = l0; l >= -0.0001 && l <= 1.0001; l += 0.01 * dir) {
    const c = fromHsl([h, sat, Math.min(Math.max(l, 0), 1)])
    if (contrast(c, bg) >= min) return c
  }
  return dir > 0 ? [255, 255, 255] : INK
}

// The three shades the app needs from one coach color:
// - accent: buttons, dots, bars, chart lines. At least 3:1 on the
//   background, so navy on dark (or gold on light) is shifted just enough
//   to show.
// - fg: text on an accent button, dark or white, whichever reads better.
// - text: accent-colored words on the page (links, "Records"), shifted
//   further to 4.5:1, or 6:1 in the app's dark theme. That needs more because the
//   words sit on a card over the page's glow, which is the accent colour
//   itself and lifts the background above the plain page (4.5 measured
//   as 3.9 to 4.3:1 there for blue and purple).
// theme: 'dark' (the default, and what the share pictures use) or 'light'.
// `onGlow`: the words sit over the app's glow (dark theme), see above. Share
// pictures and other always-dark surfaces have no glow and keep 4.5:1.
export function accentTokens(color, theme = 'dark', onGlow = false) {
  const light = theme === 'light'
  // "mono" means the text color: bone on dark, ink on light.
  const base = light && color === 'mono' ? INK : toRgb(color)
  const accent = liftTo(base, 3, BGS[light ? 'light' : 'dark'], light ? -1 : 1)
  const fg = contrast(accent, INK) >= contrast(accent, WHITE) ? INK : WHITE
  const text = liftTo(accent, !light && onGlow ? 6 : 4.5, light ? LIGHT_PAGE : BG, light ? -1 : 1)
  return { accent, fg, text }
}
export const hexOf = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()

