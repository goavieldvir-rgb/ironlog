import { supabase } from '../supabase.js'
import { readAll } from './readAll.js'

// The last rows loaded per query, so a screen opened again (switching tabs,
// back from a workout's page) shows its list at once and re-checks quietly
// in the background. Keyed by account, so a coach looking at a trainee, or a
// different login, never sees another account's rows. Any write to a table
// drops its entries (src/supabase.js does this for every write the app
// makes, after the server has answered), and signing out drops them all.
export const collectionCache = new Map() // key -> { rows, at }
const inFlight = new Map() // key -> promise, so two screens ask the server once
const CACHE_MAX_ENTRIES = 80
// A screen opened again this soon after a load reuses it without asking again.
export const REUSE_MS = 5000

export function forgetCollection(table) {
  for (const key of collectionCache.keys()) if (key.split('|')[1] === table) collectionCache.delete(key)
  for (const key of inFlight.keys()) if (key.split('|')[1] === table) inFlight.delete(key)
}

export function clearCollectionCache() {
  collectionCache.clear()
  inFlight.clear()
}

function storeRows(key, rows) {
  collectionCache.delete(key)
  collectionCache.set(key, { rows, at: Date.now() })
  while (collectionCache.size > CACHE_MAX_ENTRIES) collectionCache.delete(collectionCache.keys().next().value)
}

const NO_CREATED_AT = new Set(['weekly_schedule'])

export function fetchRows(key, uid, table, orderField, direction, columns = '*') {
  let pending = inFlight.get(key)
  if (!pending) {
    // Read whole, in pages (the server stops at 1,000 rows a request). Rows
    // that share the sort value (two weigh-ins on one day) follow the same
    // direction by when they were added, so "newest first" really starts
    // with the newest.
    const ascending = direction === 'asc'
    const byAdded = !NO_CREATED_AT.has(table) && orderField !== 'created_at'
    pending = readAll(() => {
      const q = supabase.from(table).select(columns).eq('user_id', uid).order(orderField, { ascending })
      return byAdded ? q.order('created_at', { ascending }) : q
    })
      .catch((error) => ({ data: null, error }))
      .then((res) => {
        // A request that a write dropped meanwhile is not kept; the caller
        // still gets its rows, and every writer refreshes its own screen.
        if (inFlight.get(key) === pending) {
          inFlight.delete(key)
          if (!res.error) storeRows(key, res.data || [])
        }
        return res
      })
    inFlight.set(key, pending)
  }
  return pending
}

// Wraps fetch for the Supabase client: once any write (insert, update,
// delete, upsert) to a table has been answered, what is remembered for that
// table is dropped. Database functions (rpc) are POSTs too, and most only
// read; the ones listed here can change rows other screens remember (or who
// may see them), so they drop everything.
const REWRITING_RPCS = new Set([
  'send_routine_to_coach', 'delete_my_account', 'measurement_setup', 'set_removed',
  'return_to_owner', 'assign_coach', 'set_coach', 'set_coach_frozen',
])

export function invalidatingFetch(input, init) {
  const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase()
  const done = fetch(input, init)
  if (method === 'GET' || method === 'HEAD') return done
  let name = null
  try {
    const url = new URL(typeof input === 'string' ? input : input.url)
    const m = url.pathname.match(/\/rest\/v1\/([^/]+)(?:\/([^/]+))?/)
    if (m) name = m[1] === 'rpc' ? (REWRITING_RPCS.has(m[2]) ? '*' : null) : m[1]
  } catch { /* not a data call */ }
  if (!name) return done
  const drop = () => (name === '*' ? clearCollectionCache() : forgetCollection(name))
  return done.then(
    (res) => { drop(); return res },
    (err) => { drop(); throw err },
  )
}
