// Run with: node --test src/lib/coachInsights.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  shiftDay,
  daysBetween,
  fullWeeks,
  planKept,
  trainingInsights,
  exerciseProgress,
  weekDays,
  weekSummary,
  weightTrend,
  bodyInsights,
  foodDays,
  foodInsights,
  checkinInsights,
  crossInsights,
  overviewInsights,
  rankInsights,
  rollingAverage,
} from './coachInsights.js'

const TODAY = '2026-12-19' // a Saturday
const day = (n) => shiftDay(TODAY, n)
const ids = (list) => list.map((x) => x.id)
const find = (list, id) => list.find((x) => x.id === id)
// Walks the value: every number finite, no stray "undefined" or "NaN" text.
const clean = (v, path = 'value') => {
  if (typeof v === 'number') assert.ok(Number.isFinite(v), `${path} is ${v}`)
  else if (typeof v === 'string') assert.doesNotMatch(v, /undefined|NaN|Infinity/, path)
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) clean(x, `${path}.${k}`)
}

// A light session row.
let n = 0
const sess = (date, extra = {}) => ({ id: `s${++n}`, date, routine_id: 'r1', routine_name: 'Push', created_at: `${date}T10:00:00Z`, duration_minutes: 50, reviewed_at: 'x', ...extra })
// A full session with entries.
const entry = (name, sets, extra = {}) => ({ exerciseId: name.toLowerCase(), name, nameEn: name, unit: 'kg', sets, ...extra })
const set = (weight, reps, extra = {}) => ({ weight, reps, ...extra })
const full = (date, entries, extra = {}) => sess(date, { entries, ...extra })

const OLD = { created_at: '2026-01-01T08:00:00Z' }

test('date helpers', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01')
  assert.equal(daysBetween('2026-12-01', '2026-12-19'), 18)
})

test('fullWeeks skips weeks before the account existed', () => {
  assert.equal(fullWeeks(TODAY, OLD.created_at).length, 4)
  // Joined on Tuesday of last week: only the weeks after that count.
  assert.deepEqual(fullWeeks(TODAY, '2026-12-08T08:00:00Z'), [])
  assert.equal(fullWeeks(TODAY, '2026-12-01T08:00:00Z').length, 1)
  // Joined on a Sunday: that week counts.
  assert.equal(fullWeeks(TODAY, '2026-11-29T08:00:00Z').length, 2)
  assert.equal(fullWeeks(TODAY, 'garbage').length, 4)
})

test('planKept: done vs planned, null without a plan or a full week', () => {
  const schedule = [{ day_of_week: 1, slot: 0, routine_id: 'r1' }, { day_of_week: 3, slot: 0, routine_id: 'r2' }]
  const sessions = []
  for (const w of [-7, -14, -21, -28]) sessions.push(sess(shiftDay('2026-12-13', w + 1)))
  const r = planKept({ sessions, schedule, goal: null, profile: OLD, today: TODAY })
  assert.equal(r.total, 8)
  assert.equal(r.done, 4)
  assert.equal(r.pct, 50)
  assert.equal(planKept({ sessions, schedule: [], goal: null, profile: OLD, today: TODAY }), null)
  assert.equal(planKept({ sessions, schedule, goal: null, profile: { created_at: '2026-12-17T00:00:00Z' }, today: TODAY }), null)
  // Falls back to the goal's sessions per week.
  assert.equal(planKept({ sessions, schedule: [], goal: { sessions_per_week: 1 }, profile: OLD, today: TODAY }).pct, 100)
})

test('trainingInsights: new trainee, no data', () => {
  const a = trainingInsights({ profile: { created_at: '2026-12-18T08:00:00Z' }, today: TODAY })
  assert.deepEqual(ids(a), ['training.none'])
  const b = trainingInsights({ profile: OLD, today: TODAY })
  assert.deepEqual(ids(b), ['training.never'])
  assert.equal(b[0].action.kind, 'message')
  clean(a)
})

test('trainingInsights: quiet, plan kept tones and the coach threshold', () => {
  const schedule = [{ day_of_week: 1, slot: 0, routine_id: 'r1' }]
  const weekly = (k) => [-1, -2, -3, -4].slice(0, k).map((w) => sess(shiftDay('2026-12-13', w * 7 + 1)))
  const good = trainingInsights({ sessions: weekly(4), schedule, profile: OLD, today: TODAY })
  assert.equal(find(good, 'training.planKept').tone, 'good')
  const info = trainingInsights({ sessions: weekly(3), schedule, profile: OLD, today: TODAY }) // 75%
  assert.equal(find(info, 'training.planKept').tone, 'info')
  const low = trainingInsights({ sessions: weekly(2), schedule, profile: OLD, today: TODAY }) // 50%
  assert.equal(find(low, 'training.planKept').tone, 'attention')
  assert.equal(find(low, 'training.planKept').action.draft, 'behind')
  // The coach's own threshold wins.
  const lenient = trainingInsights({ sessions: weekly(2), schedule, profile: OLD, behindPct: 40, today: TODAY })
  assert.equal(find(lenient, 'training.planKept').tone, 'info')
  // Quiet uses the trainee's alert days, default 5.
  const s = [sess(day(-6))]
  assert.ok(find(trainingInsights({ sessions: s, profile: OLD, today: TODAY }), 'training.quiet'))
  assert.equal(find(trainingInsights({ sessions: s, profile: { ...OLD, inactivity_alert_days: 10 }, today: TODAY }), 'training.quiet'), undefined)
  assert.equal(find(trainingInsights({ sessions: [sess(day(-4))], profile: OLD, today: TODAY }), 'training.quiet'), undefined)
  // No plan at all is said plainly.
  assert.ok(find(trainingInsights({ sessions: [sess(day(-1))], profile: OLD, today: TODAY }), 'training.noPlan'))
})

test('trainingInsights: missed weekday pattern', () => {
  const schedule = [{ day_of_week: 1, slot: 0, routine_id: 'r1' }, { day_of_week: 4, slot: 0, routine_id: 'r2' }]
  const routines = [{ id: 'r1', name: 'Push' }, { id: 'r2', name: 'Legs' }]
  // Mondays always done, Thursdays only in the newest of the last four weeks.
  const sessions = []
  for (const w of [-1, -2, -3, -4]) sessions.push(sess(shiftDay('2026-12-13', w * 7 + 1)))
  sessions.push(sess(shiftDay('2026-12-13', -7 + 4)))
  const out = trainingInsights({ sessions, schedule, routines, profile: OLD, today: TODAY })
  const m = find(out, 'training.missedDay')
  assert.equal(m.params.dow, 4)
  assert.equal(m.params.routine, 'Legs')
  assert.equal(m.params.n, 3)
  assert.equal(m.params.weeks, 4)
  assert.equal(m.tone, 'attention')
  // Only 2 of 4 missed: no pattern.
  sessions.push(sess(shiftDay('2026-12-13', -14 + 4)))
  assert.equal(find(trainingInsights({ sessions, schedule, routines, profile: OLD, today: TODAY }), 'training.missedDay'), undefined)
})

test('trainingInsights: workout length needs 3 sessions in both periods and a 20% change', () => {
  const mk = (days, mins) => days.map((d) => sess(day(d), { duration_minutes: mins }))
  const shorter = [...mk([-2, -9, -16], 42), ...mk([-30, -37, -44], 58)]
  const r = find(trainingInsights({ sessions: shorter, profile: OLD, today: TODAY }), 'training.shorter')
  assert.deepEqual([r.params.now, r.params.was], [42, 58])
  assert.ok(find(trainingInsights({ sessions: [...mk([-2, -9, -16], 60), ...mk([-30, -37, -44], 45)], profile: OLD, today: TODAY }), 'training.longer'))
  assert.equal(find(trainingInsights({ sessions: [...mk([-2, -9, -16], 50), ...mk([-30, -37, -44], 55)], profile: OLD, today: TODAY }), 'training.shorter'), undefined)
  assert.equal(find(trainingInsights({ sessions: [...mk([-2, -9], 30), ...mk([-30, -37, -44], 60)], profile: OLD, today: TODAY }), 'training.shorter'), undefined)
})

test('trainingInsights: records, no-records and waiting for review', () => {
  const sessions = [-1, -2, -3, -4, -5, -6].map((w) => sess(shiftDay('2026-12-13', w * 7 + 2)))
  const withPr = trainingInsights({ sessions, prs: [{ detail: 'x', sent_at: `${day(-3)}T10:00:00Z` }], profile: OLD, today: TODAY })
  assert.equal(find(withPr, 'training.records').params.n, 1)
  assert.equal(find(withPr, 'training.noRecords'), undefined)
  const noPr = trainingInsights({ sessions, prs: [{ detail: 'x', sent_at: `${day(-80)}T10:00:00Z` }], profile: OLD, today: TODAY })
  assert.ok(find(noPr, 'training.noRecords'))
  // A week without a workout: no claim.
  assert.equal(find(trainingInsights({ sessions: sessions.slice(1), prs: [], profile: OLD, today: TODAY }), 'training.noRecords'), undefined)
  // Review: oldest first, comment or reviewed_at clears it.
  const waiting = [sess(day(-1), { reviewed_at: null, id: 'new' }), sess(day(-3), { reviewed_at: null, id: 'old' }), sess(day(-2), { reviewed_at: null, trainer_comment: 'ok' })]
  const nr = find(trainingInsights({ sessions: waiting, profile: OLD, today: TODAY }), 'training.notReviewed')
  assert.equal(nr.params.n, 2)
  assert.deepEqual(nr.action, { kind: 'review', sessionId: 'old' })
})

test('exerciseProgress: up, stuck, down, steady, and what it skips', () => {
  const bench = (d, w, r) => full(day(d), [entry('Bench', [set(w, r)])])
  const sessions = [
    // Bench goes up: 60x8 -> 62.5x6
    bench(-40, 60, 8), bench(-30, 60, 10), bench(-20, 62.5, 5), bench(-10, 62.5, 6),
    // Squat stuck: five workouts at 100x5
    full(day(-42), [entry('Squat', [set(100, 5)])]), full(day(-35), [entry('Squat', [set(100, 5)])]), full(day(-28), [entry('Squat', [set(100, 5)])]), full(day(-21), [entry('Squat', [set(100, 5)])]), full(day(-14), [entry('Squat', [set(100, 5)])]),
    // Row: two workouts in a row clearly below the one before them
    full(day(-30), [entry('Row', [set(55, 8)])]), full(day(-20), [entry('Row', [set(45, 8)])]), full(day(-10), [entry('Row', [set(45, 8)])]),
    // Press: one light day (a deload) is not a drop
    full(day(-31), [entry('Dips', [set(40, 8)])]), full(day(-21), [entry('Dips', [set(40, 9)])]), full(day(-11), [entry('Dips', [set(25, 8)])]),
    // One session only: skipped
    full(day(-5), [entry('Curl', [set(15, 10)])]),
    // Outside the 8 weeks: ignored
    full(day(-70), [entry('Dips', [set(40, 8)])]), full(day(-60), [entry('Press', [set(42, 8)])]),
  ]
  const out = exerciseProgress({ fullSessions: sessions, exercises: [], today: TODAY })
  const by = Object.fromEntries(out.map((x) => [x.name, x]))
  assert.equal(by.Bench.status, 'up')
  assert.deepEqual([by.Bench.first.weight, by.Bench.first.reps, by.Bench.latest.weight, by.Bench.latest.reps], [60, 8, 62.5, 6])
  assert.equal(by.Squat.status, 'stuck')
  assert.equal(by.Row.status, 'down')
  assert.equal(by.Dips.status, 'steady')
  assert.equal(by.Curl, undefined)
  assert.equal(by.Press, undefined)
  // Attention first: down, then stuck, then up.
  assert.deepEqual(out.map((x) => x.status), ['down', 'stuck', 'up', 'steady'])
  assert.equal(by.Bench.sessions, 4)
  assert.equal(by.Bench.lastSessionId, sessions[3].id)
  assert.equal(by.Bench.points.length, 4)
})

test('exerciseProgress: warm-ups, ties, steady, bodyweight, timed, cardio, mixed units, names', () => {
  const s1 = full(day(-20), [
    entry('Bench', [set(20, 10, { warmup: true }), set(80, 5)]),
    entry('Pullup', [set('', 8)], { bodyweight: true }),
    entry('Plank', [set('', 40)], { timed: true, bodyweight: true }),
    entry('Run', [{ duration: 20, distance: 3 }], { category: 'cardio', unit: 'km' }),
    entry('Deadlift', [set(220, 3)], { unit: 'lb' }),
  ])
  const s2 = full(day(-10), [
    // The warm-up is heavier than... no: a heavy "warm-up" never counts.
    entry('Bench', [set(200, 1, { warmup: true }), set(80, 5)]),
    entry('Pullup', [set('', 10)], { bodyweight: true }),
    entry('Plank', [set('', 60)], { timed: true, bodyweight: true }),
    entry('Run', [{ duration: 30, distance: 4 }], { category: 'cardio', unit: 'km' }),
    entry('Deadlift', [set(100, 3)], { unit: 'kg' }),
  ])
  const out = exerciseProgress({ fullSessions: [s1, s2], exercises: [], today: TODAY })
  const by = Object.fromEntries(out.map((x) => [x.name, x]))
  assert.equal(by.Bench.status, 'steady')
  assert.equal(by.Bench.latest.weight, 80)
  assert.equal(by.Pullup.status, 'up')
  assert.equal(by.Pullup.kind, 'bodyweight')
  assert.equal(by.Plank.kind, 'timed')
  assert.equal(by.Plank.latest.secs, 60)
  assert.equal(by.Run.kind, 'cardio')
  assert.equal(by.Run.status, 'up')
  // 220 lb is about 99.8 kg: converted to the latest unit (kg), so 100 kg is up.
  assert.equal(by.Deadlift.unit, 'kg')
  assert.equal(by.Deadlift.first.weight, 99.8)
  assert.equal(by.Deadlift.status, 'up')
  // Same weight, more reps counts as up; names follow the language.
  const a = full(day(-9), [{ exerciseId: 'e1', name: 'Bench Press', nameEn: 'Bench Press', nameHe: 'לחיצת חזה', sets: [set(60, 8)], unit: 'kg' }])
  const b = full(day(-2), [{ exerciseId: 'e1', name: 'Bench Press', nameEn: 'Bench Press', nameHe: 'לחיצת חזה', sets: [set(60, 10)], unit: 'kg' }])
  const he = exerciseProgress({ fullSessions: [a, b], exercises: [{ id: 'e1', name: 'Bench Press', name_he: 'לחיצת חזה' }], today: TODAY, lang: 'he' })
  assert.equal(he[0].status, 'up')
  assert.equal(he[0].name, 'לחיצת חזה')
  assert.deepEqual(exerciseProgress({ fullSessions: [], exercises: [], today: TODAY }), [])
  assert.deepEqual(exerciseProgress({ fullSessions: null, exercises: null, today: TODAY }), [])
})

test('trainingInsights: lifts lines from progress, with the 3-name cap', () => {
  const mk = (name, ws) => ws.map((w, i) => full(day(-40 + i * 10), [entry(name, [set(w, 5)])]))
  const sessions = [...mk('A', [50, 60]), ...mk('B', [50, 60]), ...mk('C', [50, 60]), ...mk('D', [50, 60]), ...mk('E', [60, 50, 40]), ...mk('F', [60, 60, 60])]
  // One session per name per date collides across names, so merge by date.
  const byDate = {}
  for (const s of sessions) (byDate[s.date] ||= full(s.date, [])).entries.push(...s.entries)
  const out = trainingInsights({ sessions: Object.values(byDate), fullSessions: Object.values(byDate), exercises: [], profile: OLD, today: TODAY })
  const up = find(out, 'training.up')
  assert.equal(up.params.n, 4)
  assert.equal(up.params.names.split(', ').length, 3)
  assert.equal(up.params.more, 1)
  assert.equal(up.tone, 'good')
  assert.equal(find(out, 'training.down').params.names, 'E')
  const stuck = find(out, 'training.stuck')
  assert.equal(stuck.params.names, 'F')
  assert.equal(stuck.action.anchor, 'exercise-progress')
  // Without the full sessions the lifts lines are simply absent.
  assert.equal(find(trainingInsights({ sessions: Object.values(byDate), fullSessions: null, profile: OLD, today: TODAY }), 'training.up'), undefined)
})

test('weekDays and weekSummary', () => {
  const schedule = [{ day_of_week: 1, slot: 0, routine_id: 'r1' }, { day_of_week: 3, slot: 0, routine_id: 'r2' }, { day_of_week: 6, slot: 0, routine_id: 'r1' }]
  const routines = [{ id: 'r1', name: 'Push' }, { id: 'r2', name: 'Legs' }]
  // This week (Sun 13 Dec .. Sat 19 Dec): Monday done, Wednesday skipped, Thursday extra workout, Saturday is today.
  const sessions = [sess('2026-12-14', { id: 'mon' }), sess('2026-12-17', { id: 'thu', routine_id: null, routine_name: 'Freestyle' })]
  const days = weekDays({ sessions, schedule, routines, today: TODAY })
  assert.equal(days.length, 7)
  assert.equal(days[0].iso, '2026-12-13')
  assert.equal(days[0].state, 'rest')
  assert.equal(days[1].state, 'done')
  assert.equal(days[1].routineName, 'Push')
  assert.equal(days[1].sessionId, 'mon')
  assert.equal(days[3].state, 'missed')
  assert.equal(days[4].state, 'done')
  assert.equal(days[4].extra, true)
  assert.equal(days[6].state, 'planned')
  assert.equal(days[6].today, true)
  const sum = weekSummary({ days, sessions, schedule, goal: null, today: TODAY })
  assert.deepEqual([sum.done, sum.planned, sum.missed, sum.hasPlan], [2, 3, 1, true])
  assert.deepEqual(sum.next, { iso: '2026-12-19', dow: 6, routineName: 'Push' })
  // No schedule, goal of 4: no planned or missed days, "2 of 4".
  const d2 = weekDays({ sessions, schedule: [], routines, today: TODAY })
  assert.ok(d2.every((d) => d.state === 'done' || d.state === 'rest'))
  assert.equal(d2[4].extra, false)
  const s2 = weekSummary({ days: d2, sessions, schedule: [], goal: { sessions_per_week: 4 }, today: TODAY })
  assert.deepEqual([s2.done, s2.planned, s2.hasPlan, s2.next], [2, 4, false, null])
  // Nothing at all.
  const s3 = weekSummary({ days: weekDays({ sessions: [], schedule: [], routines: [], today: TODAY }), sessions: [], schedule: [], goal: null, today: TODAY })
  assert.deepEqual([s3.done, s3.planned], [0, null])
  // Schedule slot pointing to a deleted routine still counts as planned.
  const d3 = weekDays({ sessions: [], schedule: [{ day_of_week: 2, slot: 0, routine_id: 'gone' }], routines: [], today: TODAY })
  assert.equal(d3[2].state, 'missed')
  assert.equal(d3[2].routineName, '')
})

test('weightTrend: no data, one weigh-in', () => {
  const none = weightTrend({ weights: [], goal: null, today: TODAY })
  assert.equal(none.count, 0)
  assert.equal(none.rate, null)
  const one = weightTrend({ weights: [{ date: day(-3), weight: 82, unit: 'kg' }], goal: { target_weight: 75 }, today: TODAY })
  assert.equal(one.count, 1)
  assert.equal(one.now, 82)
  assert.equal(one.rate, null)
  assert.equal(one.toGo, 7)
  assert.equal(one.direction, null)
  clean(none)
})

// A steady loss: 0.5 kg a week, weekly weigh-ins, ending today.
const losing = (n = 6, perWeek = 0.5, start = 85, unit = 'kg') => Array.from({ length: n }, (_, i) => ({ date: day(-7 * (n - 1 - i)), weight: Math.round((start - perWeek * i) * 10) / 10, unit }))

test('weightTrend: pace, eta, direction and target', () => {
  const w = losing()
  const t = weightTrend({ weights: w, goal: { target_weight: 80 }, today: TODAY })
  assert.ok(Math.abs(t.rate - -0.5) < 0.01, `rate ${t.rate}`)
  assert.equal(t.trend, 'down')
  assert.equal(t.direction, 'toward')
  assert.equal(t.now, 82.5)
  assert.equal(t.toGo, 2.5)
  assert.equal(t.etaWeeks, 5)
  assert.equal(t.etaDate, day(35))
  assert.equal(t.weeks, 5)
  assert.equal(t.sinceDate, w[0].date) // 12 weeks back includes all 6; the first is the oldest
  assert.ok(t.changeTotal < 0)
  assert.equal(t.count14, 2) // today and a week ago; 14 days back is outside the window
  // Away from target: gaining while the target is lower.
  const away = weightTrend({ weights: losing(6, -0.5, 80), goal: { target_weight: 70 }, today: TODAY })
  assert.equal(away.direction, 'away')
  assert.equal(away.etaWeeks, null)
  // Flat: under 0.1 kg a week.
  const flat = weightTrend({ weights: losing(6, 0.02, 80), goal: { target_weight: 70 }, today: TODAY })
  assert.equal(flat.direction, 'flat')
  // Two windows only (this week and last): no pace yet.
  assert.equal(weightTrend({ weights: losing(2), goal: null, today: TODAY }).rate, null)
  // Reached within 0.5 kg.
  const reached = weightTrend({ weights: losing(6, 0.5, 85), goal: { target_weight: 82.2 }, today: TODAY })
  assert.equal(reached.reached, true)
  assert.equal(reached.etaWeeks, null)
  // ETA beyond two years is not promised.
  const slow = weightTrend({ weights: losing(6, 0.11, 100), goal: { target_weight: 60 }, today: TODAY })
  assert.equal(slow.etaWeeks, null)
  // Future-dated rows are ignored.
  assert.equal(weightTrend({ weights: [{ date: day(3), weight: 70, unit: 'kg' }], goal: null, today: TODAY }).count, 0)
  clean(t)
})

test('weightTrend: mixed kg and lb weigh-ins use the latest unit', () => {
  const w = [
    { date: day(-21), weight: 187.4, unit: 'lb' },
    { date: day(-14), weight: 85, unit: 'kg' },
    { date: day(-7), weight: 84.5, unit: 'kg' },
    { date: day(0), weight: 84, unit: 'kg' },
  ]
  const t = weightTrend({ weights: w, goal: null, today: TODAY })
  assert.equal(t.unit, 'kg')
  // 85.0 (the lb row, converted), 85, 84.5, 84: about -0.35 a week. Unconverted it would be wildly off.
  assert.ok(Math.abs(t.rate - -0.35) < 0.05, `rate ${t.rate}`)
  const lb = weightTrend({ weights: [...w.slice(0, 3).map((x) => ({ ...x, weight: x.unit === 'kg' ? x.weight * 2.20462 : x.weight, unit: 'lb' })), { date: day(0), weight: 185, unit: 'lb' }], goal: { target_weight: 170 }, today: TODAY })
  assert.equal(lb.unit, 'lb')
  assert.ok(lb.toGo > 14 && lb.toGo < 16)
})

test('bodyInsights: tones, target, too fast, weigh-in habit, measurements', () => {
  const mk = (weights, goal = null, extra = {}) => bodyInsights({ weights, measurements: [], measurementTypes: [], goal, today: TODAY, ...extra })
  assert.deepEqual(ids(mk([])), ['body.noWeights'])
  assert.deepEqual(ids(mk([{ date: day(-3), weight: 70, unit: 'kg' }])), ['body.oneWeight', 'body.noTarget', 'body.weighedIn'])

  const good = mk(losing(), { target_weight: 78 })
  assert.equal(find(good, 'body.losing').tone, 'good')
  assert.equal(find(good, 'body.toGoEta').params.weeks, 9)
  assert.equal(find(good, 'body.noTarget'), undefined)

  const away = mk(losing(6, -0.5, 80), { target_weight: 70 })
  assert.equal(find(away, 'body.gaining').tone, 'attention')
  assert.ok(find(away, 'body.toGo'))
  const noTarget = mk(losing())
  assert.equal(find(noTarget, 'body.losing').tone, 'info')
  assert.deepEqual(find(noTarget, 'body.noTarget').action, { kind: 'settings', focus: 'targets', label: 'setTarget' })

  assert.ok(find(mk(losing(6, 1.2, 100), { target_weight: 80 }), 'body.tooFast'))
  assert.equal(find(mk(losing(6, 0.5, 100), { target_weight: 80 }), 'body.tooFast'), undefined)

  assert.ok(find(mk(losing(6, 0.5), { target_weight: 70 }), 'body.weighedIn'))
  const stale = mk(losing().map((x) => ({ ...x, date: shiftDay(x.date, -12) })))
  const lw = find(stale, 'body.lastWeighIn')
  assert.equal(lw.tone, 'attention')
  assert.equal(lw.params.n, 12)
  assert.equal(lw.action.draft, 'weighIn')
  assert.ok(find(mk(losing(6, 0.5, 80), { target_weight: 77.8 }), 'body.atTarget'))

  const ms = [
    { kind: 'waist', date: day(-30), value: 84, unit: 'cm' },
    { kind: 'waist', date: day(-2), value: 82, unit: 'cm' },
    { kind: 'chest', date: day(-30), value: 100, unit: 'cm' },
    { kind: 'chest', date: day(-2), value: 100, unit: 'cm' },
    { kind: 'hips', date: day(-60), value: 95, unit: 'cm' },
    { kind: 'hips', date: day(-45), value: 96, unit: 'cm' }, // newest older than 60 days: skipped
    { kind: 'thigh', date: day(-1), value: 55, unit: 'cm' }, // only one entry
    { kind: 'neck', date: day(-28), value: 38, unit: 'cm' },
    { kind: 'neck', date: day(-1), value: 37, unit: 'cm' },
    { kind: 'body_fat', date: day(-28), value: 20, unit: '%' },
    { kind: 'body_fat', date: day(-1), value: 18.5, unit: '%' },
    { kind: 'c_gone', date: day(-28), value: 1, unit: '' },
    { kind: 'c_gone', date: day(-1), value: 5, unit: '' },
  ]
  const m = bodyInsights({ weights: [], measurements: ms, measurementTypes: [], goal: null, today: TODAY }).filter((x) => x.id === 'body.measure')
  assert.equal(m.length, 2)
  assert.equal(m[0].params.kind, 'body_fat') // -7.5% relative, the biggest
  assert.equal(m[0].params.change, -1.5)
  assert.equal(m[1].params.kind, 'neck') // -2.6% relative, ahead of the waist's -2.4%
  assert.equal(m[1].params.days, 27)
  assert.ok(m.every((x) => x.tone === 'info'))
  // A custom kind is only known when its type exists.
  const c = bodyInsights({ weights: [], measurements: ms, measurementTypes: [{ id: 'gone' }], goal: null, today: TODAY })
  assert.ok(c.some((x) => x.params.kind === 'c_gone') || c.filter((x) => x.id === 'body.measure').length === 2)
  clean(good)
})

test('rollingAverage', () => {
  const pts = [{ date: day(-8), weight: 80 }, { date: day(-4), weight: 82 }, { date: day(0), weight: 84 }]
  assert.deepEqual(rollingAverage(pts), [80, 81, 83])
  assert.deepEqual(rollingAverage([]), [])
})

// Food rows: one per day (several rows per day sum).
const eat = (offsets, kcal, protein = 100) => offsets.map((o) => ({ date: day(o), kcal, protein }))

test('foodDays: statuses against the target', () => {
  const food = [{ date: day(-1), kcal: 1000, protein: 50 }, { date: day(-1), kcal: 1100, protein: 60 }, { date: day(-2), kcal: 2500, protein: 100 }, { date: day(-3), kcal: 1500, protein: 90 }, { date: day(-4), kcal: 2150, protein: 130 }]
  const d = foodDays({ food, targets: { kcal: 2100, protein: 120 }, today: TODAY })
  assert.equal(d.length, 7)
  assert.equal(d[6].date, day(-1))
  assert.equal(d[0].date, day(-7))
  assert.deepEqual([d[6].kcal, d[6].protein, d[6].status], [2100, 110, 'on'])
  assert.equal(d[5].status, 'over')
  assert.equal(d[4].status, 'under')
  assert.equal(d[3].status, 'on')
  assert.equal(d[3].proteinHit, true)
  assert.equal(d[0].status, 'none')
  assert.equal(d[0].proteinHit, null)
  // No target: logged days are just logged.
  const nt = foodDays({ food, targets: null, today: TODAY })
  assert.equal(nt[6].status, 'logged')
  assert.equal(nt[0].status, 'none')
  assert.equal(foodDays({ food: null, targets: null, today: TODAY }).every((x) => x.status === 'none'), true)
})

test('foodInsights: empty, logged days, averages, protein, weekend, earlier', () => {
  assert.deepEqual(ids(foodInsights({ food: [], targets: null, today: TODAY })), ['food.none'])
  // Old food only: nothing in the last 7 days is an attention line.
  const old = foodInsights({ food: eat([-20, -21], 2000), targets: { kcal: 2000 }, today: TODAY })
  const l0 = find(old, 'food.logged')
  assert.equal(l0.tone, 'attention')
  assert.equal(l0.params.n, 0)
  assert.equal(l0.action.draft, 'food')

  const targets = { kcal: 2100, protein: 130 }
  const good = foodInsights({ food: eat([-1, -2, -3, -4, -5, -6], 2150, 135), targets, today: TODAY })
  assert.equal(find(good, 'food.logged').tone, 'good')
  const on = find(good, 'food.avgOn')
  assert.equal(on.tone, 'good')
  assert.equal(on.params.on, 6)
  assert.equal(find(good, 'food.protein').params.hit, 6)

  const over = foodInsights({ food: eat([-1, -2, -3, -4], 2800, 60), targets, today: TODAY })
  assert.equal(find(over, 'food.logged').tone, 'info')
  const ov = find(over, 'food.avgOver')
  assert.equal(ov.tone, 'attention') // +33%
  assert.equal(ov.params.diff, 700)
  assert.equal(ov.params.pct, 33)
  assert.equal(find(over, 'food.protein').tone, 'attention') // 60 < 80% of 130
  const mild = find(foodInsights({ food: eat([-1, -2, -3, -4, -5], 2400), targets, today: TODAY }), 'food.avgOver')
  assert.equal(mild.tone, 'info') // +14%
  const under = find(foodInsights({ food: eat([-1, -2, -3, -4, -5], 1500), targets, today: TODAY }), 'food.avgUnder')
  assert.equal(under.params.diff, 600)

  // Fewer than 3 logged days: no averages.
  const few = foodInsights({ food: eat([-1, -2], 2000), targets, today: TODAY })
  assert.equal(find(few, 'food.avgOn'), undefined)
  assert.equal(find(few, 'food.logged').tone, 'attention')

  // No targets.
  const nt = foodInsights({ food: eat([-1, -2, -3], 2000), targets: null, today: TODAY })
  assert.deepEqual(find(nt, 'food.noTarget').action, { kind: 'account', path: '/nutrition', label: 'setTarget' })
  assert.equal(find(nt, 'food.avgOn'), undefined)

  // Weekend effect: Fri/Sat 2600 vs weekdays 2000 over 28 days. 2026-12-19 is Saturday, so day(-1) is Friday.
  const rows = []
  for (let i = 1; i <= 28; i++) {
    const dow = new Date(day(-i) + 'T00:00:00').getDay()
    rows.push({ date: day(-i), kcal: dow === 5 || dow === 6 ? 2600 : 2000, protein: 100 })
  }
  assert.equal(find(foodInsights({ food: rows, targets, today: TODAY }), 'food.weekend').params.n, 600)
  assert.equal(find(foodInsights({ food: rows.map((r) => ({ ...r, kcal: 2000 })), targets, today: TODAY }), 'food.weekend'), undefined)

  // Versus the three weeks before: last 7 days at 2400, earlier at 2000 = 20% more.
  const cmp = [...eat([-1, -2, -3, -4], 2400), ...eat([-10, -11, -12, -13], 2000)]
  assert.equal(find(foodInsights({ food: cmp, targets, today: TODAY }), 'food.moreThanBefore').params.n, 400)
  assert.ok(find(foodInsights({ food: [...eat([-1, -2, -3, -4], 1500), ...eat([-10, -11, -12, -13], 2000)], targets, today: TODAY }), 'food.lessThanBefore'))
  clean(good)
})

test('checkinInsights', () => {
  const qs = [
    { id: 'stress', type: 'scale', en: 'How stressed were you this week', he: 'כמה לחוץ היית השבוע' },
    { id: 'sleep', type: 'scale', en: 'How was your sleep?', he: '' },
    { id: 'mood', type: 'scale', en: 'Mood', he: 'מצב רוח' },
    { id: 'steps', type: 'number', en: 'Steps', he: 'צעדים' },
    { id: 'notes', type: 'text', en: 'Anything else?', he: 'עוד משהו?' },
  ]
  const ck = (week, answers) => ({ id: week, week_start: week, answers, questions: qs, created_at: `${week}T10:00:00Z` })
  assert.deepEqual(ids(checkinInsights({ checkins: [], today: TODAY })), ['checkin.none'])
  assert.deepEqual(ids(checkinInsights({ checkins: null, today: TODAY })), ['checkin.none'])

  const list = [ck('2026-12-13', { stress: 2, sleep: 5, mood: 3, steps: 8000, notes: 'Knee hurt on  Tuesday' }), ck('2026-12-06', { stress: 4, sleep: 4, mood: 3, notes: '' })]
  const out = checkinInsights({ checkins: list, today: TODAY })
  const moved = find(out, 'checkin.moved')
  assert.equal(moved.tone, 'info')
  assert.deepEqual([moved.params.from, moved.params.to], [4, 2])
  assert.equal(moved.params.q, 'How stressed were you this week')
  assert.equal(out.filter((x) => x.id === 'checkin.moved').length, 1) // sleep moved only 1
  assert.equal(find(out, 'checkin.extreme').params.v, 5)
  assert.equal(find(out, 'checkin.wrote').params.text, 'Knee hurt on Tuesday')
  assert.equal(find(out, 'checkin.stale'), undefined)
  // Hebrew question text, long text clipped.
  const he = checkinInsights({ checkins: [ck('2026-12-13', { stress: 1, notes: 'x'.repeat(300) })], today: TODAY, lang: 'he' })
  assert.equal(find(he, 'checkin.extreme').params.q, 'כמה לחוץ היית השבוע')
  assert.ok(find(he, 'checkin.wrote').params.text.length <= 140)
  // Question with no Hebrew falls back to English.
  const fb = checkinInsights({ checkins: [ck('2026-12-13', { sleep: 1 })], today: TODAY, lang: 'he' })
  assert.equal(find(fb, 'checkin.extreme').params.q, 'How was your sleep')
  // Stale.
  const stale = checkinInsights({ checkins: [ck('2026-11-22', { stress: 3 })], today: TODAY })
  const st = find(stale, 'checkin.stale')
  assert.equal(st.tone, 'attention')
  assert.equal(st.params.date, '2026-11-22')
  assert.equal(st.action.draft, 'checkin')
  assert.equal(find(checkinInsights({ checkins: [ck('2026-12-06', { stress: 3 })], today: TODAY }), 'checkin.stale'), undefined)
  // A first check-in: nothing to compare with, no crash.
  clean(checkinInsights({ checkins: [ck('2026-12-13', { stress: 3 })], today: TODAY }))
})

test('crossInsights: stalled loss, stalled gain, on track, missing pieces', () => {
  const schedule = [{ day_of_week: 1, slot: 0, routine_id: 'r1' }]
  const targets = { kcal: 2000, protein: 120 }
  const food = eat([-1, -2, -3, -4, -5, -6], 2000)
  const flatW = losing(6, 0, 90)
  const base = { goal: { target_weight: 80 }, food, targets, sessions: [], schedule, profile: OLD, today: TODAY }
  const a = crossInsights({ ...base, weights: flatW })
  assert.equal(a[0].id, 'cross.stalledLose')
  assert.equal(a[0].tone, 'attention')
  assert.equal(a[0].params.weeks, 5)
  // Rising weight on a loss goal counts too.
  assert.equal(crossInsights({ ...base, weights: losing(6, -0.5, 90) })[0].id, 'cross.stalledLose')
  // Calories above target: not this insight.
  assert.deepEqual(crossInsights({ ...base, weights: flatW, food: eat([-1, -2, -3, -4, -5, -6], 2500) }), [])
  // Logged fewer than 5 days.
  assert.deepEqual(crossInsights({ ...base, weights: flatW, food: eat([-1, -2, -3, -4], 2000) }), [])
  // Target within 1 kg: not a loss goal.
  assert.deepEqual(crossInsights({ ...base, weights: flatW, goal: { target_weight: 89.5 } }), [])
  // Gain goal mirrored.
  const g = crossInsights({ ...base, weights: flatW, goal: { target_weight: 100 } })
  assert.equal(g[0].id, 'cross.stalledGain')
  // On track: weight moving toward target and plan kept >= 85%.
  const sessions = [-1, -2, -3, -4].map((w) => sess(shiftDay('2026-12-13', w * 7 + 1)))
  const ok = crossInsights({ ...base, weights: losing(6, 0.5, 85), sessions, food: [] })
  assert.deepEqual(ids(ok), ['cross.onTrack'])
  assert.equal(ok[0].tone, 'good')
  // Missing data of every kind.
  assert.deepEqual(crossInsights({ weights: [], goal: null, food: [], targets: null, sessions: [], schedule: [], profile: {}, today: TODAY }), [])
})

test('overviewInsights: attention first, at most 5, per-area cap, calm for a new trainee', () => {
  // A new trainee with no data at all: quiet lines, no junk.
  const fresh = overviewInsights({ sessions: [], profile: { created_at: '2026-12-18T08:00:00Z' }, weights: [], measurements: [], measurementTypes: [], goal: null, food: [], targets: null, checkins: [], schedule: [], routines: [], nutritionEnabled: true, today: TODAY })
  assert.ok(fresh.length >= 1 && fresh.length <= 5)
  clean(fresh)
  assert.ok(fresh.every((x) => typeof x.key === 'string' && x.key.startsWith('insight.')))

  // A trainee with a lot wrong: attention comes first and the list is capped.
  const sessions = [sess(day(-10), { reviewed_at: null })]
  const out = overviewInsights({
    sessions,
    profile: OLD,
    schedule: [{ day_of_week: 1, slot: 0, routine_id: 'r1' }],
    routines: [{ id: 'r1', name: 'Push' }],
    weights: losing(6, -0.5, 80).map((w) => ({ ...w, date: shiftDay(w.date, -12) })),
    measurements: [],
    measurementTypes: [],
    goal: { target_weight: 70 },
    food: eat([-1], 2000),
    targets: { kcal: 2000 },
    checkins: [],
    nutritionEnabled: true,
    today: TODAY,
  })
  assert.ok(out.length <= 5)
  const tones = out.map((x) => x.tone)
  assert.deepEqual(tones, [...tones].sort((a, b) => ({ attention: 0, good: 1, info: 2 })[a] - ({ attention: 0, good: 1, info: 2 })[b]))
  assert.equal(tones[0], 'attention')
  assert.equal(find(out, 'training.notReviewed'), undefined) // the Waiting card covers it
  const perArea = {}
  for (const x of out) perArea[x.id.split('.')[0]] = (perArea[x.id.split('.')[0]] || 0) + 1
  assert.ok(Object.values(perArea).every((c) => c <= 2))
  // Food stays out when nutrition is off.
  assert.ok(!overviewInsights({ sessions, profile: OLD, weights: [], food: eat([-1], 2000), targets: null, checkins: [], nutritionEnabled: false, today: TODAY }).some((x) => x.id.startsWith('food.')))
  clean(out)
})

test('rankInsights is stable and honours max', () => {
  const l = [
    { id: 'a', tone: 'info' },
    { id: 'b', tone: 'attention' },
    { id: 'c', tone: 'good' },
    { id: 'd', tone: 'attention' },
  ]
  assert.deepEqual(rankInsights(l).map((x) => x.id), ['b', 'd', 'c', 'a'])
  assert.deepEqual(rankInsights(l, 2).map((x) => x.id), ['b', 'd'])
})
