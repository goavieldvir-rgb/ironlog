// The database hands back at most 1,000 rows per request, and says nothing
// when it has cut a list short. A list that can grow past that (weigh-ins,
// workouts, food logs) is therefore read in pages until a page comes back
// short.
//
// build() must return a NEW query each time, already filtered and ordered.
// `key` is a unique column (or several, comma separated) added as the last
// sort, so every row has one fixed place and the pages neither overlap nor
// skip.
export const PAGE_ROWS = 1000
const MAX_PAGES = 200

export async function readAll(build, key = 'id') {
  const keys = key.split(',').map((k) => k.trim()).filter(Boolean)
  const rows = []
  const seen = new Set()
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = build()
    for (const k of keys) q = q.order(k, { ascending: true })
    const from = page * PAGE_ROWS
    const { data, error } = await q.range(from, from + PAGE_ROWS - 1)
    if (error) return { data: null, error }
    for (const r of data || []) {
      // A row added while the pages were being read can push one row onto
      // the next page as well: keep each row once.
      const id = keys.every((k) => r[k] != null) ? keys.map((k) => r[k]).join('|') : null
      if (id !== null) {
        if (seen.has(id)) continue
        seen.add(id)
      }
      rows.push(r)
    }
    if (!data || data.length < PAGE_ROWS) break
  }
  return { data: rows, error: null }
}
