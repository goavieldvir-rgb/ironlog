// Sane limits for the numbers typed into a set, so a slip of the finger (a
// minus sign, an extra zero) is caught instead of saved: weight 0 to 1000
// (kg or lb), strength reps 1 to 999, timed holds up to 3600 seconds, cardio
// up to 1440 minutes and 1000 km or mi, RPE 1 to 10 (heart-rate zone 1 to 5),
// RIR 0 to 10. A number outside its range is never changed for the person:
// the box is marked and the workout can't be ticked or saved until it's fixed.

export const LIMITS = { weight: 1000, reps: 999, seconds: 3600, duration: 1440, distance: 1000 }

const has = (v) => v !== '' && v != null

// [min, max] for one field of a set, or null when the field has no limits.
export function rangeFor(entry, key) {
  if (entry?.category === 'cardio') {
    if (key === 'duration') return [0, LIMITS.duration]
    if (key === 'intensity') return [1, entry.intensityType === 'hr_zone' ? 5 : 10]
    if (key === 'distance') return [0, LIMITS.distance]
    return null
  }
  if (key === 'weight') return [0, LIMITS.weight]
  if (key === 'reps') return entry?.timed ? [1, LIMITS.seconds] : [1, LIMITS.reps]
  if (key === 'rir') return [0, 10]
  return null
}

// True when something was typed in the field and it is outside its range.
export function outOfRange(entry, key, value) {
  if (!has(value)) return false
  const range = rangeFor(entry, key)
  if (!range) return false
  const n = Number(value)
  return !Number.isFinite(n) || n < range[0] || n > range[1]
}

const FIELDS = { cardio: ['duration', 'intensity', 'distance'], strength: ['weight', 'reps', 'rir'] }

// The first field of a set that is outside its range, or null.
export function setProblem(entry, set) {
  const keys = entry?.category === 'cardio' ? FIELDS.cardio : FIELDS.strength
  return keys.find((key) => outOfRange(entry, key, set?.[key])) || null
}

// Where the first out-of-range set of a workout is, or null. Used before a
// save, so nothing outside the limits is stored. `only(entry, set)` narrows
// it to the sets that matter (the ones that will be saved).
export function findOutOfRange(entries, only) {
  for (let i = 0; i < (entries || []).length; i++) {
    const sets = entries[i].sets || []
    for (let j = 0; j < sets.length; j++) {
      if (only && !only(entries[i], sets[j])) continue
      const key = setProblem(entries[i], sets[j])
      if (key) return { entryIndex: i, setIndex: j, key }
    }
  }
  return null
}
