import { createClient } from '@supabase/supabase-js'

const rawUrl = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

// Self-heal a mis-entered URL. The Supabase client appends "/rest/v1/" itself,
// so if someone pasted ".../rest/v1" (or a trailing slash) into the env var we
// strip it here — otherwise every request 404s on a doubled "/rest/v1/rest/v1/".
function normalizeUrl(u) {
  if (!u) return u
  let s = u.trim().replace(/\/+$/, '')          // drop trailing slashes
  s = s.replace(/\/rest\/v1$/i, '')             // drop a stray /rest/v1 suffix
  s = s.replace(/\/auth\/v1$/i, '')             // and a few other common paste mistakes
  return s
}
const url = normalizeUrl(rawUrl)

export const supabase = (url && key) ? createClient(url, key) : null
export const syncEnabled = !!supabase

// LocalStorage keys. Original names kept so existing data survives.
const K = {
  habits: 'callen_habits_v1',
  log: 'callen_log_v1',
  entries: 'callen_entries_v1',
  todos: 'feten_todos_v1',
  countdowns: 'feten_countdowns_v1',
  goals: 'feten_goals_v1',
  wishlist: 'feten_wishlist_v1',
  planner: 'feten_planner_v1',
  cycle: 'feten_cycle_v1',       // on this device only — never uploaded
  settings: 'feten_settings_v1',
  meta: 'callen_meta_v1',
}

function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)) }
  catch { return fallback }
}

export const DEFAULT_CYCLE = { periods: [], cycleLength: 28, remindDays: 3 }

export function loadLocal() {
  return {
    habits: readJSON(K.habits, []),
    log: readJSON(K.log, {}),
    entries: readJSON(K.entries, {}),
    todos: readJSON(K.todos, []),
    countdowns: readJSON(K.countdowns, []),
    goals: readJSON(K.goals, []),
    wishlist: readJSON(K.wishlist, []),
    planner: readJSON(K.planner, []),
    cycle: { ...DEFAULT_CYCLE, ...readJSON(K.cycle, {}) },
    settings: readJSON(K.settings, { theme: 'light', firstDay: 'Mon' }),
    meta: readJSON(K.meta, {}),
  }
}

// Returns false if the phone refused to store the data (storage full/blocked).
export function saveLocal(patch) {
  try {
    for (const [name, val] of Object.entries(patch)) {
      if (val === undefined) continue
      if (K[name]) localStorage.setItem(K[name], JSON.stringify(val))
    }
    return true
  } catch { return false }
}

// ---------- Pending cloud deletions ----------
// Deletions (and un-checked habit days) are remembered here until the cloud
// confirms them. Without this, the next sync downloads the old row again and
// the deleted item / un-checked day comes back.
const DEL_KEY = 'feten_deleted_v1'
export const logRowId = (habitId, date) => `${habitId}_${date}`
const readDeleted = () => readJSON(DEL_KEY, {})
const writeDeleted = (d) => { try { localStorage.setItem(DEL_KEY, JSON.stringify(d)) } catch { /* ignore */ } }

export function markDeleted(table, id) {
  if (!supabase) return
  const d = readDeleted()
  d[table] = [...new Set([...(d[table] || []), id])]
  writeDeleted(d)
}
export function unmarkDeleted(table, ids) {
  const d = readDeleted()
  if (!d[table]?.length) return
  const gone = new Set([].concat(ids))
  d[table] = d[table].filter(x => !gone.has(x))
  writeDeleted(d)
}

async function flushDeletes() {
  const errors = []
  for (const [table, ids] of Object.entries(readDeleted())) {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const { error } = await supabase.from(table).delete().in('id', chunk)
      if (error) errors.push(`${table}: ${error.message}`)
      else unmarkDeleted(table, chunk)
    }
  }
  return errors
}

// ---------- Supabase sync ----------
const LISTS = ['habits', 'todos', 'countdowns', 'goals', 'wishlist', 'planner']

// Sends deletions first, then every row that changed since `prev` (the data
// that was last uploaded successfully in this session).
export async function pushToCloud(userId, data, prev = null) {
  if (!supabase || !userId) return { ok: false, reason: 'no-sync' }
  try {
    const errors = await flushDeletes()
    const up = async (table, rows) => {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from(table).upsert(rows.slice(i, i + 500), { onConflict: 'id' })
        if (error) { errors.push(`${table}: ${error.message}`); return }
      }
    }
    for (const t of LISTS) {
      const old = new Map((prev?.[t] || []).map(x => [x.id, x]))
      await up(t, (data[t] || []).filter(x => old.get(x.id) !== x).map(x => ({ ...x, user_id: userId })))
    }
    const changedDays = (name) => Object.entries(data[name] || {}).flatMap(([habitId, days]) =>
      Object.entries(days).filter(([date, v]) => prev?.[name]?.[habitId]?.[date] !== v)
        .map(([date, v]) => ({ id: logRowId(habitId, date), habit_id: habitId, user_id: userId, date, v })))
    await up('habit_log', changedDays('log').map(({ v, ...r }) => ({ ...r, value: String(v) })))
    await up('habit_entries', changedDays('entries').map(({ v, ...r }) => ({ ...r, note: v.note || '', checklist: v.checklist || [] })))
    return errors.length ? { ok: false, reason: errors.join('; ') } : { ok: true }
  } catch (err) {
    return { ok: false, reason: err.message }
  }
}

// Supabase does NOT throw on HTTP errors (404, missing table…): it resolves with
// { data: null, error }. On ANY error we return null so the caller never
// mistakes a failed download for an empty account.
export async function pullFromCloud(userId) {
  if (!supabase || !userId) return null
  const PAGE = 1000 // Supabase returns at most 1000 rows per request
  const get = async (table) => {
    const all = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from(table).select('*').eq('user_id', userId)
        .order('id').range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      all.push(...(data || []))
      if (!data || data.length < PAGE) return all
    }
  }
  try {
    const names = [...LISTS, 'habit_log', 'habit_entries']
    const rows = Object.fromEntries(await Promise.all(names.map(async t => [t, await get(t)])))
    const deleted = readDeleted() // read after the download: includes anything removed meanwhile
    const alive = (t) => { const gone = new Set(deleted[t] || []); return rows[t].filter(r => !gone.has(r.id)) }

    const log = {}, entries = {}
    alive('habit_log').forEach(r => { (log[r.habit_id] = log[r.habit_id] || {})[r.date] = isNaN(+r.value) ? r.value : +r.value })
    alive('habit_entries').forEach(r => { (entries[r.habit_id] = entries[r.habit_id] || {})[r.date] = { note: r.note || '', checklist: r.checklist || [] } })
    const out = { log, entries }
    LISTS.forEach(t => { out[t] = alive(t).map(({ user_id, ...rest }) => rest) })
    return out
  } catch {
    return null
  }
}

// Combine this phone's data with the cloud copy. The phone always wins.
export function mergeCloud(local, cloud) {
  const out = { ...local }
  LISTS.forEach(t => {
    const mine = new Set(local[t].map(x => x.id))
    const extra = cloud[t].filter(x => !mine.has(x.id))
    if (extra.length) out[t] = [...local[t], ...extra]
  })
  ;['log', 'entries'].forEach(name => {
    const m = { ...local[name] }
    Object.entries(cloud[name]).forEach(([k, days]) => { m[k] = { ...days, ...(m[k] || {}) } })
    out[name] = m
  })
  return out
}

// ---------- Restore from an exported file ----------
// Reads a feten-backup.json made by "Export my data" (any version of the app).
// Returns null if the file isn't one of ours.
export function readBackup(text) {
  let f
  try { f = JSON.parse(text) } catch { return null }
  const isMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
  if (!isMap(f) || !Array.isArray(f.habits) || !isMap(f.log)) return null
  const out = {}
  LISTS.forEach(t => { out[t] = (Array.isArray(f[t]) ? f[t] : []).filter(x => isMap(x) && x.id) })
  ;['log', 'entries'].forEach(n => {
    out[n] = Object.fromEntries(Object.entries(isMap(f[n]) ? f[n] : {}).filter(([, days]) => isMap(days)))
  })
  const periods = Array.isArray(f.cycle?.periods) ? f.cycle.periods.filter(x => x?.id && x?.start) : []
  out.cycle = periods.length ? { ...DEFAULT_CYCLE, ...f.cycle, periods } : null
  return out
}

// Adds the file to what's already here. Nothing here is replaced or removed.
export function mergeBackup(local, file) {
  const { cycle, ...rest } = file
  const out = mergeCloud(local, rest)
  if (cycle && !local.cycle.periods.length) out.cycle = cycle
  LISTS.forEach(t => unmarkDeleted(t, file[t].map(x => x.id)))
  unmarkDeleted('habit_log', Object.entries(file.log).flatMap(([h, days]) => Object.keys(days).map(d => logRowId(h, d))))
  return out
}

// Which cloud account do these habits belong to? Lets a restored phone carry on
// with its old account, so items missing from the file come back from the cloud.
export async function findAccount(habitIds) {
  if (!supabase || !habitIds.length) return null
  try {
    const { data } = await supabase.from('habits').select('user_id').in('id', habitIds).limit(50)
    const ids = [...new Set((data || []).map(r => r.user_id))]
    return ids.length === 1 ? ids[0] : null
  } catch { return null }
}
