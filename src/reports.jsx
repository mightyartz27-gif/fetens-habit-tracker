import { useState, useRef, useLayoutEffect } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { ICONS, todayKey, parseKey, addDays, mondayDow, dayStatus, haptic, WEEK_LABELS, WEEK_LABELS_FULL } from './helpers'

/* ============================================================
   REPORTS — habit history. Week, Month and Year all read the same
   source (dayStatus in helpers), so they can never disagree.
   ============================================================ */
export default function Reports({ habits, log, today }) {
  const [range, setRange] = useState('Week')
  const [offset, setOffset] = useState(0) // months or years back from now
  const active = habits.filter(h => !h.archived)

  const now = parseKey(today)
  const shown = range === 'Month' ? new Date(now.getFullYear(), now.getMonth() + offset, 1)
    : new Date(now.getFullYear() + offset, 0, 1)
  const first = firstDayWithData(active, log, today)
  const canBack = range === 'Month' ? todayKey(shown) > first : shown.getFullYear() > Number(first.slice(0, 4))
  const label = range === 'Month'
    ? shown.toLocaleDateString('default', { month: 'long', year: 'numeric' })
    : String(shown.getFullYear())

  const pick = (r) => { setRange(r); setOffset(0); haptic() }
  const move = (n) => { setOffset(o => o + n); haptic() }

  return (
    <div className="fade-in">
      <h1 className="t-screen" style={{ marginBottom: 16, textAlign: 'center' }}>Statistics</h1>

      <div className="seg" style={{ marginBottom: 16 }}>
        {['Week', 'Month', 'Year'].map(r => (
          <button key={r} className={range === r ? 'active' : ''} onClick={() => pick(r)}>{r}</button>
        ))}
      </div>

      {active.length > 0 && range !== 'Week' && (
        <div className="row between" style={{ marginBottom: 12 }}>
          <button onClick={() => move(-1)} disabled={!canBack} aria-label="Previous" className="rep-nav"><ChevronLeft size={20} color="var(--text-2)" /></button>
          <span className="t-card" style={{ fontWeight: 600 }}>{label}</span>
          <button onClick={() => move(1)} disabled={offset === 0} aria-label="Next" className="rep-nav"><ChevronRight size={20} color="var(--text-2)" /></button>
        </div>
      )}

      {active.length > 0 && (
        <div className="row rep-legend">
          <span><i style={{ background: 'var(--purple)', borderColor: 'var(--purple)' }} />Done</span>
          <span><i />Not done</span>
          <span><i style={{ background: 'var(--rest)', borderColor: 'transparent' }} />Not planned</span>
        </div>
      )}

      {active.length === 0 && (
        <div className="card" style={{ padding: 36, textAlign: 'center' }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>🌸</div>
          <div className="t-section" style={{ marginBottom: 6 }}>No habits yet</div>
          <p className="t-help">Create a habit and your history will show up here.</p>
        </div>
      )}

      {active.map(h => (
        <HabitReportCard key={h.id} habit={h}>
          {range === 'Week' && <WeekCells habit={h} log={log} today={today} />}
          {range === 'Month' && <MonthCells habit={h} log={log} today={today} month={shown} />}
          {range === 'Year' && <YearCells habit={h} log={log} today={today} year={shown.getFullYear()} />}
        </HabitReportCard>
      ))}
    </div>
  )
}

function firstDayWithData(habits, log, today) {
  let first = today
  habits.forEach(h => {
    if (h.createdAt) { const k = todayKey(new Date(h.createdAt)); if (k < first) first = k }
    Object.keys(log[h.id] || {}).forEach(k => { if (k < first) first = k })
  })
  return first
}

function cellStyle(status, color) {
  if (status === 'done') return { background: color, borderColor: color, color: '#fff' }
  if (status === 'rest') return { background: 'var(--rest)', borderColor: 'transparent', color: 'var(--placeholder)' }
  if (status === 'future') return { opacity: 0.4, color: 'var(--placeholder)' }
  return { color: 'var(--text-2)' }
}

function HabitReportCard({ habit, children }) {
  const Icon = ICONS[habit.icon] || ICONS.Droplets
  const n = (habit.days || []).length
  const freqLabel = habit.repeat === 'Daily' ? 'Everyday'
    : habit.repeat === 'Specific Days' ? `${n} day${n === 1 ? '' : 's'} per week`
    : habit.repeat
  return (
    <div className="card" style={{ padding: 16, marginBottom: 14 }}>
      <div className="row between" style={{ marginBottom: 14, gap: 10 }}>
        <div className="row" style={{ gap: 10, minWidth: 0 }}>
          <div className="habit-icon" style={{ background: habit.color + '20', width: 32, height: 32, borderRadius: 10 }}>
            <Icon size={18} color={habit.color} />
          </div>
          <span className="t-habit" style={{ fontSize: 15 }}>{habit.name}</span>
        </div>
        <span className="t-caption" style={{ flexShrink: 0 }}>{freqLabel}</span>
      </div>
      {children}
    </div>
  )
}

/* Week: always all 7 days, Mon → Sun */
function WeekCells({ habit, log, today }) {
  const monday = addDays(today, -mondayDow(parseKey(today)))
  return (
    <div className="rep-week">
      {WEEK_LABELS_FULL.map((name, i) => {
        const key = addDays(monday, i)
        const st = dayStatus(habit, log, key, today)
        return (
          <div key={key} style={{ textAlign: 'center' }}>
            <div className="t-caption" style={{ fontSize: 11, marginBottom: 6 }}>{name}</div>
            <div className="rep-cell rep-cell-lg" data-day={key} data-status={st} style={cellStyle(st, habit.color)}>
              {st === 'done' && <Check size={15} color="#fff" strokeWidth={3} />}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* Month: a real calendar month — dates sit under their weekday */
function MonthCells({ habit, log, today, month }) {
  const y = month.getFullYear(), m = month.getMonth()
  const blanks = mondayDow(month)
  const count = new Date(y, m + 1, 0).getDate()
  return (
    <div className="rep-month">
      {WEEK_LABELS.map((d, i) => <div key={'h' + i} className="t-caption" style={{ fontSize: 11, textAlign: 'center' }}>{d}</div>)}
      {Array.from({ length: blanks }, (_, i) => <div key={'b' + i} />)}
      {Array.from({ length: count }, (_, i) => {
        const key = todayKey(new Date(y, m, i + 1))
        const st = dayStatus(habit, log, key, today)
        return (
          <div key={key} className="rep-cell rep-cell-sm" data-day={key} data-status={st}
            style={{ ...cellStyle(st, habit.color), ...(key === today && st !== 'done' ? { borderColor: 'var(--purple)' } : {}) }}>
            {i + 1}
          </div>
        )
      })}
    </div>
  )
}

/* Year: one square per day, one column per week (Monday on top) */
function YearCells({ habit, log, today, year }) {
  const scroller = useRef(null)
  const jan1 = new Date(year, 0, 1)
  const blanks = mondayDow(jan1)
  const count = new Date(year, 1, 29).getMonth() === 1 ? 366 : 365
  const days = Array.from({ length: count }, (_, i) => todayKey(new Date(year, 0, 1 + i)))
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(year, i, 1)
    const dayOfYear = days.indexOf(todayKey(d))
    return { col: Math.floor((blanks + dayOfYear) / 7) + 1, name: d.toLocaleDateString('default', { month: 'short' }) }
  })

  // The year is wider than the phone: open it on the current week,
  // not on January (which left the recent, filled weeks off-screen).
  useLayoutEffect(() => {
    const box = scroller.current
    const cell = box.querySelector(`[data-day="${today}"]`)
    box.scrollLeft = cell ? cell.offsetLeft + cell.offsetWidth + 24 - box.clientWidth : box.scrollWidth
  }, [today, year])

  return (
    <div className="row" style={{ alignItems: 'flex-end', gap: 6 }}>
      <div className="rep-year-days">{WEEK_LABELS.map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="rep-year-scroll" ref={scroller}>
        <div className="rep-year-months">
          {months.map(mo => <span key={mo.col} style={{ gridColumn: `${mo.col} / span 4` }}>{mo.name}</span>)}
        </div>
        <div className="rep-year">
          {Array.from({ length: blanks }, (_, i) => <div key={'b' + i} />)}
          {days.map(key => {
            const st = dayStatus(habit, log, key, today)
            return <div key={key} className="rep-cell rep-cell-xs" data-day={key} data-status={st} style={cellStyle(st, habit.color)} />
          })}
        </div>
      </div>
    </div>
  )
}
