import { useState, useEffect } from 'react'
import { Check, ChevronLeft, ChevronRight, Droplet } from 'lucide-react'
import { ICONS, todayKey, parseKey, byStart, scheduledOn, isDone, haptic, mondayDow, prettyDate, WEEK_LABELS } from './helpers'
import { PlannerTimeline } from './pages'
import { cycleInfo } from './cycle'

/* ============================================================
   CALENDAR — month grid + the selected day, or the day planner.
   `date` is owned by App, so the calendar, the planner and the
   "new event" form always agree on which day is selected.
   ============================================================ */
export default function CalendarPage({ habits, log, planner, todos, goals, cycle, today, date, setDate,
  onAddEvent, onEditEvent, onLongEvent, onToggleHabitOn, onToggleTodo, onOpenHabit, onOpenCycle }) {
  const [view, setView] = useState('month')
  const selKey = todayKey(date)
  const [month, setMonth] = useState(date)
  useEffect(() => { setMonth(parseKey(selKey)) }, [selKey]) // follow the selected day

  const active = habits.filter(h => !h.archived)
  const year = month.getFullYear(), m = month.getMonth()
  const firstDow = mondayDow(new Date(year, m, 1))
  const daysInMonth = new Date(year, m + 1, 0).getDate()
  const monthName = month.toLocaleString('default', { month: 'long', year: 'numeric' })

  const eventDays = new Set(planner.map(e => e.date))
  const periodDays = new Set(cycle.periods.map(p => p.start))
  const { next } = cycleInfo(cycle, today)

  return (
    <div className="fade-in">
      <h1 className="t-screen" style={{ marginBottom: 16 }}>Calendar</h1>

      <div className="seg" style={{ marginBottom: 20 }}>
        <button className={view === 'month' ? 'active' : ''} onClick={() => { setView('month'); haptic() }}>Month</button>
        <button className={view === 'day' ? 'active' : ''} onClick={() => { setView('day'); haptic() }}>Day Planner</button>
      </div>

      {view === 'month' ? (
        <>
          <div className="card" style={{ padding: 20 }}>
            <div className="row between" style={{ marginBottom: 16 }}>
              <button onClick={() => setMonth(new Date(year, m - 1, 1))} style={{ padding: 6 }}><ChevronLeft size={20} color="var(--text-2)" /></button>
              <span className="t-section">{monthName}</span>
              <button onClick={() => setMonth(new Date(year, m + 1, 1))} style={{ padding: 6 }}><ChevronRight size={20} color="var(--text-2)" /></button>
            </div>
            <div className="cal-grid" style={{ marginBottom: 8 }}>
              {WEEK_LABELS.map((d, i) => <div key={i} className="t-caption" style={{ textAlign: 'center' }}>{d}</div>)}
            </div>
            <div className="cal-grid">
              {Array.from({ length: firstDow }).map((_, i) => <div key={'e' + i} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1
                const key = todayKey(new Date(year, m, day))
                const isSelected = key === selKey
                const isPeriod = periodDays.has(key)
                const isExpected = !isPeriod && key === next
                return (
                  <div key={day} className={`cal-day ${isExpected ? 'cal-expected' : ''}`} role="button" data-day={key}
                    aria-label={`${prettyDate(key)}${eventDays.has(key) ? ', event' : ''}${isPeriod ? ', period started' : ''}${isExpected ? ', period expected' : ''}`}
                    onClick={() => { setDate(parseKey(key)); haptic() }}
                    style={{
                      background: isSelected ? 'var(--purple)' : isPeriod ? 'var(--pink)' : key === today ? 'var(--purple-light)' : 'transparent',
                      boxShadow: isSelected && isPeriod ? '0 0 0 3px var(--pink)' : 'none',
                      color: isSelected || isPeriod ? '#fff' : key > today ? 'var(--placeholder)' : 'var(--text)',
                      cursor: 'pointer',
                    }}>
                    {day}
                    {eventDays.has(key) && <span className="cal-dot" style={{ background: isSelected || isPeriod ? '#fff' : 'var(--purple)' }} />}
                  </div>
                )
              })}
            </div>
            <div className="row rep-legend" style={{ margin: '16px 0 0' }}>
              <span><i style={{ width: 7, height: 7, borderRadius: 9, background: 'var(--purple)', borderColor: 'var(--purple)' }} />Event</span>
              {cycle.periods.length > 0 && <>
                <span><i style={{ background: 'var(--pink)', borderColor: 'var(--pink)' }} />Period started</span>
                <span><i style={{ border: '1.5px dashed var(--pink)' }} />Expected (estimate)</span>
              </>}
            </div>
          </div>

          {/* Daily activities for the selected day — stays on Calendar */}
          <DailyView date={date} habits={active} log={log} todos={todos} goals={goals} planner={planner}
            period={cycle.periods.find(p => p.start === selKey)} expected={next === selKey && !periodDays.has(selKey)} cycleLength={cycle.cycleLength}
            onToggleHabitOn={onToggleHabitOn} onToggleTodo={onToggleTodo} onOpenHabit={onOpenHabit}
            onEditEvent={onEditEvent} onOpenPlanner={() => setView('day')} onOpenCycle={onOpenCycle} />
        </>
      ) : (
        <PlannerTimeline planner={planner} date={date} setDate={setDate}
          onAdd={onAddEvent} onEditEvent={onEditEvent} onLongEvent={onLongEvent} />
      )}
    </div>
  )
}

function DailyView({ date, habits, log, todos, goals, planner, period, expected, cycleLength,
  onToggleHabitOn, onToggleTodo, onOpenHabit, onEditEvent, onOpenPlanner, onOpenCycle }) {
  const dKey = todayKey(date)
  const label = date.toLocaleDateString('default', { weekday: 'long', month: 'long', day: 'numeric' })
  const dayHabits = habits.filter(h => !h.paused && scheduledOn(h, date))
  const dayTodos = (todos || []).filter(t => t.due === dKey)
  const dayGoals = (goals || []).filter(g => g.target === dKey)
  const dayEvents = (planner || []).filter(e => e.date === dKey).sort(byStart)
  const nothing = !dayHabits.length && !dayTodos.length && !dayGoals.length && !dayEvents.length && !period && !expected

  return (
    <div id="day-view" style={{ marginTop: 20 }}>
      <div className="section-head">
        <span className="t-section">{label}</span>
        <button onClick={onOpenPlanner} className="t-label" style={{ color: 'var(--purple)' }}>Plan day</button>
      </div>

      {nothing && (
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <p className="t-help">Nothing tracked for this day.</p>
        </div>
      )}

      {(period || expected) && (
        <div className={`habit-card ${expected ? 'cal-expected' : ''}`} role="button" onClick={onOpenCycle}>
          <div className="habit-icon" style={{ background: 'var(--pink-soft)' }}><Droplet size={22} color="var(--pink)" /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="t-habit">{period ? 'First day of period' : 'Period expected'}</div>
            <div className="t-caption">{period ? 'Recorded' : `Estimate, based on a ${cycleLength}-day cycle`}</div>
          </div>
        </div>
      )}

      {dayEvents.length > 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
          <div className="t-label" style={{ marginBottom: 8 }}>Schedule</div>
          {dayEvents.map(e => (
            <div key={e.id} className="row" style={{ gap: 12, padding: '8px 4px' }} onClick={() => onEditEvent(e)} role="button">
              <span className="t-label" style={{ color: 'var(--text-2)', minWidth: 44 }}>{e.start}</span>
              <span style={{ width: 10, height: 10, borderRadius: 999, background: e.color }} />
              <span className="t-card" style={{ flex: 1, minWidth: 0 }}>{e.title}</span>
              <span className="t-caption">until {e.end}</span>
            </div>
          ))}
        </div>
      )}

      {dayHabits.length > 0 && (
        <>
          <div className="t-label" style={{ margin: '8px 4px' }}>Habits</div>
          {dayHabits.map(h => {
            const dn = isDone(h, log, dKey)
            const Icon = ICONS[h.icon] || ICONS.Droplets
            return (
              <div key={h.id} className="habit-card" style={{ opacity: dn ? 0.72 : 1 }} onClick={() => onOpenHabit(h)} role="button">
                <div className="habit-icon" style={{ background: h.color + '20' }}><Icon size={22} color={h.color} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="t-habit" style={{ textDecoration: dn ? 'line-through' : 'none' }}>{h.name}</div>
                  <div className="t-caption">{h.repeat}</div>
                </div>
                <button className={`check-btn ${dn ? 'done' : ''}`} onClick={(e) => { e.stopPropagation(); haptic(); onToggleHabitOn(h, dKey) }}
                  style={dn ? { background: h.color, borderColor: h.color } : {}}>
                  {dn ? <Check size={18} color="#fff" strokeWidth={3} /> : <Check size={16} color="var(--placeholder)" />}
                </button>
              </div>
            )
          })}
        </>
      )}

      {dayTodos.length > 0 && (
        <>
          <div className="t-label" style={{ margin: '12px 4px 8px' }}>To-dos</div>
          {dayTodos.map(t => (
            <div key={t.id} className="habit-card" style={{ opacity: t.done ? 0.6 : 1 }}>
              <button className={`check-btn ${t.done ? 'done' : ''}`} onClick={() => { haptic(); onToggleTodo(t) }}
                style={t.done ? { background: 'var(--purple)', borderColor: 'var(--purple)' } : {}}>
                {t.done ? <Check size={18} color="#fff" strokeWidth={3} /> : null}
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="t-habit" style={{ textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</div>
                {t.time ? <div className="t-caption">{t.time}</div> : null}
              </div>
            </div>
          ))}
        </>
      )}

      {dayGoals.length > 0 && (
        <>
          <div className="t-label" style={{ margin: '12px 4px 8px' }}>Goals due</div>
          {dayGoals.map(g => (
            <div key={g.id} className="card" style={{ padding: 14, marginBottom: 10, opacity: g.done ? 0.65 : 1 }}>
              <div className="row between" style={{ marginBottom: 8 }}>
                <span className="t-card" style={{ fontWeight: 600 }}>{g.done ? '✓ ' : ''}{g.title}</span>
                <span className="t-label">{g.done ? 'Done' : (g.progress || 0) + '%'}</span>
              </div>
              <div className="pbar"><i style={{ width: (g.done ? 100 : g.progress || 0) + '%', background: g.done ? 'var(--success)' : 'var(--purple)' }} /></div>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

