import { supabase } from '../supabase.js'
import { normalizeHe, searchTextFor } from './foodText.js'
import { isStrongMatch, rankFoods } from './foodRank.js'
import { peekCatalog, upsertCatalogFood } from './foodCatalog.js'
import { shiftDay } from './nutritionStats.js'

// Nutrition diary: pure helpers (text normalising, macro maths) and plain
// async data functions. Every data function throws on a Supabase error.

// Every meal slot, in diary order. The usual four, plus two a coach can add
// for five or six meals a day (supabase-nutrition-coach-options.sql).
export const ALL_MEALS = ['breakfast', 'lunch', 'dinner', 'snack', 'snack2', 'snack3']
export const MEAL_KEY = {
  breakfast: 'nutrition.mealBreakfast',
  lunch: 'nutrition.mealLunch',
  dinner: 'nutrition.mealDinner',
  snack: 'nutrition.mealSnack',
  snack2: 'nutrition.mealSnack2',
  snack3: 'nutrition.mealSnack3',
}
export const DEFAULT_MEALS = ['breakfast', 'lunch', 'dinner', 'snack']

// The meal slots the coach set on the person's targets (targets.meals), for
// whichever diary is open. Nutrition sets it when targets load, so the
// helpers below and every meal picker follow it without threading it
// through each component.
let layout = { keys: DEFAULT_MEALS, names: {}, lang: 'en' }
export function setMealLayout(meals, lang) {
  const list = Array.isArray(meals) && meals.length ? meals.filter((m) => ALL_MEALS.includes(m?.key)) : null
  layout = {
    keys: list ? ALL_MEALS.filter((k) => list.some((m) => m.key === k)) : DEFAULT_MEALS,
    names: Object.fromEntries((list || []).map((m) => [m.key, { en: (m.en || '').trim(), he: (m.he || '').trim() }])),
    lang,
  }
}
// Slots on offer, plus any slot that already has rows (a coach may have
// turned it off since), in diary order.
export function mealsFor(rows = []) {
  const used = new Set(rows.map((r) => r.meal))
  return ALL_MEALS.filter((k) => layout.keys.includes(k) || used.has(k))
}
export function activeMeals() {
  return layout.keys
}
// A coach's name for the slot in the reader's language, else the other
// language, else the built-in name.
export function customMealName(m) {
  const n = layout.names[m]
  if (!n) return ''
  return layout.lang === 'he' ? n.he || n.en : n.en || n.he
}

// ---------------------------------------------------------------- text

// normalizeHe / searchTextFor live in foodText.js (no Supabase import) so
// the Tzameret import script can compute search_text exactly like the app.
export { normalizeHe, searchTextFor }

const HE_PREFIXES = 'הבלומשכ'

// One entry per word; each entry lists the spellings to try (the word, and
// the word without a one-letter Hebrew prefix such as ב/ל/ה/ו).
export function searchTerms(query) {
  return normalizeHe(query)
    .split(' ')
    .map((w) => w.replace(/[,()%_*"\\:]/g, ''))
    .filter(Boolean)
    .map((w) => {
      const alts = [w]
      if (w.length > 3 && HE_PREFIXES.includes(w[0])) alts.push(w.slice(1))
      return alts
    })
}

const SOURCE_RANK = { coach: 0, moh: 1, usda: 2, off: 3, user: 4 }

export function sortFoods(foods) {
  return [...foods].sort(
    (a, b) =>
      Number(!!b.verified) - Number(!!a.verified) ||
      (SOURCE_RANK[a.source] ?? 9) - (SOURCE_RANK[b.source] ?? 9),
  )
}

const HEBREW = /[\u0590-\u05FF]/

export function foodName(food, lang) {
  const first = lang === 'he' ? food.name_he : food.name_en
  const second = lang === 'he' ? food.name_en : food.name_he
  return (first && first.trim()) || (second && second.trim()) || food.brand || ''
}

export function unitLabel(u, lang) {
  return (lang === 'he' ? u.he || u.en : u.en || u.he) || ''
}

// A logged row keeps the name and unit it was logged with. When its food is
// still in the list (row.food, embedded by LOG_SELECT), show them in the
// current language instead, so switching language changes the diary too.
export function logName(row, lang) {
  return (row.food && foodName(row.food, lang)) || row.name
}
export function logUnit(row, lang) {
  const units = Array.isArray(row.food?.units) ? row.food.units : []
  const u = row.unit_label && units.find((x) => x.he === row.unit_label || x.en === row.unit_label)
  return u ? unitLabel(u, lang) || row.unit_label : row.unit_label
}

// The language a search was typed in: Hebrew letters mean Hebrew, Latin
// letters mean English, anything else (digits, a barcode) the app's language.
export function queryLang(query, lang) {
  if (/[\u0590-\u05FF]/.test(query)) return 'he'
  if (/[A-Za-z]/.test(query)) return 'en'
  return lang
}

// 'coach' = brass "verified" badge, 'moh', 'usda', 'off' or 'user' (unverified)
export function badgeKind(food) {
  if (food.source === 'moh') return 'moh'
  if (food.source === 'usda') return 'usda'
  if (food.verified) return 'coach'
  if (food.source === 'off') return 'off'
  return 'user'
}

// ---------------------------------------------------------------- maths

export function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10
}

// What a label lists beyond the macros, kept wherever fiber is: sugar and
// saturated fat in grams, sodium in milligrams. null: the food doesn't say.
export const EXTRAS = ['sugar', 'sat_fat', 'sodium']
const roundExtra = (k, v) => (k === 'sodium' ? Math.round(v) : round1(v))
// For `grams` of a food (whose values are per 100 g).
export function extrasFor(food, grams) {
  return Object.fromEntries(EXTRAS.map((k) => [k, food?.[k] != null ? roundExtra(k, (Number(food[k]) * grams) / 100) : null]))
}
// The ones a row has, times a factor; the ones it lacks are left out.
export function scaledExtras(row, factor = 1) {
  const out = {}
  for (const k of EXTRAS) if (row?.[k] != null) out[k] = roundExtra(k, Number(row[k]) * factor)
  return out
}
const dropExtras = (row) => {
  const { sugar, sat_fat, sodium, ...rest } = row // eslint-disable-line no-unused-vars
  return rest
}
const EXTRA_RE = /sugar|sat_fat|sodium/
// Until the label nutrients migration runs the columns don't exist: writes
// then leave them out and reads fall back to the older column list.
const missingColumn = (error) => (error?.code === 'PGRST204' || error?.code === '42703') && EXTRA_RE.test(error.message || '')

export function scaleMacros(per, grams) {
  const r = (Number(grams) || 0) / 100
  return {
    kcal: round1(per.kcal * r),
    protein: round1(per.protein * r),
    carbs: round1(per.carbs * r),
    fat: round1(per.fat * r),
  }
}

export function sumLogs(rows) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  for (const r of rows) {
    t.kcal += Number(r.kcal) || 0
    t.protein += Number(r.protein) || 0
    t.carbs += Number(r.carbs) || 0
    t.fat += Number(r.fat) || 0
    t.fiber += Number(r.fiber) || 0
  }
  return t
}

// "12.5" -> 12.5 ; "12,5" -> 12.5 ; junk -> NaN
export function parseNum(v) {
  if (typeof v === 'number') return v
  return parseFloat(String(v ?? '').replace(',', '.'))
}

export function fmt(n, d = 0) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '—'
  return Number(v.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d })
}

// Suggests whether label numbers hang together. Returns null when fine, or
// { kind: 'kcal', est } / { kind: 'macros' }.
export function sanityCheck({ kcal, protein, carbs, fat }) {
  const k = Number(kcal) || 0
  const p = Number(protein) || 0
  const c = Number(carbs) || 0
  const f = Number(fat) || 0
  if (p > 100 || c > 100 || f > 100 || p + c + f > 100) return { kind: 'macros' }
  const est = 4 * p + 4 * c + 9 * f
  if (Math.abs(est - k) > Math.max(20, 0.15 * k)) return { kind: 'kcal', est: Math.round(est / 5) * 5 }
  return null
}

// ---------------------------------------------------------------- units

// Options shown in the unit picker: the food's own household units first,
// then grams and 100 g. `def` is the quantity chosen when the unit is picked.
export function buildUnitOptions(food, lang, t) {
  const own = (Array.isArray(food.units) ? food.units : [])
    .filter((u) => Number(u?.g) > 0)
    .map((u, i) => ({ key: `u${i}`, kind: 'unit', label: unitLabel(u, lang), g: Number(u.g), def: 1, step: 0.5 }))
  return [
    ...own,
    { key: 'g', kind: 'g', label: t('nutrition.grams'), g: 1, def: 100, step: 10 },
    { key: '100g', kind: '100g', label: t('nutrition.hundredG'), g: 100, def: 1, step: 0.5 },
  ]
}

export function defaultUnitIndex(options) {
  const i = options.findIndex((o) => o.kind === 'unit')
  return i >= 0 ? i : options.findIndex((o) => o.kind === 'g')
}

// Where the amount starts for a food: the unit and quantity it was last logged
// at, else one serving (or 100 g). Returns [option index, quantity text].
export function startAmount(food, options) {
  const last = lastAmountFor(food?.id)
  if (last) {
    const u = last.unit_label && last.unit_qty > 0 ? options.findIndex((o) => o.kind === 'unit' && o.label === last.unit_label) : -1
    if (u >= 0) return [u, String(last.unit_qty)]
    return [options.findIndex((o) => o.kind === 'g'), String(round1(last.grams))]
  }
  const i = defaultUnitIndex(options)
  return [i, String(options[i].def)]
}

// A log row at that starting amount, for one-tap add.
export function quickLogRow({ uid, date, meal, food, lang, t }) {
  const options = buildUnitOptions(food, lang, t)
  const [i, qty] = startAmount(food, options)
  return foodLogRow({ uid, date, meal, food, lang, option: options[i], qty })
}

export function foodLogRow({ uid, date, meal, food, lang, option, qty }) {
  const q = Number(qty)
  const grams = round1(q * option.g)
  const m = scaleMacros(food, grams)
  return {
    user_id: uid,
    date,
    meal,
    food_id: food.id || null,
    name: foodName(food, lang) || '—',
    grams,
    unit_label: option.kind === 'unit' ? option.label : null,
    unit_qty: option.kind === 'unit' ? q : null,
    ...m,
    fiber: food.fiber != null ? round1((Number(food.fiber) * grams) / 100) : null,
    ...extrasFor(food, grams),
  }
}

// "2 medium slices · 68 g" / "200 g" / null for quick adds
export function amountText(row, gLabel) {
  if (row.grams == null) return ''
  const g = `${fmt(row.grams, row.grams % 1 ? 1 : 0)} ${gLabel}`
  if (row.unit_label && row.unit_qty != null) return `${fmt(row.unit_qty, 2)} ${row.unit_label} · ${g}`
  return g
}

// ---------------------------------------------------------------- errors

// Turns a Supabase/PostgREST error into a translated sentence.
export function friendlyError(err, t, fallbackKey = 'nutrition.saveFailed') {
  const code = err?.code || ''
  const msg = String(err?.message || '')
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST200' ||
    /relation .* does not exist|schema cache|Could not find the table/i.test(msg)
  ) {
    return t('nutrition.notSetUp')
  }
  if (code === '23514') return t('nutrition.outOfRange')
  return t(fallbackKey)
}

export function isNotSetUp(err) {
  const code = err?.code || ''
  return code === '42P01' || code === 'PGRST205' || /relation .* does not exist|schema cache|Could not find the table/i.test(String(err?.message || ''))
}

function check({ data, error }) {
  if (error) throw error
  return data
}

// ---------------------------------------------------------------- diary

// The food's per-100 g macros come along so an edited amount can be worked out
// from them (EditLog) and not from the entry's rounded numbers.
const LOG_SELECT = '*, food:foods(name_he,name_en,units,barcode,kcal,protein,carbs,fat,fiber)'

export async function getLogs(uid, date) {
  return check(
    await supabase.from('food_logs').select(LOG_SELECT).eq('user_id', uid).eq('date', date).order('created_at', { ascending: true }),
  )
}

// Until supabase-food-fiber-own-targets.sql runs, food_logs has no fiber
// column: writes leave it out (PGRST204 names the missing column).
let noFiberColumn = false
const dropFiber = (row) => {
  const { fiber, ...rest } = row // eslint-disable-line no-unused-vars
  return rest
}
// Until the coach meal options migration runs, food_logs has no
// saved_meal_id column either: leave the link out rather than fail.
let noSavedMealColumn = false
const dropSavedMeal = (row) => {
  const { saved_meal_id, ...rest } = row // eslint-disable-line no-unused-vars
  return rest
}
let noExtraColumns = false
async function writeLogs(write, rows) {
  if (noFiberColumn) rows = rows.map(dropFiber)
  if (noExtraColumns) rows = rows.map(dropExtras)
  if (noSavedMealColumn) rows = rows.map(dropSavedMeal)
  let res = await write(rows)
  if (res.error?.code === 'PGRST204' && /saved_meal_id/.test(res.error.message || '')) {
    noSavedMealColumn = true
    rows = rows.map(dropSavedMeal)
    res = await write(rows)
  }
  if (missingColumn(res.error)) {
    noExtraColumns = true
    rows = rows.map(dropExtras)
    res = await write(rows)
  }
  if (res.error?.code === 'PGRST204' && /fiber/.test(res.error.message || '')) {
    noFiberColumn = true
    return check(await write(rows.map(dropFiber)))
  }
  return check(res)
}

export async function insertLogs(rows) {
  if (!rows.length) return []
  const inserted = await writeLogs((rs) => supabase.from('food_logs').insert(rs).select(LOG_SELECT), rows)
  for (const r of inserted) rememberAmount(r)
  window.dispatchEvent(new Event(LOGS_EVENT))
  return inserted
}

// Every log from `from` to `to`, both included, newest day first.
export async function getLogsBetween(uid, from, to) {
  return check(
    await supabase
      .from('food_logs')
      .select(LOG_SELECT)
      .eq('user_id', uid)
      .gte('date', from)
      .lte('date', to)
      .order('date', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(600),
  )
}

// Fired after logs are written, so an open Add sheet refreshes Recent.
export const LOGS_EVENT = 'ironlog:food-logs'

// The amount each food was last logged at (food_id -> log row), so the amount
// screen opens there instead of at 1 serving. For one diary at a time (a coach
// switches between trainees): rebuilt by each history load, then kept up by
// every insert, edit and delete in this app session.
let amountsUid = null
const lastAmounts = new Map()
function rememberAmount(r) {
  if (!r.food_id || !(r.grams > 0) || r.user_id !== amountsUid) return
  lastAmounts.set(r.food_id, { id: r.id, grams: Number(r.grams), unit_label: r.unit_label, unit_qty: r.unit_qty })
}
function forgetAmounts(ids) {
  for (const [food, a] of lastAmounts) if (ids.includes(a.id)) lastAmounts.delete(food)
}
export const lastAmountFor = (foodId) => (foodId ? lastAmounts.get(foodId) || null : null)

export async function updateLog(id, patch) {
  const row = await writeLogs((rs) => supabase.from('food_logs').update(rs[0]).eq('id', id).select(LOG_SELECT).single(), [patch])
  forgetAmounts([id])
  rememberAmount(row)
  return row
}

export async function deleteLogs(ids) {
  if (!ids.length) return
  check(await supabase.from('food_logs').delete().in('id', ids))
  // A deleted (or undone) entry no longer sets the amount: next time opens at
  // one serving rather than at a typo.
  forgetAmounts(ids)
  // The product made from a label is only remembered while its form is open
  // and its log is being retried; a deleted entry ends that.
  forgetLabelFood()
}

// Distinct foods this user logged (by food_id, or name for quick adds),
// newest first, each with `uses`: how often it was logged in the last 500
// entries, and `inMeal`: the same count per meal. Feeds the Recent tab,
// "logged before" in search, and ranking.
export async function getLogHistory(uid) {
  const rows = check(
    await supabase.from('food_logs').select(LOG_SELECT).eq('user_id', uid).order('created_at', { ascending: false }).limit(500),
  )
  amountsUid = uid
  lastAmounts.clear()
  const byKey = new Map()
  for (const r of rows) {
    // Quick adds have no food: tell them apart by name and macros, so unnamed
    // ones don't all collapse into one "Quick add" row.
    const key = r.food_id ? `f:${r.food_id}` : `n:${String(r.name).toLowerCase()}|${r.kcal}|${r.protein}|${r.carbs}|${r.fat}`
    const hit = byKey.get(key)
    if (hit) hit.uses += 1
    else {
      byKey.set(key, { ...r, uses: 1, inMeal: {} })
      if (!lastAmounts.has(r.food_id)) rememberAmount(r) // rows are newest first
    }
    const h = byKey.get(key)
    h.inMeal[r.meal] = (h.inMeal[r.meal] || 0) + 1
  }
  return [...byKey.values()]
}

// Recent for one meal: foods most logged in that meal first, then newest.
export function recentForMeal(history, meal, limit = 20) {
  return (history || [])
    .map((r, i) => [r, i])
    .sort(([a, i], [b, j]) => (b.inMeal?.[meal] || 0) - (a.inMeal?.[meal] || 0) || i - j)
    .slice(0, limit)
    .map(([r]) => r)
}

// food_id -> { count } for ranking.
export function historyMap(history) {
  const m = new Map()
  for (const r of history || []) if (r.food_id) m.set(r.food_id, { count: r.uses || 1 })
  return m
}

// Logged-before entries that match a search, best first (match, then how
// often it was logged). Names come from the food when it still exists (both
// languages), else the name it was logged as.
const historyFoods = new WeakMap()
export function matchHistory(history, query, limit = 3) {
  if (!history?.length) return []
  let list = historyFoods.get(history)
  if (!list) {
    list = history.map((r, i) => {
      const he = HEBREW.test(r.name)
      return {
        id: `h${i}`,
        row: r,
        name_he: r.food?.name_he || (he ? r.name : null),
        name_en: r.food?.name_en || (he ? null : r.name),
      }
    })
    historyFoods.set(history, list)
  }
  const uses = new Map(list.map((x) => [x.id, { count: x.row.uses || 1 }]))
  return rankFoods(list.filter((x) => isStrongMatch(x, query)), query, { limit, history: uses }).map((x) => x.row)
}

// Copies of existing log rows for another day/meal (fresh rows, no id).
export function cloneLogs(rows, { uid, date, meal }) {
  return rows.map((r) => ({
    user_id: uid,
    date,
    meal: meal || r.meal,
    food_id: r.food_id ?? null,
    name: r.name,
    grams: r.grams ?? null,
    unit_label: r.unit_label ?? null,
    unit_qty: r.unit_qty ?? null,
    kcal: r.kcal,
    protein: r.protein,
    carbs: r.carbs,
    fat: r.fat,
    fiber: r.fiber ?? null,
    ...Object.fromEntries(EXTRAS.map((k) => [k, r[k] ?? null])),
    // A planned (coach) meal copied to another day is still that meal.
    ...(r.saved_meal_id ? { saved_meal_id: r.saved_meal_id } : {}),
  }))
}

// Each meal logged in the two weeks around `date`, for "Past meals" in the add
// sheet: newest day first, breakfast to snack within a day. `date` itself is
// left out (it's the diary on screen); days up to today are in, so planning
// tomorrow can repeat today.
export async function getPastMeals(uid, date, today, days = 14) {
  // Two weeks back from the diary day; forward to today, at most two weeks,
  // so an old day isn't crowded out by recent meals.
  const from = shiftDay(date < today ? date : today, -days)
  const ahead = shiftDay(date, days)
  const to = date > today ? date : ahead < today ? ahead : today
  const rows = check(
    await supabase
      .from('food_logs')
      .select(LOG_SELECT)
      .eq('user_id', uid)
      .gte('date', from)
      .lte('date', to)
      .neq('date', date)
      .order('date', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(600),
  )
  return groupMeals(rows)
}

// Log rows -> [{ key, date, meal, items }], in the rows' day order and meal order.
export function groupMeals(rows) {
  const byKey = new Map()
  for (const r of rows || []) {
    const key = `${r.date}|${r.meal}`
    if (!byKey.has(key)) byKey.set(key, { key, date: r.date, meal: r.meal, items: [] })
    byKey.get(key).items.push(r)
  }
  const dayOrder = [...new Set((rows || []).map((r) => r.date))]
  return [...byKey.values()].sort(
    (a, b) => dayOrder.indexOf(a.date) - dayOrder.indexOf(b.date) || ALL_MEALS.indexOf(a.meal) - ALL_MEALS.indexOf(b.meal),
  )
}

// ---------------------------------------------------------------- targets

export async function getTargets(uid) {
  return check(await supabase.from('nutrition_targets').select('*').eq('user_id', uid).maybeSingle())
}

// Whether trainees can set their own targets yet: false until
// supabase-food-fiber-own-targets.sql adds set_by (and its policies).
let ownTargets = null
export function ownTargetsReady() {
  if (!ownTargets)
    ownTargets = supabase
      .from('nutrition_targets')
      .select('set_by')
      .limit(0)
      .then(({ error }) => !error)
  return ownTargets
}

// setBy: 'coach' when the coach saves, 'self' for a trainee's own targets.
export async function saveTargets(uid, t, setBy = 'coach') {
  let withSetBy = true
  const upsert = (row) =>
    supabase
      .from('nutrition_targets')
      .upsert({ user_id: uid, ...row, ...(withSetBy ? { set_by: setBy } : {}), updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
      .select()
      .single()
  let res = await upsert(t)
  // PGRST204 on the coach options: supabase-nutrition-coach-options.sql not
  // run yet. Save the calories and macros without them.
  if (res.error?.code === 'PGRST204' && /fiber|kcal_band|meals/.test(res.error.message || '')) {
    const { fiber, kcal_band, meals, ...rest } = t
    t = rest
    res = await upsert(t)
  }
  // PGRST204: set_by doesn't exist yet (supabase-food-fiber-own-targets.sql
  // not run). The coach can still save; a trainee is refused by RLS anyway.
  if (res.error?.code === 'PGRST204' && /set_by/.test(res.error.message || '')) {
    withSetBy = false
    res = await upsert(t)
  }
  // 22P02: the macro columns are still whole numbers because
  // supabase-macro-decimals.sql hasn't been run yet. Save whole grams
  // rather than failing.
  if (res.error?.code === '22P02') {
    const whole = (n) => (n == null ? n : Math.round(n))
    return check(await upsert({ ...t, protein: whole(t.protein), carbs: whole(t.carbs), fat: whole(t.fat) }))
  }
  return check(res)
}

// ---------------------------------------------------------------- saved meals

export async function getSavedMeals(uid) {
  return check(await supabase.from('saved_meals').select('*').eq('user_id', uid).order('created_at', { ascending: false }))
}

// A diary row (or a saved item) as a saved meal item.
export function mealItem(r) {
  return {
    food_id: r.food_id ?? null,
    name: r.name,
    grams: r.grams ?? null,
    unit_label: r.unit_label ?? null,
    unit_qty: r.unit_qty ?? null,
    kcal: r.kcal,
    protein: r.protein,
    carbs: r.carbs,
    fat: r.fat,
    fiber: r.fiber ?? null,
    ...scaledExtras(r),
  }
}

// coach: { meal } saves it as a coach option for that meal slot, which the
// trainee sees in the diary but can't change (only their coach can).
export async function saveMeal(uid, name, logs, coach = null) {
  const items = logs.map(mealItem)
  const row = { user_id: uid, name, items }
  if (coach) Object.assign(row, { by_coach: true, meal: coach.meal })
  const saved = check(await supabase.from('saved_meals').insert(row).select().single())
  mealsChanged()
  return saved
}

// ---------------------------------------------------------------- coach meal options
// A coach option is a saved meal with by_coach set and a meal slot. Each item
// may list swaps (items[i].alts): foods the trainee can pick instead.

export const isCoachMeal = (m) => m?.by_coach === true

// The coach options this person has, by slot. Empty before the migration.
export async function getCoachMeals(uid) {
  return (await getSavedMeals(uid)).filter(isCoachMeal)
}

// Every coach option a coach has given anyone (the rows a coach can read are
// their own trainees'), the same meal given twice listed once: the coach's
// meal library to copy from.
export async function getCoachLibrary(exceptUid) {
  const res = await supabase.from('saved_meals').select('*').eq('by_coach', true).order('created_at', { ascending: false }).limit(300)
  if (res.error) {
    if (res.error.code === '42703' || /by_coach/.test(res.error.message || '')) return []
    throw res.error
  }
  const seen = new Set()
  const out = []
  for (const m of res.data || []) {
    if (m.user_id === exceptUid) continue
    const key = `${m.name}|${JSON.stringify(m.items)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(m)
  }
  return out
}

// A library meal copied to this person as a coach option for `meal`.
export async function copyCoachMeal(uid, m, meal) {
  const row = { user_id: uid, name: m.name, items: m.items, by_coach: true, meal }
  const saved = check(await supabase.from('saved_meals').insert(row).select().single())
  mealsChanged()
  return saved
}

// The items with each one's picked swap in its place (picks: index -> alt
// index, 0 = the planned food). Swaps are dropped from the result.
export function pickItems(items, picks = {}) {
  return (items || []).map((it, i) => {
    const alts = Array.isArray(it.alts) ? it.alts : []
    const k = picks[i] || 0
    const chosen = k > 0 && alts[k - 1] ? alts[k - 1] : it
    return mealItem(chosen)
  })
}

// Adds a swap to item `index` (pure). Returns the new items.
export function addSwap(items, index, alt) {
  return items.map((it, i) => (i === index ? { ...it, alts: [...(Array.isArray(it.alts) ? it.alts : []), mealItem(alt)] } : it))
}

// Removes swap `k` (0-based within alts) from item `index` (pure).
export function removeSwap(items, index, k) {
  return items.map((it, i) => (i === index ? { ...it, alts: (it.alts || []).filter((_, j) => j !== k) } : it))
}

// Fired when saved meals change, so an open Add sheet reloads its list.
export const MEALS_EVENT = 'ironlog:saved-meals'
const mealsChanged = () => window.dispatchEvent(new Event(MEALS_EVENT))

export async function deleteSavedMeal(id) {
  check(await supabase.from('saved_meals').delete().eq('id', id))
  mealsChanged()
}

// patch: { name?, items? }. Returns the updated row.
export async function updateSavedMeal(id, patch) {
  const row = check(await supabase.from('saved_meals').update(patch).eq('id', id).select().single())
  mealsChanged()
  return row
}

// Items scaled by a portion factor (pure). Grams and macros to 1 decimal, unit_qty to 2.
export function scaleItems(items, factor) {
  const f = Number(factor) || 1
  return items.map((it) => ({
    ...it,
    grams: it.grams == null ? it.grams : round1(it.grams * f),
    unit_qty: it.unit_qty == null ? it.unit_qty : Math.round(it.unit_qty * f * 100) / 100,
    kcal: round1(it.kcal * f),
    protein: round1(it.protein * f),
    carbs: round1(it.carbs * f),
    fat: round1(it.fat * f),
    ...(it.fiber != null ? { fiber: round1(it.fiber * f) } : {}),
    ...scaledExtras(it, f),
  }))
}

// ---------------------------------------------------------------- foods

// Search ranks with foodRank.js. When the on-device catalog (foodCatalog.js)
// is loaded every food is a candidate and no request is made; until then the
// database is asked for a wide candidate set, which is ranked the same way.
const FETCH_LIMIT = 200
const RESULT_LIMIT = 30
const FOOD_COLS_BASE = 'id,source,source_ref,barcode,name_he,name_en,brand,kcal,protein,carbs,fat,fiber,units,verified,created_by'
let foodCols = `${FOOD_COLS_BASE},${EXTRAS.join(',')}`

export { rankFoods }

// opts.uid: the signed-in account (whose catalog to use); opts.history: a
// historyMap() of the diary owner's logs, so their usual foods come first.
export function searchLocal(query, { uid, history } = {}) {
  const foods = peekCatalog(uid)
  return foods ? rankFoods(foods, query, { limit: RESULT_LIMIT, history }) : null
}

export async function searchFoods(query, { uid, history } = {}) {
  const local = searchLocal(query, { uid, history })
  if (local) return local
  const terms = searchTerms(query)
  if (!terms.length) return []
  // The wide query can match a thousand rows ("שמן", "עוף") and is cut at
  // FETCH_LIMIT before ranking, so also fetch the names that start with the
  // query or have a word that does; those are the best matches.
  const head = terms.map((alts) => alts[0]).join(' ')
  const raw = String(query).trim().replace(/[,()%_*"\\:]/g, '')
  const ask = () => {
    let q = supabase.from('foods').select(foodCols)
    for (const alts of terms) q = q.or(alts.map((a) => `search_text.ilike.%${a}%`).join(','))
    return Promise.all([
      q.order('verified', { ascending: false }).order('source', { ascending: true }).limit(FETCH_LIMIT),
      supabase
        .from('foods')
        .select(foodCols)
        .or(`search_text.ilike."${head}%",search_text.ilike."% ${head}%",name_en.ilike."${raw}%"`)
        .limit(FETCH_LIMIT),
    ])
  }
  let [wide, starts] = await ask()
  // Try once more when either failed; after that one answer alone is still
  // enough to show something.
  if (wide.error || starts.error) {
    if (missingColumn(wide.error) || missingColumn(starts.error)) foodCols = FOOD_COLS_BASE
    await new Promise((r) => setTimeout(r, 400))
    ;[wide, starts] = await ask()
  }
  if (wide.error && !starts.error) wide = { data: [] }
  else if (starts.error && !wide.error) starts = { data: [] }
  const rows = check(wide)
  const ids = new Set(rows.map((r) => r.id))
  for (const r of check(starts)) if (!ids.has(r.id)) rows.push(r)
  return rankFoods(rows, query, { limit: RESULT_LIMIT, history })
}

export async function findFoodsByBarcode(code) {
  const rows = check(await supabase.from('foods').select('*').eq('barcode', code).limit(10))
  return sortFoods(rows)
}

export async function insertFood(food) {
  let res = await supabase.from('foods').insert(food).select().single()
  if (missingColumn(res.error)) res = await supabase.from('foods').insert(dropExtras(food)).select().single()
  const row = check(res)
  upsertCatalogFood(row)
  return row
}

export async function approveFood(id) {
  const row = check(await supabase.from('foods').update({ verified: true }).eq('id', id).select().single())
  upsertCatalogFood(row)
  return row
}

// The product just created from a label, until it has been logged. If the log
// step fails the form stays open, and saving again must log that product, not
// create a second identical one. Forgotten when the form closes (LabelForm)
// and when an entry is deleted, so it never outlives the open form.
let lastLabelFood = null
export const forgetLabelFood = () => {
  lastLabelFood = null
}

// A food typed from a label. Admin entries are the coach's and verified.
export async function createLabelFood({ uid, isAdmin, lang, name, barcode, kcal, protein, carbs, fat, serving, fiber = null, sugar = null, sat_fat = null, sodium = null }) {
  const key = JSON.stringify([uid, !!isAdmin, name, barcode || null, kcal, protein, carbs, fat, serving, fiber, sugar, sat_fat, sodium])
  if (lastLabelFood?.key === key) return lastLabelFood.food
  const he = HEBREW.test(name)
  const food = {
    source: isAdmin ? 'coach' : 'user',
    verified: !!isAdmin,
    created_by: uid,
    barcode: barcode || null,
    name_he: he ? name : null,
    name_en: he ? null : name,
    brand: null,
    kcal: round1(kcal),
    protein: round1(protein),
    carbs: round1(carbs),
    fat: round1(fat),
    fiber: fiber == null ? null : round1(fiber),
    sugar: sugar == null ? null : round1(sugar),
    sat_fat: sat_fat == null ? null : round1(sat_fat),
    sodium: sodium == null ? null : Math.round(sodium),
    units: serving > 0 ? [{ he: 'מנה', en: 'serving', g: serving }] : [],
  }
  food.search_text = searchTextFor(food)
  const created = await insertFood(food)
  lastLabelFood = { key, food: created }
  return created
}

// ---------------------------------------------------------------- barcode

const OFF_FIELDS =
  'code,product_name,product_name_he,product_name_en,brands,quantity,product_quantity,serving_size,serving_quantity,nutriments,image_front_small_url'
const LOOKUP_TIMEOUT_MS = 10000

// 8 (EAN-8), 12 (UPC-A) and 13 (EAN-13) digits, with a valid check digit.
export function validateBarcode(raw) {
  const code = String(raw || '').trim()
  if (!/^\d+$/.test(code) || ![8, 12, 13].includes(code.length)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop()
  let sum = 0
  for (let i = digits.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += digits[i] * w
  return (10 - (sum % 10)) % 10 === check
}

// In-store labels for weighed goods start with 2 (13 digits).
export function isWeighedLabel(code) {
  return code.length === 13 && code[0] === '2'
}

// "250 g" / "1.5 kg" / "500 ml" / "1 l" -> grams (ml treated as g)
export function parseGrams(text) {
  const m = String(text ?? '').replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(kg|gr|g|ml|l|ליטר|גרם|ק"ג|מ"ל|מל|גר|ג)(?![a-zא-ת])/i)
  if (!m) return null
  const n = parseFloat(m[1])
  const u = m[2].toLowerCase()
  const g = ['kg', 'l', 'ליטר', 'ק"ג'].includes(u) ? n * 1000 : n
  return g > 0 && g <= 20000 ? Math.round(g * 10) / 10 : null
}

function numOrNull(v) {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

// Open Food Facts product -> foods row (or null when it has no usable energy).
// Energy per 100 g in kcal. Many Israeli OFF products carry only kJ.
function offKcal(p) {
  const n = p.nutriments || {}
  const direct = numOrNull(n['energy-kcal_100g'])
  if (direct != null) return direct
  if (p.nutrition_data_per === '100g') {
    const plain = numOrNull(n['energy-kcal'])
    if (plain != null) return plain
  }
  const kj = numOrNull(n['energy-kj_100g']) ?? numOrNull(n.energy_100g) // energy_100g is kJ
  return kj == null ? null : kj / 4.184
}

export function offToFood(p, code, uid) {
  const n = p.nutriments || {}
  const kcal = offKcal(p)
  if (kcal == null || kcal < 0 || kcal > 900) return null
  // Energy alone would be logged as 0 g protein, carbs and fat: treat it as
  // incomplete so the label form asks for the numbers.
  if (['proteins_100g', 'carbohydrates_100g', 'fat_100g'].every((k) => numOrNull(n[k]) == null)) return null
  const pick = (...keys) => keys.map((k) => (p[k] && String(p[k]).trim()) || null).find(Boolean) || null
  // Israeli products often carry their Hebrew name in the generic
  // product_name: file it by script, not by field.
  const generic = pick('product_name')
  const nameHe = pick('product_name_he') || (generic && HEBREW.test(generic) ? generic : null)
  const en = pick('product_name_en')
  const nameEn = (en && !HEBREW.test(en) ? en : null) || (generic && !HEBREW.test(generic) ? generic : null)
  const brand = p.brands ? String(p.brands).split(',')[0].trim() || null : null
  const units = []
  const pack = numOrNull(p.product_quantity) ?? parseGrams(p.quantity)
  if (pack > 0) units.push({ he: 'אריזה', en: 'package', g: round1(pack) })
  const serving = numOrNull(p.serving_quantity) ?? parseGrams(p.serving_size)
  if (serving > 0) units.push({ he: 'מנה', en: 'serving', g: round1(serving) })
  const fiber = numOrNull(n.fiber_100g)
  const sugar = numOrNull(n.sugars_100g)
  const satFat = numOrNull(n['saturated-fat_100g'])
  // Open Food Facts gives sodium and salt in grams; salt is 40% sodium.
  const sodiumG = numOrNull(n.sodium_100g) ?? (numOrNull(n.salt_100g) != null ? numOrNull(n.salt_100g) * 0.4 : null)
  const food = {
    source: 'off',
    source_ref: code,
    barcode: code,
    name_he: nameHe,
    name_en: nameEn || (!nameHe ? brand || code : null),
    brand,
    kcal: round1(kcal),
    protein: round1(clamp(numOrNull(n.proteins_100g) ?? 0, 0, 100)),
    carbs: round1(clamp(numOrNull(n.carbohydrates_100g) ?? 0, 0, 100)),
    fat: round1(clamp(numOrNull(n.fat_100g) ?? 0, 0, 100)),
    fiber: fiber == null ? null : round1(clamp(fiber, 0, 100)),
    sugar: sugar == null ? null : round1(clamp(sugar, 0, 100)),
    sat_fat: satFat == null ? null : round1(clamp(satFat, 0, 100)),
    sodium: sodiumG == null ? null : Math.round(clamp(sodiumG * 1000, 0, 40000)),
    units,
    verified: false,
    created_by: uid,
  }
  food.search_text = searchTextFor(food)
  return food
}

async function fetchOff(code) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS)
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}?fields=${OFF_FIELDS}`, { signal: ctrl.signal })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    return data.status === 1 && data.product ? data.product : null
  } catch (err) {
    err.offFailure = true
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// Cache an Open Food Facts row into `foods` (shared by scans and online
// search picks). Always resolves to a usable food: the stored row, the row
// someone else cached first, or the in-memory row when we may not insert
// (rights, offline) - then the log just has no food_id.
export async function cacheOffFood(row) {
  try {
    return await insertFood(row)
  } catch {
    // Already cached (23505), or a trainee may not insert (RLS): either way
    // use the stored row when there is one, so the log keeps its food_id.
    try {
      const { data } = await supabase.from('foods').select('*').eq('source', 'off').eq('source_ref', row.source_ref).limit(1)
      if (data?.[0]) return data[0]
    } catch {
      // offline: fall through to the in-memory row
    }
    return row
  }
}

// Barcode -> food. Known foods first, then Open Food Facts (cached into
// `foods` on the first scan). Returns
//   { status: 'found', food, image } | { status: 'notfound' } |
//   { status: 'incomplete', code, name, brand, servingG, image } (OFF has it, no energy)
// and throws on a network/database failure (err.offFailure for the former).
export async function resolveBarcode(code, uid) {
  const local = await findFoodsByBarcode(code)
  if (local.length) return { status: 'found', food: local[0], image: null }
  const product = await fetchOff(code)
  if (!product) return { status: 'notfound' }
  const row = offToFood(product, code, uid)
  if (!row) {
    // OFF knows the product but has no usable energy value: hand its details to the label form.
    const pick = (...keys) => keys.map((k) => (product[k] && String(product[k]).trim()) || null).find(Boolean) || null
    const servingG = numOrNull(product.serving_quantity) ?? parseGrams(product.serving_size)
    return {
      status: 'incomplete',
      code,
      name: pick('product_name_he', 'product_name_en', 'product_name'),
      brand: product.brands ? String(product.brands).split(',')[0].trim() || null : null,
      servingG: servingG > 0 ? round1(servingG) : null,
      image: product.image_front_small_url || null,
    }
  }
  const food = await cacheOffFood(row)
  return { status: 'found', food, image: product.image_front_small_url || null }
}

// ---------------------------------------------------------------- online search

const SEARCH_MIN_FRESH = 5
const SEARCH_LIMIT = 16 // per minute; each search uses one or two calls
const SEARCH_WINDOW_MS = 60000
const searchCalls = []
const searchCache = new Map()

export const normalizeQuery = (q) => String(q || '').trim().toLowerCase().replace(/\s+/g, ' ')

function takeSearchSlot() {
  const now = Date.now()
  while (searchCalls.length && now - searchCalls[0] > SEARCH_WINDOW_MS) searchCalls.shift()
  if (searchCalls.length >= SEARCH_LIMIT) return false
  searchCalls.push(now)
  return true
}

// Full-text search goes to Search-a-licious (search.openfoodfacts.org). The
// legacy cgi/search.pl answers 503 to anonymous callers most of the time, so
// it is only a fallback for when the new service can't be reached.
async function fetchOffJson(url, signal) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS)
  const onAbort = () => ctrl.abort()
  if (signal?.aborted) ctrl.abort()
  else signal?.addEventListener('abort', onAbort)
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

async function fetchOffSearch(query, israelOnly, signal) {
  try {
    try {
      const q = israelOnly ? `${query} countries_tags:"en:israel"` : query
      const data = await fetchOffJson(
        `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=20&fields=${OFF_FIELDS}`,
        signal,
      )
      if (Array.isArray(data.hits)) return data.hits
      throw new Error('bad response')
    } catch (err) {
      if (signal?.aborted) throw err
      let url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&search_simple=1&action=process&json=1&page_size=20&fields=${OFF_FIELDS}`
      if (israelOnly) url += '&tagtype_0=countries&tag_contains_0=contains&tag_0=israel'
      const data = await fetchOffJson(url, signal)
      return Array.isArray(data.products) ? data.products : []
    }
  } catch (err) {
    if (!signal?.aborted) err.offFailure = true
    throw err
  }
}

// Product name -> foods-shaped rows from Open Food Facts (not stored).
// Israeli products first; widens to the world when that gives few. Throws
// err.rateLimited when over the client-side limit, AbortError when cancelled.
export async function searchOff(query, { signal, uid } = {}) {
  const key = normalizeQuery(query)
  if (searchCache.has(key)) return searchCache.get(key)
  if (!takeSearchSlot()) {
    const err = new Error('rate limited')
    err.rateLimited = true
    throw err
  }
  const seen = new Set()
  const out = []
  const add = (products) => {
    for (const p of products) {
      const code = p?.code ? String(p.code) : ''
      if (!code || seen.has(code)) continue
      seen.add(code)
      const row = offToFood(p, code, uid)
      if (row) out.push(row)
    }
  }
  add(await fetchOffSearch(query.trim(), true, signal))
  let complete = true
  if (out.length < SEARCH_MIN_FRESH) {
    if (takeSearchSlot()) {
      try {
        add(await fetchOffSearch(query.trim(), false, signal))
      } catch (err) {
        if (signal?.aborted) throw err
        if (!out.length) throw err // the Israeli results still stand otherwise
        complete = false
      }
    } else complete = false
  }
  // Only remember full answers, so a later search can still widen.
  if (complete) searchCache.set(key, out)
  return out
}

// ---------------------------------------------------------------- favorites

// Saved per account in food_favorites. Older builds kept them in this
// browser's localStorage; those are moved to the account on first load.
export const FAV_EVENT = 'ironlog:favorites'
const legacyKey = (uid) => `ironlog:fav-foods:${uid}`

async function migrateLocalFavorites(uid) {
  let ids
  try {
    const list = JSON.parse(localStorage.getItem(legacyKey(uid)) || '[]')
    ids = Array.isArray(list) ? list.map((f) => f?.id).filter(Boolean) : []
  } catch {
    return
  }
  if (!ids.length) return
  // Only foods that still exist (and this user can see) can be referenced.
  const alive = check(await supabase.from('foods').select('id').in('id', ids)).map((r) => r.id)
  if (alive.length) {
    const now = Date.now()
    const rows = alive.map((id, i) => ({ user_id: uid, food_id: id, created_at: new Date(now - i * 1000).toISOString() }))
    check(await supabase.from('food_favorites').upsert(rows, { onConflict: 'user_id,food_id', ignoreDuplicates: true }))
  }
  try {
    localStorage.removeItem(legacyKey(uid))
  } catch {
    // ignore
  }
}

// Newest first, as foods rows.
export async function getFavorites(uid) {
  try {
    await migrateLocalFavorites(uid)
  } catch (err) {
    console.error(err) // keep the local copy and try again next time
  }
  const rows = check(
    await supabase.from('food_favorites').select('created_at, food:foods(*)').eq('user_id', uid).order('created_at', { ascending: false }),
  )
  return rows.map((r) => r.food).filter(Boolean)
}

export async function isFavorite(uid, food) {
  if (!food?.id) return false
  const rows = check(await supabase.from('food_favorites').select('food_id').eq('user_id', uid).eq('food_id', food.id).limit(1))
  return rows.length > 0
}

export async function setFavorite(uid, food, on) {
  if (on) {
    check(await supabase.from('food_favorites').upsert({ user_id: uid, food_id: food.id }, { onConflict: 'user_id,food_id', ignoreDuplicates: true }))
  } else {
    check(await supabase.from('food_favorites').delete().eq('user_id', uid).eq('food_id', food.id))
  }
  window.dispatchEvent(new Event(FAV_EVENT))
}

export function defaultMeal(now = new Date()) {
  const h = now.getHours()
  const pick = h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 21 ? 'dinner' : 'snack'
  return layout.keys.includes(pick) ? pick : layout.keys[0]
}

// ---------------------------------------------------------------- meal plan import

// A pasted plan saved as coach options for `uid`: meals = [{ meal, name,
// items }] with swaps in items[i].alts. One insert, so a plan lands whole or
// not at all.
export async function saveCoachPlan(uid, meals) {
  // One batch would share a single created_at; stagger it so the order of
  // options in a slot (first = Option 1) stays the order they were given.
  const base = Date.now()
  const rows = meals.map((m, i) => ({ user_id: uid, name: m.name, items: m.items, by_coach: true, meal: m.meal, created_at: new Date(base + i).toISOString() }))
  const saved = check(await supabase.from('saved_meals').insert(rows).select())
  mealsChanged()
  return saved
}
