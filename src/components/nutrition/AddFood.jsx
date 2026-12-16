import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Plus, ScanBarcode, Search, X, Zap } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext.jsx'
import { fmtDate } from '../../lib/dates.js'
import { shiftDay } from '../../lib/nutritionStats.js'
import { Button } from '../ui.jsx'
import {
  cacheOffFood,
  cloneLogs,
  fmt,
  foodName,
  friendlyError,
  getLogHistory,
  getPastMeals,
  historyMap,
  matchHistory,
  rankFoods,
  recentForMeal,
  searchLocal,
  getSavedMeals,
  FAV_EVENT,
  MEALS_EVENT,
  LOGS_EVENT,
  getFavorites,
  parseNum,
  searchFoods,
  searchOff,
  sumLogs,
  logName,
  queryLang,
  quickLogRow,
} from '../../lib/nutrition.js'
import { catalogBarcodes, catalogFood, loadCatalog } from '../../lib/foodCatalog.js'
import { isStrongMatch } from '../../lib/foodRank.js'
import { MAX_QUICK_KCAL } from '../../lib/foodLimits.js'
import { AmountText, Forward, MacroInputs, MealTabs, MohAttribution, N, Name, OffAttribution, SheetHeader, SourceLabel, UsdaAttribution, mealLabel, useDirtyForm } from './parts.jsx'

// Two-line row: name, then protein first, then kcal (quieter), then source.
function Stats({ protein, kcal, extra, source }) {
  const { t } = useLanguage()
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-chalkdim mt-0.5">
      {extra && <span className="whitespace-nowrap">{extra} ·</span>}
      <span className="whitespace-nowrap">
        <N mono className="text-chalk font-semibold text-sm">{fmt(protein, 1)}</N> {t('nutrition.g')} {t('nutrition.proteinWord')}
      </span>
      <span className="whitespace-nowrap">
        · <N mono>{fmt(kcal, 0)}</N> {t('nutrition.kcalUnit')}
      </span>
      {source}
    </div>
  )
}

// title: replaces the sheet title, e.g. while a coach picks a swap.
export default function AddFood({ meal, setMeal, uid, authUid, date, today, onClose, onScan, onPick, onRelog, onLabel, onLog, onManageMeals, title = '' }) {
  const { t, lang } = useLanguage()
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState('recent')
  const [quickOpen, setQuickOpen] = useState(false)
  const [quick, setQuick] = useState({ protein: '', kcal: '', carbs: '', fat: '', name: '' })
  useDirtyForm(quickOpen && Object.values(quick).some((x) => String(x).trim() !== ''))
  const [quickErr, setQuickErr] = useState('')
  const [results, setResults] = useState(null) // null = not searching
  const [searching, setSearching] = useState(false)
  const [searchErr, setSearchErr] = useState('')
  const [history, setHistory] = useState(null) // every food this diary logged, newest first
  // Foods most logged in the meal being added to come first.
  const recent = useMemo(() => history && recentForMeal(history, meal), [history, meal])
  const hist = useMemo(() => historyMap(history), [history])
  const [catalogReady, setCatalogReady] = useState(false)
  const [meals, setMeals] = useState(null)
  const [past, setPast] = useState(null) // meals from the last two weeks, null = not loaded
  const [favs, setFavs] = useState(null) // null = not loaded
  const [done, setDone] = useState({})
  const [online, setOnline] = useState([])
  const [onlineBusy, setOnlineBusy] = useState(false)
  const [onlineErr, setOnlineErr] = useState('')
  const [retryN, setRetryN] = useState(0)
  const [picking, setPicking] = useState(false)
  const seq = useRef(0)
  const inputRef = useRef(null)
  // Bumped by the search button and the keyboard's search key: search now,
  // without waiting for typing to stop, and again after a failure.
  const [askN, setAskN] = useState(0)
  const askedN = useRef(0)
  const q = query.trim()

  // The on-device food list answers every keystroke at once; until it has
  // loaded, search asks the database (debounced).
  useEffect(() => {
    let off = false
    loadCatalog(authUid)
      .then((foods) => !off && foods && setCatalogReady(true))
      .catch((err) => console.error(err)) // the database search still works
    return () => {
      off = true
    }
    // askN: a search asked for by hand also tries the food list again.
  }, [authUid, askN])

  const localResults = useMemo(
    () => (catalogReady && q.length >= 2 ? searchLocal(q, { uid: authUid, history: hist }) : null),
    [catalogReady, q, authUid, hist],
  )

  useEffect(() => {
    const my = ++seq.current
    if (q.length < 2 || localResults) {
      setResults(localResults)
      setSearching(false)
      setSearchErr('')
      return
    }
    setSearching(true)
    setSearchErr('')
    const now = askedN.current !== askN
    askedN.current = askN
    const timer = setTimeout(async () => {
      try {
        const rows = await searchFoods(q, { uid: authUid, history: hist })
        if (my !== seq.current) return
        setResults(rows)
        setSearchErr('')
      } catch (err) {
        if (my !== seq.current) return
        console.error(err)
        setSearchErr(friendlyError(err, t, 'nutrition.searchFailed'))
      } finally {
        if (my === seq.current) setSearching(false)
      }
    }, now ? 0 : 250)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, localResults, askN])

  function submitSearch(e) {
    e.preventDefault()
    if (q.length < 2) return inputRef.current?.focus()
    inputRef.current?.blur() // put the keyboard away so the results show
    setAskN((n) => n + 1)
    if (searchErr || onlineErr) setRetryN((n) => n + 1)
  }

  // Live Open Food Facts search for products we don't hold (it allows few
  // requests per minute). It runs on its own when what we hold matches poorly,
  // otherwise when asked ("search online"). Waits for typing to stop and is
  // dropped when the query changes.
  const [onlineAsked, setOnlineAsked] = useState('')
  const logged = useMemo(() => (q.length >= 2 ? matchHistory(history, q) : []), [history, q])
  const loggedIds = useMemo(() => new Set(logged.map((r) => r.food_id).filter(Boolean)), [logged])
  // Distinct foods: a logged food is also among the results.
  const strongHeld = useMemo(
    () => logged.length + (results || []).filter((r) => !loggedIds.has(r.id) && isStrongMatch(r, q)).length,
    [logged, loggedIds, results, q],
  )
  const autoOnline = results !== null && !searching && strongHeld < 5
  const runOnline = q.length >= 2 && (autoOnline || onlineAsked === q)
  useEffect(() => {
    setOnline([])
    setOnlineErr('')
    if (!runOnline) {
      setOnlineBusy(false)
      return
    }
    setOnlineBusy(true)
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const rows = await searchOff(q, { signal: ctrl.signal, uid: authUid })
        if (ctrl.signal.aborted) return
        setOnline(rows)
      } catch (err) {
        if (ctrl.signal.aborted) return
        if (!err.rateLimited) console.error(err)
        setOnlineErr(err.rateLimited ? t('nutrition.onlineRate') : t('nutrition.onlineFailed'))
      } finally {
        if (!ctrl.signal.aborted) setOnlineBusy(false)
      }
    }, 500)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, retryN, runOnline])

  async function pickOnline(row) {
    if (picking) return
    setPicking(true)
    try {
      onPick(await cacheOffFood(row))
    } finally {
      setPicking(false)
    }
  }

  const [listErr, setListErr] = useState('')
  useEffect(() => {
    let off = false
    getLogHistory(uid)
      .then((r) => !off && setHistory(r))
      .catch((err) => {
        console.error(err)
        if (!off) {
          setHistory([])
          setListErr(friendlyError(err, t, 'nutrition.loadFailed'))
        }
      })
    getSavedMeals(uid)
      .then((m) => !off && setMeals(m))
      .catch((err) => {
        console.error(err)
        if (!off) setMeals([])
      })
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid])

  // The sheet stays open between adds: refresh Recent, "logged before" and
  // Past meals after each one.
  useEffect(() => {
    let off = false
    const refresh = () => {
      setPast(null)
      getLogHistory(uid)
        .then((r) => !off && setHistory(r))
        .catch((err) => console.error(err))
    }
    window.addEventListener(LOGS_EVENT, refresh)
    return () => {
      off = true
      window.removeEventListener(LOGS_EVENT, refresh)
    }
  }, [uid])

  // Saved meals edited under "Manage meals" show here on the way back.
  useEffect(() => {
    const reload = () =>
      getSavedMeals(uid)
        .then(setMeals)
        .catch((err) => console.error(err))
    window.addEventListener(MEALS_EVENT, reload)
    return () => window.removeEventListener(MEALS_EVENT, reload)
  }, [uid])

  // Favorites are saved to the account; reload when the tab opens and when
  // the star on the amount screen changes one.
  const [favN, setFavN] = useState(0)
  useEffect(() => {
    const bump = () => setFavN((n) => n + 1)
    window.addEventListener(FAV_EVENT, bump)
    return () => window.removeEventListener(FAV_EVENT, bump)
  }, [])
  useEffect(() => {
    if (tab !== 'favorites') return
    let off = false
    getFavorites(uid)
      .then((list) => {
        if (!off) setFavs(list)
      })
      .catch((err) => {
        console.error(err)
        if (!off) {
          setFavs((f) => f || [])
          setListErr(friendlyError(err, t, 'nutrition.loadFailed'))
        }
      })
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, uid, favN])

  // Past meals load when their tab opens, again after a log or a day change.
  useEffect(() => setPast(null), [date])
  useEffect(() => {
    if (tab !== 'past' || past) return
    let off = false
    getPastMeals(uid, date, today)
      .then((list) => !off && setPast(list))
      .catch((err) => {
        console.error(err)
        if (!off) {
          setPast([])
          setListErr(friendlyError(err, t, 'nutrition.loadFailed'))
        }
      })
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, uid, date, past])

  const dayName = (iso) =>
    iso === today
      ? t('nutrition.today')
      : iso === shiftDay(today, -1)
        ? t('nutrition.yesterday')
        : iso === shiftDay(today, 1)
          ? t('nutrition.tomorrow')
          : fmtDate(lang, new Date(iso + 'T00:00:00'), { weekday: 'short', day: 'numeric', month: 'short' })

  function flash(id) {
    setDone((d) => ({ ...d, [id]: true }))
    setTimeout(() => setDone((d) => ({ ...d, [id]: false })), 2500)
  }

  async function logRecent(r) {
    const rows = cloneLogs([r], { uid, date, meal })
    if (await onLog(rows, t('nutrition.added', { name: r.name }))) flash(r.id)
  }

  // One tap from search or Favorites: the last amount, else one serving.
  async function logFood(food) {
    const row = quickLogRow({ uid, date, meal, food, lang, t })
    if (await onLog([row], t('nutrition.added', { name: row.name }))) flash(`food:${food.id}`)
  }

  async function logMeal(m) {
    const items = Array.isArray(m.items) ? m.items : []
    if (!items.length) return
    const rows = cloneLogs(items.map((it) => ({ ...it, saved_meal_id: m.id })), { uid, date, meal })
    if (await onLog(rows, t('nutrition.loggedToMeal', { meal: mealLabel(t, meal) }))) flash(m.id)
  }

  async function logPast(p) {
    const rows = cloneLogs(p.items, { uid, date, meal })
    if (await onLog(rows, t('nutrition.loggedToMeal', { meal: mealLabel(t, meal) }))) flash(p.key)
  }

  async function submitQuick(e) {
    e.preventDefault()
    const kcal = parseNum(quick.kcal)
    if (!Number.isFinite(kcal) || kcal < 0 || quick.kcal === '') return setQuickErr(t('nutrition.quickNeedKcal'))
    if (kcal > MAX_QUICK_KCAL) return setQuickErr(t('nutrition.quickTooBig', { max: MAX_QUICK_KCAL.toLocaleString('en-US') }))
    const n = (v) => (Number.isFinite(parseNum(v)) ? Math.max(0, parseNum(v)) : 0)
    const row = {
      user_id: uid,
      date,
      meal,
      food_id: null,
      name: quick.name.trim() || t('nutrition.quickAdd'),
      grams: null,
      unit_label: null,
      unit_qty: null,
      kcal: Math.round(kcal * 10) / 10,
      protein: n(quick.protein),
      carbs: n(quick.carbs),
      fat: n(quick.fat),
    }
    setQuickErr('')
    if (await onLog([row], t('nutrition.added', { name: row.name }))) {
      setQuick({ protein: '', kcal: '', carbs: '', fat: '', name: '' })
      setQuickOpen(false)
    }
  }

  // Results show names in the language the search was typed in.
  const qLang = queryLang(query, lang)
  // Foods this diary logged before that match sit first, with one-tap add
  // (`logged`, above). Everything else is one list ranked together: foods we
  // hold and live Open Food Facts products. OFF search is loose, so a live
  // product only shows when its name has every word of the query.
  const shownResults = useMemo(() => {
    const held = (results || []).filter((r) => !loggedIds.has(r.id))
    if (!online.length) return held
    const codes = new Set(
      [...(catalogBarcodes(authUid) || []), ...(results || []).map((r) => r.barcode), ...logged.map((r) => r.food?.barcode)].filter(Boolean),
    )
    const live = online.filter((r) => !codes.has(r.barcode) && isStrongMatch(r, q))
    return live.length ? rankFoods([...held, ...live], q, { limit: 40, history: hist }) : held
  }, [logged, loggedIds, results, online, q, authUid, hist])
  // Nothing being searched: scan, quick add and the Recent tabs show.
  const idle = results === null && !searchErr && !searching
  const tabs = [
    ['recent', t('nutrition.tabRecent')],
    ['past', t('nutrition.tabPast')],
    ['favorites', t('nutrition.tabFavorites')],
    ['meals', t('nutrition.tabMyMeals')],
  ]
  const hint = { recent: 'hintRecent', past: 'hintPast', favorites: 'hintFavorites', meals: 'hintMeals' }[tab]
  const addBtn = (id, label, onClick) => (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-full press ${done[id] ? 'text-ink bg-chalk' : 'bg-surface2 text-chalk'}`}
    >
      {done[id] ? <Check size={20} /> : <Plus size={20} />}
    </button>
  )

  const f = (k) => ({
    value: quick[k],
    onChange: (e) => setQuick((s) => ({ ...s, [k]: e.target.value })),
  })

  return (
    <>
      <SheetHeader title={title || t('nutrition.addSheetTitle', { meal: mealLabel(t, meal) })} onClose={onClose} />
      <div className="px-4 pt-2 shrink-0">
        <MealTabs value={meal} onChange={setMeal} />
      </div>
      <form role="search" onSubmit={submitSearch} className="relative mx-4 mt-3 shrink-0">
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          dir="auto"
          autoFocus
          aria-label={t('nutrition.searchLabel')}
          placeholder={t('nutrition.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full !ps-12 !pe-11 !min-h-[48px] text-base [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none"
        />
        <button type="submit" aria-label={t('nutrition.searchLabel')} className="absolute start-0 top-0 w-12 h-12 inline-flex items-center justify-center text-chalkdim hover:text-chalk press">
          <Search size={18} aria-hidden="true" />
        </button>
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label={t('nutrition.clear')} className="absolute end-0 top-0 w-12 h-12 inline-flex items-center justify-center text-chalkdim">
            <X size={18} />
          </button>
        )}
      </form>

      {idle && (
        <>
          <div className="grid grid-cols-2 gap-2 mx-4 mt-3 shrink-0">
            <Button variant="subtle" className="min-h-[48px] whitespace-nowrap" onClick={onScan}>
              <ScanBarcode size={18} /> {t('nutrition.scanBarcode')}
            </Button>
            <Button variant="ghost" className="min-h-[48px] whitespace-nowrap" aria-expanded={quickOpen} onClick={() => setQuickOpen((v) => !v)}>
              <Zap size={18} /> {t('nutrition.quickAdd')}
            </Button>
          </div>
          {quickOpen && (
            <form onSubmit={submitQuick} className="mx-4 mt-3 p-4 rounded-[14px] bg-surface2 grid grid-cols-2 gap-3 shrink-0">
              <div className="col-span-2">
                <MacroInputs values={quick} onChange={(k, v) => setQuick((s) => ({ ...s, [k]: v }))} />
              </div>
              <label className="col-span-2 flex flex-col gap-1.5">
                <span className="text-sm text-chalkdim">{t('nutrition.quickName')}</span>
                <input dir="auto" {...f('name')} />
              </label>
              {quickErr && (
                <p className="col-span-2 text-sm text-chalk" role="alert">
                  {quickErr}
                </p>
              )}
              <Button type="submit" variant="brass" className="col-span-2 min-h-[48px]">
                <Plus size={18} /> {t('nutrition.add')}
              </Button>
            </form>
          )}
          <div className="flex mx-4 mt-3 border-b border-overlay/[0.06] shrink-0" role="tablist">
            {tabs.map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={`flex-1 min-h-[46px] text-sm font-medium -mb-px border-b-2 ${tab === k ? 'border-chalk text-chalk' : 'border-transparent text-chalkdim'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]">
        {searchErr && (
          <div className="py-4 flex flex-col items-start gap-3" role="alert">
            <p className="text-sm">{searchErr}</p>
            <Button variant="ghost" className="min-h-[48px]" onClick={() => setAskN((n) => n + 1)}>
              <Search size={18} /> {t('nutrition.tryAgain')}
            </Button>
          </div>
        )}
        {results === null && searching && !searchErr && (
          <p className="flex items-center gap-2 text-chalkdim text-sm py-4" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> {t('nutrition.searching')}
          </p>
        )}
        {results !== null && !searchErr && (
          <>
            {logged.length > 0 && (
              <>
                <h3 className="text-chalkdim text-xs pt-3 pb-1">{t('nutrition.loggedBefore')} · {t('nutrition.atLastAmount')}</h3>
                <ul className="divide-y divide-overlay/[0.06] mb-1">
                  {logged.map((r) => {
                    const food = r.food_id && catalogFood(authUid, r.food_id)
                    const body = (
                      <>
                        <Name className="font-medium">{logName(r, qLang)}</Name>
                        <Stats protein={r.protein} kcal={r.kcal} extra={r.grams != null ? <AmountText row={r} /> : null} />
                      </>
                    )
                    return (
                      <li key={r.id} className="flex items-center gap-3 py-2.5">
                        {food ? (
                          <button type="button" onClick={() => onPick(food)} className="min-w-0 flex-1 text-start press-row">
                            {body}
                          </button>
                        ) : (
                          <button type="button" onClick={() => onRelog(r)} className="min-w-0 flex-1 text-start press-row">
                            {body}
                          </button>
                        )}
                        {addBtn(r.id, t('nutrition.addFoodLabel', { name: logName(r, qLang) }), () => logRecent(r))}
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
            {(shownResults.length > 0 || searching) && (
              <p className="text-chalkdim text-xs py-3" role="status">
                {searching ? t('nutrition.searching') : `${shownResults.length === 1 ? t('nutrition.resultsOne') : t('nutrition.resultsCount', { n: shownResults.length })} · ${t('nutrition.valuesPer100')}`}
              </p>
            )}
            <ul className="divide-y divide-overlay/[0.06]">
              {shownResults.map((r) => (
                <li key={r.id || `off:${r.source_ref}`} className="flex items-center gap-2">
                  <button type="button" disabled={!r.id && picking} onClick={() => (r.id ? onPick(r) : pickOnline(r))} className="min-w-0 flex-1 flex items-center gap-3 py-2.5 min-h-[56px] text-start press-row">
                    <div className="min-w-0 flex-1">
                      <Name className="font-medium">{foodName(r, qLang)}</Name>
                      <Stats protein={r.protein} kcal={r.kcal} source={<>{r.brand && <>· <bdi>{r.brand}</bdi></>} · <SourceLabel food={r} /></>} />
                    </div>
                    {!r.id && <Forward size={20} className="text-chalkdim shrink-0" />}
                  </button>
                  {r.id && addBtn(`food:${r.id}`, t('nutrition.addFoodLabel', { name: foodName(r, qLang) }), () => logFood(r))}
                </li>
              ))}
            </ul>
            {onlineBusy && (
              <p className="flex items-center gap-2 text-chalkdim text-sm py-3" role="status">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" /> {t('nutrition.searchingOnline')}
              </p>
            )}
            {onlineErr && !onlineBusy && (
              <div className="flex items-center justify-between gap-2 py-2">
                <p className="text-chalkdim text-sm" role="status">{onlineErr}</p>
                <button type="button" onClick={() => setRetryN((n) => n + 1)} className="text-sm text-chalk underline underline-offset-2 min-h-[44px] px-1 shrink-0">
                  {t('nutrition.retry')}
                </button>
              </div>
            )}
            {!runOnline && !searching && q.length >= 2 && (
              <button type="button" onClick={() => setOnlineAsked(q)} className="w-full flex items-center justify-center gap-2 min-h-[48px] mt-2 text-sm text-chalk">
                <Search size={16} aria-hidden="true" /> {t('nutrition.searchOnline')}
              </button>
            )}
            {!searching && !onlineBusy && !onlineErr && shownResults.length === 0 && logged.length === 0 && (
              <p className="text-chalkdim text-sm py-3">
                {t('nutrition.noResults', { q })} {t('nutrition.noResultsHint')}
              </p>
            )}
            {shownResults.some((r) => r.source === 'moh') && <MohAttribution className="mt-3" />}
            {shownResults.some((r) => r.source === 'usda') && <UsdaAttribution className="mt-1" />}
            {shownResults.some((r) => r.source === 'off') && <OffAttribution className="mt-1" />}
            <Button variant="ghost" className="w-full mt-4 min-h-[48px]" onClick={() => onLabel()}>
              <Plus size={18} /> {t('nutrition.addFromLabel')}
            </Button>
          </>
        )}

        {idle && (
          <>
            <div className="flex items-center justify-between gap-2 py-2.5">
              <p className="text-chalkdim text-xs">{t(`nutrition.${hint}`)}</p>
              {tab === 'meals' && (
                <button type="button" onClick={onManageMeals} className="text-sm text-chalk underline underline-offset-2 min-h-[44px] px-1">
                  {t('nutrition.manageMeals')}
                </button>
              )}
            </div>
            {tab === 'recent' && (
              <>
                {listErr && <p className="text-sm py-2" role="alert">{listErr}</p>}
                {recent && recent.length === 0 && !listErr && <p className="text-chalkdim text-sm py-2">{t('nutrition.emptyRecent')}</p>}
                <ul className="divide-y divide-overlay/[0.06]">
                  {(recent || []).map((r) => (
                    <li key={r.id} className="flex items-center gap-3">
                      {/* The row opens the amount first; the plus adds it as it was. */}
                      <button type="button" onClick={() => onRelog(r)} className="min-w-0 flex-1 py-2.5 min-h-[56px] text-start press-row">
                        <Name className="font-medium">{logName(r, lang)}</Name>
                        <Stats protein={r.protein} kcal={r.kcal} extra={r.grams != null ? <AmountText row={r} /> : null} />
                      </button>
                      {addBtn(r.id, t('nutrition.addFoodLabel', { name: logName(r, lang) }), () => logRecent(r))}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {tab === 'past' && (
              <>
                {listErr && <p className="text-sm py-2" role="alert">{listErr}</p>}
                {!past && !listErr && <p className="eyebrow animate-pulse py-2">{t('common.loading')}</p>}
                {past && past.length === 0 && !listErr && <p className="text-chalkdim text-sm py-2">{t('nutrition.emptyPast')}</p>}
                <ul className="divide-y divide-overlay/[0.06]">
                  {(past || []).map((p) => {
                    const tot = sumLogs(p.items)
                    const title = `${dayName(p.date)} · ${mealLabel(t, p.meal)}`
                    return (
                      <li key={p.key} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[15px] truncate"><bdi>{title}</bdi></div>
                          <div dir="auto" className="text-chalkdim text-[13px] truncate text-start">{p.items.map((r) => logName(r, lang)).join(', ')}</div>
                          <Stats protein={tot.protein} kcal={tot.kcal} />
                        </div>
                        {addBtn(p.key, t('nutrition.addPastLabel', { title, meal: mealLabel(t, meal) }), () => logPast(p))}
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
            {tab === 'favorites' && (
              <>
                {listErr && <p className="text-sm py-2" role="alert">{listErr}</p>}
                {favs && favs.length === 0 && !listErr && <p className="text-chalkdim text-sm py-2">{t('nutrition.emptyFavorites')}</p>}
                <ul className="divide-y divide-overlay/[0.06]">
                  {(favs || []).map((r) => (
                    <li key={r.id} className="flex items-center gap-2">
                      <button type="button" onClick={() => onPick(r)} className="min-w-0 flex-1 flex items-center gap-3 py-2.5 min-h-[56px] text-start press-row">
                        <div className="min-w-0 flex-1">
                          <Name className="font-medium">{foodName(r, lang)}</Name>
                          <Stats protein={r.protein} kcal={r.kcal} source={<>· <SourceLabel food={r} /></>} />
                        </div>
                      </button>
                      {addBtn(`food:${r.id}`, t('nutrition.addFoodLabel', { name: foodName(r, lang) }), () => logFood(r))}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {tab === 'meals' && (
              <>
                {meals && meals.length === 0 && <p className="text-chalkdim text-sm py-2">{t('nutrition.emptyMeals')}</p>}
                <ul className="divide-y divide-overlay/[0.06]">
                  {(meals || []).map((m) => {
                    const tot = sumLogs(m.items || [])
                    const n = (m.items || []).length
                    return (
                      <li key={m.id} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <Name className="font-medium">{m.name}</Name>
                          <Stats protein={tot.protein} kcal={tot.kcal} extra={n === 1 ? t('nutrition.itemsOne') : t('nutrition.itemsMany', { n })} />
                        </div>
                        {addBtn(m.id, t('nutrition.addFoodLabel', { name: m.name }), () => logMeal(m))}
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </>
  )
}
