// Moving an exercise to a new place in the workout.
//
// A superset is stored as a `supersetWithNext` flag on each exercise that is
// linked to the one after it. Moving an exercise by just shuffling the array
// would carry that flag along and link it to whatever happens to follow it in
// the new spot (or leave its old partner linked to a stranger). So the groups
// are worked out first, the exercise is moved, and the flags are written
// again from the groups:
//   - dropped between two exercises of one superset, it joins that superset;
//   - moved around inside (or right at the edge of) its own superset, it
//     stays in it, so the order within a superset can be changed;
//   - anywhere else it stands alone, and the superset it left closes up.
export function moveEntryTo(entries, from, to) {
  const n = entries.length
  if (!Number.isInteger(from) || !Number.isInteger(to)) return entries
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return entries

  // One group number per exercise; linked neighbours share a number.
  const groups = []
  let g = 0
  for (let i = 0; i < n; i++) {
    groups.push(g)
    if (!entries[i].supersetWithNext) g++
  }

  const rest = []
  for (let i = 0; i < n; i++) if (i !== from) rest.push({ entry: entries[i], group: groups[i] })
  const own = groups[from]
  const prev = rest[to - 1]
  const next = rest[to]
  let group = -1 // alone
  if (prev && next && prev.group === next.group) group = prev.group
  else if ((prev && prev.group === own) || (next && next.group === own)) group = own
  rest.splice(to, 0, { entry: entries[from], group })

  return rest.map(({ entry, group }, i) => {
    const linked = i < n - 1 && group !== -1 && rest[i + 1].group === group
    if (linked === !!entry.supersetWithNext) return entry
    const { supersetWithNext, ...bare } = entry
    return linked ? { ...bare, supersetWithNext: true } : bare
  })
}
