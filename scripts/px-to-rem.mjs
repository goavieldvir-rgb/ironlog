// Turns pixel text sizes into rem so they follow the phone's text-size setting
// (see src/lib/textScale.js and the --ts variable in src/index.css).
//
//   node scripts/px-to-rem.mjs          rewrite src/ in place
//   node scripts/px-to-rem.mjs --check  only count, change nothing (exit 1 if any left)
//
// text-[15px] -> text-[0.9375rem], leading-[18px] -> leading-[1.125rem], also
// behind variants (min-[400px]:text-[13px]; only the text-/leading- part is
// touched, never a breakpoint). Safe to run again: rem values are left alone.
// To keep a size in pixels on purpose (a number inside a fixed-size drawing),
// write it as text-[length:12px]; that is not matched here.
// Skipped on purpose: drawing code (share pictures, canvas) and the SVG charts,
// whose sizes are in drawing units, not CSS text.
import fs from 'fs'
import path from 'path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'src')
const SKIP = ['lib/shareCard.js', 'lib/photos.js', 'components/nutrition/Scanner.jsx']
const check = process.argv.includes('--check')

// text-[15px] or leading-[18px], not glued to a longer word before it.
const RE = /(?<![\w-])(text|leading)-\[(\d+(?:\.\d+)?)px\]/g
const rem = (px) => String(+(Number(px) / 16).toFixed(5)) + 'rem'

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(jsx?|css)$/.test(e.name)) out.push(p)
  }
  return out
}

let total = 0
let files = 0
for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/')
  if (SKIP.includes(rel)) continue
  const src = fs.readFileSync(file, 'utf8')
  let n = 0
  const out = src.replace(RE, (_, kind, px) => { n++; return `${kind}-[${rem(px)}]` })
  if (!n) continue
  total += n
  files++
  if (!check) fs.writeFileSync(file, out)
}
console.log(`${check ? 'would convert' : 'converted'} ${total} classes in ${files} files`)
if (check && total) process.exit(1)
