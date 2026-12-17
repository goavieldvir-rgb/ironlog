import { supabase } from '../supabase.js'

// A coach's look for their trainees (supabase-coach-branding.sql and
// supabase-brand-colors.sql): a name, a color and a small logo. The color is
// one of these names or the coach's own '#rrggbb'.
export { PALETTE, accentTokens, contrast, hexOf } from './accent.js'
import { accentTokens } from './accent.js'
import { currentTheme } from './themeMode.js'

const chan = (rgb) => rgb.join(' ')

// Null when it couldn't be read, so a caller can keep the look it has.
export async function readMyBrand() {
  try {
    const { data, error } = await supabase.rpc('my_brand')
    return error ? null : data || {}
  } catch {
    return null
  }
}

export async function fetchMyBrand() {
  return (await readMyBrand()) || {}
}

// Sets the app-wide accent (index.css --accent, --accent-fg, --accent-text)
// for the theme on screen, plus the dark theme's set (-d) that the share
// pictures and dark full-screen surfaces use. Null brings back the usual.
let applied = null
export function applyBrandColor(color) {
  applied = color || null
  if (typeof document === 'undefined') return
  const st = document.documentElement.style
  const set = (suffix, { accent, fg, text }) => {
    st.setProperty('--accent' + suffix, chan(accent))
    st.setProperty('--accent-fg' + suffix, chan(fg))
    st.setProperty('--accent-text' + suffix, chan(text))
  }
  set('', accentTokens(applied || 'ember', currentTheme(), true))
  set('-d', accentTokens(applied || 'ember', 'dark'))
}
// The shades differ per theme, so they are worked out again on a switch.
if (typeof window !== 'undefined') window.addEventListener('omes:theme', () => applyBrandColor(applied))

// For the picker: the swatch as the app will show it, and its check mark.
export const rgbOf = (color) => `rgb(${accentTokens(color, currentTheme()).accent.join(',')})`
export const fgOf = (color) => `rgb(${accentTokens(color, currentTheme()).fg.join(',')})`
export const isCustomColor = (color) => /^#[0-9a-fA-F]{6}$/.test(color || '')

// A coach can keep a second logo for the light theme (a dark mark that would
// vanish on the dark page, or the other way round). Without one, the first
// logo is shown in both.
export const brandLogoFor = (brand, theme) => (theme === 'light' && brand?.logo_light) || brand?.logo || null

// A picked image as a 160px square (centre crop) data URL, small enough to
// keep in the settings row.
export function resizeLogo(file, size = 160) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('NOT_IMAGE'))
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size)
      URL.revokeObjectURL(url)
      let out = canvas.toDataURL('image/webp', 0.85)
      if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/png')
      if (out.length >= 120000) out = canvas.toDataURL('image/jpeg', 0.8)
      resolve(out)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('NOT_IMAGE'))
    }
    img.src = url
  })
}
