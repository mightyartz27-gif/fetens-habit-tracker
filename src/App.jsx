import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Home as House, CalendarDays, BarChart3 as ChartColumn, Plus, Check,
  Cloud, CloudOff, RefreshCw, LayoutGrid,
} from 'lucide-react'
import {
  ICONS, todayKey, parseKey, byStart, scheduledOn, longestStreak, isDone,
  progressValue, haptic, fireConfetti, daysUntil, prettyDate, todoOnDate, uid,
} from './helpers'
import {
  loadLocal, saveLocal, syncEnabled, pushToCloud, pullFromCloud, mergeCloud,
  markDeleted, unmarkDeleted, logRowId, readBackup, mergeBackup, findAccount,
} from './store'
import { useToday } from './useToday'
import CalendarPage from './calendar'
import Reports from './reports'
import { CyclePage, CycleReminder, LogPeriod } from './cycle'
import CreateHabit from './CreateHabit'
import HabitDetail from './HabitDetail'
import {
  TodoCard, CreateTodo, CreateCountdown, CreateGoal,
  CreateWish, CreatePlannerEvent, CreateChooser, ConfirmDialog, useLongPress, WishRow,
} from './features'
import {
  CountdownsPage, GoalsPage, WishlistPage, EmptyCard, HabitsPage, TodosPage,
} from './pages'

const USER = 'Feten'

/* ---------- Progress Ring ---------- */
function Ring({ done, total, size = 120 }) {
  const stroke = 12
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = total ? done / total : 0
  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--purple-light)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--purple)" strokeWidth={stroke}
          strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.16,1,0.3,1)' }} />
      </svg>
      <div className="ring-center">
        <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--purple)' }}>{done}/{total}</div>
        <div className="t-caption">completed</div>
      </div>
    </div>
  )
}

/* ---------- Habit Card (completed stays visible; long-press to delete) ---------- */
function HabitCard({ habit, log, onComplete, onUndo, onIncrement, onOpen, onLongPress }) {
  const [glow, setGlow] = useState(false)
  const Icon = ICONS[habit.icon] || ICONS.Droplets
  const done = isDone(habit, log)
  const val = progressValue(habit, log)
  const isCounter = habit.goalType !== 'Simple Check'
  const lp = useLongPress(() => onLongPress(habit))

  const complete = (e) => {
    e.stopPropagation()
    if (done) { haptic(); onUndo(habit); return }
    haptic()
    if (isCounter && val + 1 < habit.goalTarget) { onIncrement(habit); return }
    setGlow(true); fireConfetti()
    setTimeout(() => setGlow(false), 400)
    onComplete(habit)
  }

  return (
    <div className={`habit-card ${glow ? 'glow' : ''}`} {...lp.handlers} onClick={(e) => { if (!lp.suppressClick(e)) onOpen(habit) }} role="button"
      style={{ opacity: habit.paused ? 0.55 : done ? 0.72 : 1 }}>
      <div className="habit-icon" style={{ background: habit.color + '20' }}>
        <Icon size={24} color={habit.color} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t-habit" style={{ marginBottom: 2, textDecoration: done && !isCounter ? 'line-through' : 'none' }}>{habit.name}</div>
        <div className="t-caption">
          {habit.paused ? '⏸ Paused · ' : ''}{habit.reminderOn && habit.time ? habit.time + ' · ' : ''}{habit.repeat}
          {isCounter ? ` · ${val}/${habit.goalTarget} ${habit.goalUnit}` : ''}
        </div>
        {isCounter && !habit.paused && (
          <div style={{ height: 6, borderRadius: 999, background: 'var(--purple-light)', marginTop: 8, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.min(100, (val / habit.goalTarget) * 100)}%`,
              background: habit.color, transition: 'width 300ms cubic-bezier(0.16,1,0.3,1)' }} />
          </div>
        )}
      </div>
      {habit.paused ? (
        <span className="pri-pill" style={{ background: 'var(--lavender)', color: 'var(--text-2)' }}>Paused</span>
      ) : (
        <button className={`check-btn ${done ? 'done' : ''}`} onClick={complete} aria-label={done ? 'Undo' : 'Complete'}
          style={done ? { background: habit.color, borderColor: habit.color } : {}}>
          {done ? <Check size={18} color="#fff" strokeWidth={3} />
            : isCounter ? <Plus size={16} color="var(--placeholder)" />
            : <Check size={16} color="var(--placeholder)" />}
        </button>
      )}
    </div>
  )
}

export default function App() {
  const [tab, setTab] = useState('home')
  const [moreSection, setMoreSection] = useState('countdowns')
  const today = useToday()

  // Load straight into the initial state. (Loading in an effect meant the first
  // save wrote an empty app over the phone's data for a moment at every launch.)
  const [{ meta, settings, ...stored }] = useState(loadLocal)
  const [data, setData] = useState(stored)
  const { habits, log, entries, todos, countdowns, goals, wishlist, planner, cycle } = data

  const [chooser, setChooser] = useState(false)
  const [creating, setCreating] = useState(null)
  const [editing, setEditing] = useState(null)
  const [detailHabit, setDetailHabit] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [toast, setToast] = useState(null)

  // The day selected in the calendar. Jumps to the new day when the date changes.
  const [calDate, setCalDate] = useState(() => parseKey(today))
  useEffect(() => { setCalDate(parseKey(today)) }, [today])

  const [online, setOnline] = useState(navigator.onLine)
  const [syncing, setSyncing] = useState(false)
  const [syncFailed, setSyncFailed] = useState(false)
  const [lastSync, setLastSync] = useState(meta?.lastSync || null)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3200)
    return () => clearTimeout(t)
  }, [toast])

  /* ---------- the one way data changes ----------
     `latest` always holds the newest data, so quick taps and a sync running in
     the background can't overwrite each other. Every change is written to the
     phone immediately; returns false if the phone couldn't store it. */
  const latest = useRef(data)
  const update = useCallback((fn) => {
    const next = { ...latest.current, ...fn(latest.current) }
    const ok = saveLocal(next)
    latest.current = next
    setData(next)
    return ok
  }, [])

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  /* ---------- cloud sync ---------- */
  const uploaded = useRef(null) // data as of the last successful upload
  const busy = useRef(false)
  const again = useRef(null) // a sync asked for while another was running
  const doSync = useCallback(async ({ pull = true } = {}) => {
    if (!syncEnabled || !navigator.onLine) return
    if (busy.current) { again.current = { pull: pull || !!again.current?.pull }; return }
    busy.current = true
    setSyncing(true)
    let userId = localStorage.getItem('callen_uid')
    if (!userId) { userId = 'user-' + Math.random().toString(36).slice(2); localStorage.setItem('callen_uid', userId) }

    let ok = true
    if (pull) {
      const cloud = await pullFromCloud(userId)
      if (cloud) update(cur => mergeCloud(cur, cloud))
      else ok = false
    }
    const sending = latest.current
    const res = await pushToCloud(userId, sending, uploaded.current)
    if (res.ok) uploaded.current = sending
    else { ok = false; console.warn('Sync:', res.reason) }

    if (ok) {
      const nowIso = new Date().toISOString()
      setLastSync(nowIso); saveLocal({ meta: { lastSync: nowIso } })
    }
    setSyncFailed(!ok)
    setSyncing(false)
    busy.current = false
    const rerun = ok && again.current // on failure wait for the next change, relaunch or tap
    again.current = null
    if (rerun) doSync(rerun)
  }, [update]) // eslint-disable-line

  useEffect(() => { if (online) doSync() }, [online, doSync])

  // Back up shortly after each change, and when the app comes back to the front,
  // instead of only at the next launch.
  useEffect(() => {
    if (!syncEnabled) return
    const pushNew = () => { if (uploaded.current !== latest.current) doSync({ pull: false }) }
    const onShow = () => { if (document.visibilityState === 'visible') pushNew() }
    const t = setTimeout(pushNew, 2500)
    document.addEventListener('visibilitychange', onShow)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onShow) }
  }, [data, doSync])

  // Restore a feten-backup.json. Returns a message for the user.
  const restoreFile = async (file) => {
    const backup = readBackup(await file.text().catch(() => ''))
    if (!backup) return { ok: false, text: "This file isn't a Feten backup. Choose the file called feten-backup.json." }
    const account = await findAccount(backup.habits.map(h => h.id))
    if (!update(cur => mergeBackup(cur, backup))) return { ok: false, text: "Couldn't save on this phone. Free up some storage and try again." }
    if (account) localStorage.setItem('callen_uid', account)
    uploaded.current = null // send everything again
    doSync()
    const checks = Object.values(backup.log).reduce((n, days) => n + Object.keys(days).length, 0)
    return { ok: true, text: `Restored: ${backup.habits.length} habits, ${checks} checked days, ${backup.todos.length} to-dos, ${backup.goals.length} goals.` }
  }

  /* ---------- habit history ---------- */
  const doneValue = (habit) => habit.goalType === 'Simple Check' ? 'done' : (habit.goalTarget || 1)
  const setDay = (habit, dateK, fn) => update(d => {
    const days = { ...(d.log[habit.id] || {}) }
    const v = fn(isDone(habit, d.log, dateK), progressValue(habit, d.log, dateK))
    if (v === null) { delete days[dateK]; markDeleted('habit_log', logRowId(habit.id, dateK)) }
    else { days[dateK] = v; unmarkDeleted('habit_log', logRowId(habit.id, dateK)) }
    return { log: { ...d.log, [habit.id]: days } }
  })
  const completeHabit = (habit) => setDay(habit, todayKey(), () => doneValue(habit))
  const undoHabit = (habit) => setDay(habit, todayKey(), () => null)
  const toggleDoneOn = (habit, dateK) => setDay(habit, dateK, (done) => done ? null : doneValue(habit))
  const incrementHabit = (habit) => setDay(habit, todayKey(), (_, n) => n + 1)
  const saveEntry = (habit, dateK, entry) =>
    update(d => ({ entries: { ...d.entries, [habit.id]: { ...(d.entries[habit.id] || {}), [dateK]: entry } } }))

  /* ---------- items ---------- */
  const closeForm = () => { setCreating(null); setEditing(null) }
  const upsert = (key, item) => update(d => ({
    [key]: d[key].some(x => x.id === item.id) ? d[key].map(x => x.id === item.id ? item : x) : [...d[key], item],
  }))
  const saveInto = (key) => (item) => { upsert(key, item); closeForm() }

  const saveHabit = (habit) => {
    const before = habits.find(h => h.id === habit.id)
    if (before && (before.goalType !== habit.goalType || before.goalTarget !== habit.goalTarget)) {
      // The goal changed: lock in the days already completed under the old goal,
      // otherwise they would turn empty in the statistics.
      update(d => ({ log: { ...d.log, [habit.id]: Object.fromEntries(Object.entries(d.log[habit.id] || {})
        .map(([k, v]) => [k, isDone(before, d.log, k) ? 'done' : v])) } }))
    }
    upsert('habits', habit)
    closeForm()
    if (detailHabit) setDetailHabit(habit)
  }

  const saveEvent = (event) => {
    if (!upsert('planner', event)) return false
    closeForm()
    setCalDate(parseKey(event.date)) // show the day the event is on
    setTab('calendar')
    setToast(`${editing ? 'Event updated' : 'Event added'} · ${prettyDate(event.date)}, ${event.start}`)
    setTimeout(() => document.getElementById('day-view')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80)
    return true
  }

  const savePeriod = (period) => {
    const ok = update(d => ({ cycle: { ...d.cycle, periods: [...d.cycle.periods.filter(p => p.id !== period.id), period] } }))
    if (ok) { closeForm(); setToast(`First day recorded · ${prettyDate(period.start)}`) }
    return ok
  }
  const logPeriodToday = () => {
    const t = todayKey()
    // If a period was recorded only days ago this is probably a correction: ask first.
    const recent = cycle.periods.some(p => Math.abs(daysUntil(p.start)) < 15)
    if (recent) { setEditing(null); setCreating('period') }
    else savePeriod({ id: uid(), start: t, createdAt: new Date().toISOString() })
  }

  const toggleField = (key, field) => (item) =>
    update(d => ({ [key]: d[key].map(x => x.id === item.id ? { ...x, [field]: !x[field] } : x) }))

  const askDelete = (kind, item) => setConfirm({ kind, item })
  const doDelete = () => {
    if (!confirm) return
    const { kind, item } = confirm
    if (kind === 'period') {
      update(d => ({ cycle: { ...d.cycle, periods: d.cycle.periods.filter(p => p.id !== item.id) } }))
    } else {
      const key = { habit: 'habits', todo: 'todos', countdown: 'countdowns', goal: 'goals', wish: 'wishlist', event: 'planner' }[kind]
      markDeleted(key, item.id)
      update(d => ({ [key]: d[key].filter(x => x.id !== item.id) }))
    }
    setConfirm(null); setDetailHabit(null)
  }

  const pauseHabit = (habit) => {
    const updated = { ...habit, paused: !habit.paused }
    upsert('habits', updated)
    if (detailHabit) setDetailHabit(updated)
  }

  /* ---------- derived: today ---------- */
  const now = new Date()
  const todayHabits = habits.filter(h => !h.archived && scheduledOn(h, now))
  const habitsDone = todayHabits.filter(h => !h.paused && isDone(h, log)).length
  const todayHabitsCount = todayHabits.filter(h => !h.paused).length
  const todayTodos = todos.filter(t => !t.due || todoOnDate(t, now) || (!t.done && daysUntil(t.due) < 0))
  const todayEvents = planner.filter(e => e.date === today).sort(byStart)
  const upcomingCountdowns = [...countdowns].sort((a, b) => {
    const da = daysUntil(a.date), db = daysUntil(b.date)
    // upcoming (>=0) first by soonest, then past events after
    if (da >= 0 && db < 0) return -1
    if (da < 0 && db >= 0) return 1
    return da - db
  }).slice(0, 4)
  const activeGoals = [...goals].sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1)).slice(0, 3)
  const wishlistPreview = [...wishlist].sort((a, b) => (a.purchased === b.purchased ? 0 : a.purchased ? 1 : -1)).slice(0, 3)

  const liveDetail = detailHabit ? habits.find(h => h.id === detailHabit.id) || detailHabit : null

  const pick = (id) => { setChooser(false); setEditing(null); setCreating(id) }
  const goToMore = (section) => { setMoreSection(section); setTab('more') }

  if (liveDetail) {
    return (
      <div className="app">
        <HabitDetail habit={liveDetail} log={log} entries={entries}
          onBack={() => setDetailHabit(null)}
          onEdit={(h) => { setEditing(h); setCreating('habit') }}
          onPause={pauseHabit}
          onDelete={(h) => askDelete('habit', h)}
          onToggleDone={toggleDoneOn} onSaveEntry={saveEntry} />
        {creating === 'habit' && <CreateHabit onClose={closeForm} onSave={saveHabit} editing={editing} />}
        {confirm && <ConfirmDialog title={`Are you sure you want to delete this ${confirm.kind}?`}
          message="This can't be undone." confirmLabel="Delete"
          onCancel={() => setConfirm(null)} onConfirm={doDelete} />}
      </div>
    )
  }

  return (
    <div className="app">
      {tab === 'home' && (
        <HomeDashboard
          user={USER} now={now}
          todayHabits={todayHabits} habitsDone={habitsDone} todayHabitsCount={todayHabitsCount} log={log}
          todayTodos={todayTodos} todayEvents={todayEvents}
          countdowns={upcomingCountdowns} goals={activeGoals} wishlist={wishlistPreview}
          cycleCard={<CycleReminder cycle={cycle} today={today} onOpen={() => goToMore('cycle')} onLogToday={logPeriodToday} />}
          online={online} syncing={syncing} syncFailed={syncFailed} onSync={() => doSync()}
          onCompleteHabit={completeHabit} onUndoHabit={undoHabit} onIncHabit={incrementHabit}
          onOpenHabit={setDetailHabit} onLongHabit={(h) => askDelete('habit', h)}
          onToggleTodo={toggleField('todos', 'done')} onLongTodo={(t) => askDelete('todo', t)}
          onEditTodo={(t) => { setEditing(t); setCreating('todo') }}
          onToggleWish={toggleField('wishlist', 'purchased')} onLongWish={(w) => askDelete('wish', w)}
          onEditWish={(w) => { setEditing(w); setCreating('wish') }}
          goTo={setTab} goToMore={goToMore}
        />
      )}
      {tab === 'calendar' && (
        <CalendarPage habits={habits} log={log} planner={planner} todos={todos} goals={goals} cycle={cycle}
          today={today} date={calDate} setDate={setCalDate}
          onAddEvent={() => { setEditing(null); setCreating('event') }}
          onEditEvent={(e) => { setEditing(e); setCreating('event') }}
          onLongEvent={(e) => askDelete('event', e)}
          onToggleHabitOn={toggleDoneOn}
          onToggleTodo={toggleField('todos', 'done')}
          onOpenHabit={setDetailHabit}
          onOpenCycle={() => goToMore('cycle')} />
      )}
      {tab === 'insights' && <Reports habits={habits} log={log} today={today} />}
      {tab === 'more' && (
        <MorePage
          cyclePage={<CyclePage cycle={cycle} today={today} onLogToday={logPeriodToday}
            onLogDate={() => { setEditing(null); setCreating('period') }}
            onEdit={(p) => { setEditing(p); setCreating('period') }} onLongPress={(p) => askDelete('period', p)}
            onSettings={(p) => update(d => ({ cycle: { ...d.cycle, ...p } }))} />}
          habits={habits} log={log} todos={todos}
          countdowns={countdowns} goals={goals} wishlist={wishlist}
          section={moreSection} setSection={setMoreSection}
          onAdd={pick}
          onEditGoal={(g) => { setEditing(g); setCreating('goal') }}
          onEditCountdown={(c) => { setEditing(c); setCreating('countdown') }}
          onEditWish={(w) => { setEditing(w); setCreating('wish') }}
          onEditTodo={(t) => { setEditing(t); setCreating('todo') }}
          onToggleWish={toggleField('wishlist', 'purchased')}
          onToggleTodo={toggleField('todos', 'done')}
          onToggleHabit={(h) => toggleDoneOn(h, todayKey())}
          onOpenHabit={setDetailHabit}
          onLongCountdown={(c) => askDelete('countdown', c)}
          onLongGoal={(g) => askDelete('goal', g)}
          onLongWish={(w) => askDelete('wish', w)}
          onLongHabit={(h) => askDelete('habit', h)}
          onLongTodo={(t) => askDelete('todo', t)}
          onOpenProfile={() => setTab('profile')}
        />
      )}
      {tab === 'profile' && <Profile user={USER} data={data} onRestore={restoreFile} online={online} syncFailed={syncFailed} lastSync={lastSync} />}

      <button className="fab" onClick={() => { setChooser(true); haptic() }} aria-label="Create"><Plus size={28} color="#fff" strokeWidth={2.5} /></button>

      <nav className="tabbar">
        <Tab id="home" label="Home" icon={House} tab={tab} setTab={setTab} />
        <Tab id="calendar" label="Calendar" icon={CalendarDays} tab={tab} setTab={setTab} />
        <div style={{ width: 60 }} />
        <Tab id="insights" label="Reports" icon={ChartColumn} tab={tab} setTab={setTab} />
        <Tab id="more" label="More" icon={LayoutGrid} tab={tab} setTab={setTab} />
      </nav>

      {chooser && <CreateChooser onClose={() => setChooser(false)} onPick={pick} />}
      {creating === 'habit' && <CreateHabit onClose={closeForm} onSave={saveHabit} editing={editing} />}
      {creating === 'todo' && <CreateTodo onClose={closeForm} onSave={saveInto('todos')} editing={editing} />}
      {creating === 'countdown' && <CreateCountdown onClose={closeForm} onSave={saveInto('countdowns')} editing={editing} />}
      {creating === 'goal' && <CreateGoal onClose={closeForm} onSave={saveInto('goals')} editing={editing} />}
      {creating === 'wish' && <CreateWish onClose={closeForm} onSave={saveInto('wishlist')} editing={editing} />}
      {creating === 'event' && <CreatePlannerEvent onClose={closeForm} onSave={saveEvent} editing={editing}
        defaultDate={tab === 'calendar' ? todayKey(calDate) : today} onDelete={(e) => { closeForm(); askDelete('event', e) }} />}
      {creating === 'period' && <LogPeriod cycle={cycle} today={today} editing={editing} onClose={closeForm} onSave={savePeriod}
        defaultDate={tab === 'calendar' ? todayKey(calDate) : today} onDelete={(p) => { closeForm(); askDelete('period', p) }} />}

      {confirm && <ConfirmDialog
        title={`Are you sure you want to delete this ${confirm.kind === 'wish' ? 'item' : confirm.kind === 'period' ? 'period date' : confirm.kind}?`}
        message="This can't be undone." confirmLabel="Delete"
        onCancel={() => setConfirm(null)} onConfirm={doDelete} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}

function Tab({ id, label, icon: I, tab, setTab }) {
  return (
    <button className={`tab ${tab === id ? 'active' : ''}`} onClick={() => { setTab(id); haptic() }}>
      <I size={24} strokeWidth={tab === id ? 2.4 : 2} />
      <span>{label}</span>
    </button>
  )
}

/* ============================================================ HOME ============================================================ */
function HomeDashboard({
  user, now, todayHabits, habitsDone, todayHabitsCount, log, todayTodos, todayEvents, countdowns, goals, wishlist,
  cycleCard, online, syncing, syncFailed, onSync,
  onCompleteHabit, onUndoHabit, onIncHabit, onOpenHabit, onLongHabit,
  onToggleTodo, onLongTodo, onEditTodo, onToggleWish, onLongWish, onEditWish, goTo, goToMore,
}) {
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const todayStr = now.toLocaleDateString('default', { weekday: 'long', month: 'long', day: 'numeric' })
  const totalToday = todayHabitsCount + todayTodos.length
  const doneToday = habitsDone + todayTodos.filter(t => t.done).length
  const pct = totalToday ? Math.round((doneToday / totalToday) * 100) : 0
  const pendingTodos = todayTodos.filter(t => !t.done)
  const doneTodos = todayTodos.filter(t => t.done)

  return (
    <div className="fade-in">
      <div className="row between" style={{ marginBottom: 4 }}>
        <div>
          <div className="t-caption">{greeting},</div>
          <h1 className="t-app">{user} 🌸</h1>
        </div>
        <SyncStatus online={online} syncing={syncing} failed={syncFailed} onSync={onSync} />
      </div>
      <p className="t-help" style={{ marginBottom: 20 }}>{todayStr}</p>

      <div className="card row" style={{ padding: 20, gap: 20, marginBottom: 20 }}>
        <Ring done={doneToday} total={totalToday} />
        <div style={{ flex: 1 }}>
          <div className="t-section" style={{ marginBottom: 4 }}>Today</div>
          <p className="t-help">
            {totalToday === 0 ? 'Nothing scheduled yet. Tap + to begin.'
              : pct === 100 ? 'Everything done. Beautifully done, your majesty. 👑'
              : `${totalToday - doneToday} thing${totalToday - doneToday === 1 ? '' : 's'} left today.`}
          </p>
        </div>
      </div>

      {cycleCard}

      {countdowns.length > 0 && (
        <>
          <SectionHead title="Countdowns" onMore={() => goToMore('countdowns')} />
          <div className="row" style={{ gap: 12, overflowX: 'auto', paddingBottom: 4, marginBottom: 8 }}>
            {countdowns.map(cd => {
              const d = daysUntil(cd.date)
              return (
                <div key={cd.id} className="card" style={{ padding: 14, minWidth: 118, flexShrink: 0 }}>
                  <div style={{ fontSize: 26, marginBottom: 6 }}>{cd.icon}</div>
                  <div className="cd-num" style={{ color: 'var(--purple)' }}>{d === 0 ? 'Today' : Math.abs(d)}</div>
                  <div className="t-caption">{d === 0 ? '🎉' : d > 0 ? 'days left' : 'days ago'}</div>
                  <div className="t-label" style={{ marginTop: 4 }}>{cd.title}</div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {todayEvents.length > 0 && (
        <>
          <SectionHead title="Today's Schedule" onMore={() => goTo('calendar')} />
          <div className="card" style={{ padding: 12, marginBottom: 8 }}>
            {todayEvents.slice(0, 4).map(e => (
              <div key={e.id} className="row" style={{ gap: 12, padding: '8px 4px' }}>
                <span className="t-label" style={{ color: 'var(--text-2)', minWidth: 44 }}>{e.start}</span>
                <span style={{ width: 10, height: 10, borderRadius: 999, background: e.color }} />
                <span className="t-card" style={{ flex: 1 }}>{e.title}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <SectionHead title="Today's Habits" />
      {todayHabits.length === 0 && <EmptyCard emoji="🌸" title="No habits today" text="Tap + to create your first habit." />}
      {todayHabits.map(h => (
        <HabitCard key={h.id} habit={h} log={log}
          onComplete={onCompleteHabit} onUndo={onUndoHabit} onIncrement={onIncHabit}
          onOpen={onOpenHabit} onLongPress={onLongHabit} />
      ))}

      {(pendingTodos.length > 0 || doneTodos.length > 0) && <SectionHead title="Today's To-dos" />}
      {pendingTodos.map(t => <TodoCard key={t.id} todo={t} onToggle={onToggleTodo} onLongPress={onLongTodo} onEdit={onEditTodo} />)}
      {doneTodos.map(t => <TodoCard key={t.id} todo={t} onToggle={onToggleTodo} onLongPress={onLongTodo} onEdit={onEditTodo} />)}

      {goals.length > 0 && (
        <>
          <SectionHead title="Goals" onMore={() => goToMore('goals')} />
          {goals.map(g => (
            <div key={g.id} className="card" style={{ padding: 14, marginBottom: 10, opacity: g.done ? 0.65 : 1 }}>
              <div className="row between" style={{ marginBottom: 8 }}>
                <span className="t-card" style={{ fontWeight: 600 }}>
                  {g.done ? '✓ ' : ''}{g.title}
                </span>
                <span className="t-label">{g.done ? 'Done' : (g.progress || 0) + '%'}</span>
              </div>
              <div className="pbar"><i style={{ width: (g.done ? 100 : g.progress || 0) + '%', background: g.done ? 'var(--success)' : 'var(--purple)' }} /></div>
            </div>
          ))}
        </>
      )}

      {wishlist && wishlist.length > 0 && (
        <>
          <SectionHead title="Wishlist" onMore={() => goToMore('wishlist')} />
          {wishlist.map(w => (
            <WishRow key={w.id} item={w} onToggle={onToggleWish} onLongPress={onLongWish} onEdit={onEditWish} />
          ))}
        </>
      )}
    </div>
  )
}

function SectionHead({ title, onMore }) {
  return (
    <div className="section-head">
      <span className="t-section">{title}</span>
      {onMore && <button onClick={onMore} className="t-label" style={{ color: 'var(--purple)' }}>See all</button>}
    </div>
  )
}

function SyncStatus({ online, syncing, failed, onSync }) {
  if (!syncEnabled) return <div className="sync-pill" style={{ background: 'var(--lavender)', color: 'var(--text-2)' }}><CloudOff size={13} /> Local</div>
  const ok = online && !failed
  return (
    <button className="sync-pill" onClick={onSync}
      style={{ background: ok ? 'var(--purple-light)' : 'var(--lavender)', color: ok ? 'var(--purple)' : 'var(--text-2)' }}>
      {syncing ? <RefreshCw size={13} className="spin" /> : ok ? <Cloud size={13} /> : <CloudOff size={13} />}
      {syncing ? 'Syncing' : !online ? 'Offline' : failed ? 'Not backed up' : 'Synced'}
    </button>
  )
}

/* ============================================================ MORE ============================================================ */
function MorePage({ cyclePage, habits, log, todos, countdowns, goals, wishlist, section, setSection, onAdd,
  onEditGoal, onEditCountdown, onEditWish, onEditTodo, onToggleWish, onToggleTodo, onToggleHabit,
  onOpenHabit, onLongCountdown, onLongGoal, onLongWish, onLongHabit, onLongTodo, onOpenProfile }) {
  const tabs = [
    { id: 'habits', label: 'Habits' },
    { id: 'todos', label: 'To-do List' },
    { id: 'countdowns', label: 'Countdowns' },
    { id: 'goals', label: 'Goals' },
    { id: 'wishlist', label: 'Wishlist' },
    { id: 'cycle', label: 'Cycle' },
  ]
  return (
    <div className="fade-in">
      <div className="row between" style={{ marginBottom: 16 }}>
        <h1 className="t-screen">More</h1>
        <button className="sync-pill" style={{ background: 'var(--lavender)', color: 'var(--purple)' }} onClick={onOpenProfile}>👑 Profile</button>
      </div>
      <div className="row" style={{ gap: 8, overflowX: 'auto', paddingBottom: 6, marginBottom: 20 }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => { setSection(t.id); haptic() }}
            className={`chip ${section === t.id ? 'active' : ''}`} style={{ flexShrink: 0 }}>{t.label}</button>
        ))}
      </div>
      {section === 'cycle' && cyclePage}
      {section === 'habits' && <HabitsPage habits={habits} log={log} onAdd={() => onAdd('habit')} onOpen={onOpenHabit} onToggle={onToggleHabit} onLongPress={onLongHabit} />}
      {section === 'todos' && <TodosPage todos={todos} onAdd={() => onAdd('todo')} onToggle={onToggleTodo} onLongPress={onLongTodo} onEdit={onEditTodo} />}
      {section === 'countdowns' && <CountdownsPage countdowns={countdowns} onAdd={() => onAdd('countdown')} onLongPress={onLongCountdown} onEdit={onEditCountdown} />}
      {section === 'goals' && <GoalsPage goals={goals} onAdd={() => onAdd('goal')} onEdit={onEditGoal} onLongPress={onLongGoal} />}
      {section === 'wishlist' && <WishlistPage wishlist={wishlist} onAdd={() => onAdd('wish')} onToggle={onToggleWish} onLongPress={onLongWish} onEdit={onEditWish} />}
    </div>
  )
}

/* ============================================================ PROFILE ============================================================ */
function Profile({ user, data, onRestore, online, syncFailed, lastSync }) {
  const { habits, log } = data
  const [result, setResult] = useState(null)
  const active = habits.filter(h => !h.archived)
  const totalDone = active.reduce((sum, h) => sum + Object.keys(log[h.id] || {}).filter(k => isDone(h, log, k)).length, 0)
  const bestEver = active.reduce((mx, h) => Math.max(mx, longestStreak(h, log)), 0)

  const exportData = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'feten-backup.json'; a.click()
  }

  return (
    <div className="fade-in">
      <div style={{ textAlign: 'center', padding: '20px 0 28px' }}>
        <div style={{ width: 88, height: 88, borderRadius: 999, margin: '0 auto 12px', background: 'linear-gradient(135deg, var(--purple), var(--pink))', display: 'grid', placeItems: 'center', fontSize: 40 }}>👑</div>
        <h1 className="t-screen">{user}</h1>
        <p className="t-help">"Small steps, beautifully kept."</p>
      </div>
      <div className="row" style={{ gap: 12, marginBottom: 24 }}>
        <div className="card" style={{ flex: 1, padding: 16, textAlign: 'center' }}><div className="stat-num">{active.length}</div><div className="t-caption">Habits</div></div>
        <div className="card" style={{ flex: 1, padding: 16, textAlign: 'center' }}><div className="stat-num">{totalDone}</div><div className="t-caption">Completed</div></div>
        <div className="card" style={{ flex: 1, padding: 16, textAlign: 'center' }}><div className="stat-num">{bestEver}</div><div className="t-caption">Best streak</div></div>
      </div>
      <div className="card" style={{ padding: 4, marginBottom: 16 }}>
        <Row label="Cloud sync" value={syncEnabled ? (!online ? 'On · Offline' : syncFailed ? 'On · Not backed up' : 'On · Connected') : 'Not set up'} />
        <Row label="Last synced" value={lastSync ? new Date(lastSync).toLocaleString() : '—'} />
        <Row label="Storage" value="On this device" last />
      </div>
      <button className="btn-ghost" style={{ width: '100%' }} onClick={exportData}>Export my data</button>
      <label className="btn-ghost" style={{ display: 'block', textAlign: 'center', marginTop: 10, cursor: 'pointer' }}>
        Restore from a file
        <input type="file" accept=".json,application/json" className="visually-hidden"
          onChange={async (e) => {
            const input = e.target, file = input.files[0]
            if (!file) return
            setResult({ ok: true, text: 'Restoring…' })
            setResult(await onRestore(file))
            input.value = ''
          }} />
      </label>
      {result && <p role="status" className="t-help" style={{ textAlign: 'center', marginTop: 12, color: result.ok ? 'var(--text)' : 'var(--error)' }}>{result.text}</p>}
      <p className="t-caption" style={{ textAlign: 'center', marginTop: 24 }}>Feten's Habit Tracker · works offline, syncs when connected</p>
    </div>
  )
}
function Row({ label, value, last }) {
  return (
    <div className="row between" style={{ padding: '14px 16px', borderBottom: last ? 'none' : '1px solid var(--border)' }}>
      <span className="t-card" style={{ color: 'var(--text-2)' }}>{label}</span>
      <span className="t-label">{value}</span>
    </div>
  )
}
