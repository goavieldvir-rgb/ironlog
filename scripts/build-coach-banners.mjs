// Builds a link-preview page and banner for every coach who chose a link name.
//   node scripts/build-coach-banners.mjs            (reads the list from the database, writes into dist/c/)
//   node scripts/build-coach-banners.mjs --sample   (renders two made-up coaches into /tmp, for checking the look)
//
// Run after `npm run build`. WhatsApp does not run scripts, so each coach gets a
// static page (dist/c/<link>/index.html) with its own og tags and image; people's
// browsers are sent straight on to the app. The list comes from the public
// function public_coach_banners() (link name, name, colour and nothing else).
//
// The name and colour are typed by coaches, so they are never trusted: the link
// name must match the database rule, the name is HTML-escaped and length-capped,
// and the colour is turned into numbers by accent.js (a hex code or a known
// palette name, otherwise the usual orange) before it goes into any style.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { accentTokens } from '../src/lib/accent.js'
import { WORDMARK_LETTERS } from '../src/lib/wordmarkPaths.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const SAMPLE = process.argv.includes('--sample')
const STATIC = process.argv.includes('--static')
const OUT = SAMPLE ? '/tmp/coach-banner-sample' : path.join(root, 'dist', 'c')
const SITE = 'https://omes.app'
const LINK_RE = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim()

async function fetchCoaches() {
  if (SAMPLE) return [{ link_name: 'dana', name: 'Dana Levi Coaching', color: 'teal' }, { link_name: 'noam', name: 'נועם כהן אימונים', color: '#7C3AED' }, { link_name: 'evil', name: '<img src=x onerror=alert(1)>"><script>alert(1)</script>', color: 'red;}body{display:none}' }, { link_name: 'Bad_Name', name: 'x', color: 'red' }, { link_name: 'long', name: 'Gal Ben-David Strength and Conditioning Studio', color: '#E11D48' }, { link_name: 'grey', name: 'Grey Barbell Club', color: '#8A8A8A' }]
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are needed')
  const res = await fetch(`${url}/rest/v1/rpc/public_coach_banners`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) throw new Error(`public_coach_banners answered ${res.status}`)
  return res.json()
}

// The OMES wordmark from the brand kit (same paths and full stop as
// src/components/Wordmark.jsx), as inline SVG: Bone letters, the full stop in
// the given colour. `h` is the height of the picture in px; its bottom edge is
// 26 units below the baseline, so callers lower it by 26/473 of h to sit on a
// text baseline. Only numbers and fixed paths go in: nothing typed by a coach.
const wordmarkSvg = (h, dot, style = '') =>
  `<svg viewBox="35 -447 2649 473" height="${h}" width="${Math.round((h * 2649) / 473)}" style="display:inline-block;${style}" fill="#EDEAE3">${WORDMARK_LETTERS.map((d) => `<path d="${d}"/>`).join('')}<circle cx="2640" cy="-44" r="44" fill="${dot}"/></svg>`

const hueOf = ([r, g, b]) => {
  ;[r, g, b] = [r / 255, g / 255, b / 255]
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
  if (!d) return [0, 0]
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, d / (1 - Math.abs(mx + mn - 1) || 1)]
}
const EMBER_HUE = hueOf([255, 91, 58])[0]

function bannerHtml({ name, rgb, font, neutral = false }) {
  const [h, sat] = hueOf(rgb)
  // The phone screenshot is the usual orange; shift it to the coach's colour.
  const tint = sat < 0.25 ? 'grayscale(1) brightness(1.1)' : `hue-rotate(${Math.round(h - EMBER_HUE)}deg)`
  const acc = rgb.join(',')
  const size = name.length <= 14 ? 132 : name.length <= 24 ? 104 : 80
  return `<!doctype html><meta charset=utf-8><style>
${font}
*{margin:0;box-sizing:border-box}
html{background:#0A0B0C}
body{width:1200px;height:630px;overflow:hidden;position:relative;background:radial-gradient(900px 600px at 20% 40%,rgba(${acc},.14),#0A0B0C);color:#EDEAE3;font-family:Geist,Plex,sans-serif}
.he{font-family:Plex,Geist,sans-serif}
.t{position:absolute;left:84px;top:${neutral ? 0 : 64}px;width:640px;${neutral ? 'height:630px;display:flex;flex-direction:column;justify-content:center;' : ''}}
.n{text-align:left;font-size:${size}px;font-weight:800;letter-spacing:-4px;line-height:1.02;text-wrap:balance;overflow-wrap:anywhere}
.n i{color:rgb(${acc});font-style:normal}
.p{margin-top:30px;font-size:28px;font-weight:500;color:#A3A3A8;display:flex;align-items:baseline;gap:14px}.p span{color:#A3A3A8;font-weight:600;font-family:Plex}
.tag{font-size:32px;margin-top:30px;line-height:1.35}.tag.he{color:#A3A3A8;margin-top:12px;direction:rtl;text-align:left}
.phone{position:absolute;right:104px;top:52px;width:282px;height:526px;border-radius:44px;background:#000;border:3px solid #34343a;padding:13px;overflow:hidden;transform:rotate(5deg);box-shadow:0 24px 60px rgba(0,0,0,.5)}
.phone img{width:100%;height:100%;object-fit:cover;object-position:top;border-radius:32px;display:block;filter:${tint}}
</style><div class=t>${neutral ? `<div style="direction:ltr">${wordmarkSvg(112, `rgb(${acc})`, 'vertical-align:-6px')}</div>` : `<div class=n dir=auto>${esc(name)}<i>.</i></div>`}
${neutral ? '<div class="p he" style="font-size:52px;color:#A3A3A8;margin-top:34px;direction:ltr;font-weight:600">עומס</div>' : `<div class=p dir=ltr>powered by ${wordmarkSvg(24, `rgb(${acc})`, 'align-self:baseline;vertical-align:baseline;margin-bottom:-1.5px')}<span>עומס</span></div>`}
<div class=tag style="margin-top:${neutral ? 52 : 30}px">Log every set. See your progress.</div><div class="tag he">רושמים כל סט. רואים התקדמות.</div></div>
<div class=phone><img src="data:image/jpeg;base64,${fs.readFileSync(path.join(here, 'banner', 'app-screen.jpg')).toString('base64')}"></div>`
}

function pageHtml({ link, name, hash }) {
  const title = `${name} — powered by Omes`
  const img = `${SITE}/c/${link}/og-banner.jpg?v=${hash}`
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="Log every set. See your progress." />
    <meta name="theme-color" content="#0A0B0C" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${SITE}/c/${link}/" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="Log every set. See your progress." />
    <meta property="og:image" content="${img}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:site_name" content="Omes" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="Log every set. See your progress." />
    <meta name="twitter:image" content="${img}" />
    <style>body{margin:0;background:#0A0B0C;color:#EDEAE3;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}a{color:#FF5B3A}</style>
    <!-- Link previews (WhatsApp) read the tags above and do not run scripts;
         people's browsers run this and go straight into the app. -->
    <script>location.replace('../../' + location.search + (location.hash || '#/login'))</script>
  </head>
  <body><p><a href="../../#/login">Open Omes</a></p></body>
</html>
`
}

// The two fixed banners kept in public/: the neutral one for omes.app and the
// hand-made one for omes.app/aviel/. Run by hand when the look changes:
//   node scripts/build-coach-banners.mjs --static
async function buildStatic() {
  const F = (f) => `data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public', 'fonts', 'share', f)).toString('base64')}`
  const font = `@font-face{font-family:Geist;src:url(${F('geist-latin.woff2')});font-weight:100 900}
@font-face{font-family:Plex;src:url(${F('plex-hebrew-500.woff2')});font-weight:500}
@font-face{font-family:Plex;src:url(${F('plex-hebrew-600.woff2')});font-weight:600 900}`
  const { chromium } = createRequire(import.meta.url)('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
    const jobs = [
      { file: path.join(root, 'public', 'og-banner.jpg'), name: 'Omes', neutral: true },
      { file: path.join(root, 'public', 'aviel', 'og-banner.jpg'), name: 'Aviel Dvir Coaching' },
    ]
    for (const j of jobs) {
      await page.setContent(bannerHtml({ name: j.name, rgb: accentTokens(null).accent, font, neutral: j.neutral }))
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(150)
      fs.writeFileSync(j.file, await page.screenshot({ type: 'jpeg', quality: 92 }))
      console.log('Wrote', path.relative(root, j.file))
    }
  } finally {
    await browser.close()
  }
}

async function main() {
  if (STATIC) return buildStatic()
  let rows
  try {
    rows = await fetchCoaches()
  } catch (e) {
    // The deploy must never fail because of this: no coach pages tonight.
    console.warn('Coach banners skipped:', e.message)
    return
  }
  const coaches = []
  const seen = new Set()
  for (const r of Array.isArray(rows) ? rows : []) {
    const link = String(r?.link_name || '')
    const name = cleanName(r?.name)
    if (!LINK_RE.test(link) || !name || seen.has(link)) continue
    seen.add(link)
    coaches.push({ link, name, rgb: accentTokens(r.color).accent })
  }
  if (!coaches.length) return console.log('No coach link names yet.')

  // Inlined: the page is loaded from memory, where file links are blocked.
  const F = (f) => `data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public', 'fonts', 'share', f)).toString('base64')}`
  const font = `@font-face{font-family:Geist;src:url(${F('geist-latin.woff2')});font-weight:100 900}
@font-face{font-family:Plex;src:url(${F('plex-hebrew-500.woff2')});font-weight:500}
@font-face{font-family:Plex;src:url(${F('plex-hebrew-600.woff2')});font-weight:600 900}`
  const { chromium } = createRequire(import.meta.url)('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
    for (const c of coaches) {
      // One bad render must not drop every other coach's page.
      try {
        const dir = path.join(OUT, c.link)
        fs.mkdirSync(dir, { recursive: true })
        await page.setContent(bannerHtml({ name: c.name, rgb: c.rgb, font }))
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(150)
        const img = await page.screenshot({ type: 'jpeg', quality: 92 })
        fs.writeFileSync(path.join(dir, 'og-banner.jpg'), img)
        const hash = crypto.createHash('sha1').update(img).digest('hex').slice(0, 8)
        fs.writeFileSync(path.join(dir, 'index.html'), pageHtml({ link: c.link, name: c.name, hash }))
        console.log(`Built /c/${c.link}/`)
      } catch (e) {
        console.warn(`Skipped /c/${c.link}/:`, e.message)
        fs.rmSync(path.join(OUT, c.link), { recursive: true, force: true })
      }
    }
  } finally {
    await browser.close()
  }
}

main().catch((e) => {
  console.warn('Coach banners skipped:', e.message)
})
