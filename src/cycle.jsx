import { useState } from 'react'
import { Droplet, Minus, Plus, Pencil } from 'lucide-react'
import { todayKey, addDays, diffDays, prettyDate, uid, haptic } from './helpers'
import { Sheet, Field, useLongPress } from './features'
import { EmptyCard } from './pages'

/* ============================================================
   CYCLE — first-day-of-period log and next-period estimate
   Recorded dates live in cycle.periods. The estimate is never stored:
   it is always computed from the latest recorded date, so it can't go stale.
   ============================================================ */
export const CYCLE_MIN = 20, CYCLE_MAX = 45

export function cycleInfo(cycle, today = todayKey()) {
  const periods = [...cycle.periods].sort((a, b) => b.start.localeCompare(a.start)) // newest first
  const last = periods[0] || null
  // real cycle lengths between recorded dates (ignore gaps that are clearly a missed log)
  const lengths = periods.slice(0, -1).map((p, i) => diffDays(periods[i + 1].start, p.start))
  const usable = lengths.filter(n => n >= 15 && n <= 60).slice(0, 6)
  const average = usable.length ? Math.round(usable.reduce((a, b) => a + b, 0) / usable.length) : null
  const next = last ? addDays(last.start, cycle.cycleLength) : null
  const daysLeft = next ? diffDays(today, next) : null
  return {
    periods, last, lengths, average, next, daysLeft,
    cycleDay: last ? diffDays(last.start, today) + 1 : null,
    near: daysLeft !== null && daysLeft <= cycle.remindDays,
  }
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

export function expectedText(daysLeft) {
  if (daysLeft > 0) return `Expected in ${plural(daysLeft, 'day')}`
  if (daysLeft === 0) return 'Expected today'
  return `Expected ${plural(-daysLeft, 'day')} ago`
}

/* Home reminder. Always shows the next date; highlighted when it's close. */
export function CycleReminder({ cycle, today, onOpen, onLogToday }) {
  const { last, next, daysLeft, near } = cycleInfo(cycle, today)
  if (!last) return null
  return (
    <div className="card" onClick={onOpen} role="button" data-near={near}
      style={{ padding: 14, marginBottom: 20, ...(near ? { background: 'var(--pink-soft)', borderColor: 'var(--pink)' } : {}) }}>
      <div className="row" style={{ gap: 12 }}>
        <div className="habit-icon" style={{ background: 'var(--pink-soft)', width: 40, height: 40 }}><Droplet size={20} color="var(--pink)" /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-card" style={{ fontWeight: 600 }}>
            {near ? (daysLeft > 0 ? `Your period may start in ${plural(daysLeft, 'day')}`
              : daysLeft === 0 ? 'Your period is expected today'
              : `Your period was expected ${plural(-daysLeft, 'day')} ago`) : 'Next period'}
          </div>
          <div className="t-caption">{prettyDate(next)}{near ? '' : ` · in ${plural(daysLeft, 'day')}`} · estimate</div>
        </div>
      </div>
      {near && (
        <button className="btn-ghost" style={{ width: '100%', marginTop: 12, color: 'var(--pink)', background: 'var(--card)' }}
          onClick={(e) => { e.stopPropagation(); onLogToday() }}>It started today</button>
      )}
    </div>
  )
}

/* More → Cycle */
export function CyclePage({ cycle, today, onLogToday, onLogDate, onEdit, onLongPress, onSettings }) {
  const { periods, last, lengths, average, next, daysLeft, cycleDay } = cycleInfo(cycle, today)
  const loggedToday = last?.start === today
  return (
    <div className="fade-in">
      <h1 className="t-screen" style={{ marginBottom: 20 }}>Cycle</h1>

      {!last && <EmptyCard emoji="🌷" title="No period recorded yet" text="Record the first day of your period to see when the next one is expected." />}

      {last && (
        <div className="card" style={{ padding: 20 }}>
          <div className="t-caption">Next period · estimate</div>
          <div className="t-screen" style={{ color: 'var(--pink)', margin: '4px 0' }}>{prettyDate(next)}</div>
          <p className="t-help">{expectedText(daysLeft)} · based on a {cycle.cycleLength}-day cycle</p>
          <div className="row between" style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <span className="t-label">Current cycle started {prettyDate(last.start)}</span>
            <span className="t-label" style={{ color: 'var(--purple)', flexShrink: 0 }}>Day {cycleDay}</span>
          </div>
        </div>
      )}

      <button className="btn-primary" style={{ marginTop: 16 }} disabled={loggedToday} onClick={onLogToday}>
        {loggedToday ? 'First day recorded for today' : 'Today is my first day of period'}
      </button>
      <button className="btn-ghost" style={{ width: '100%', marginTop: 10 }} onClick={onLogDate}>Record another date</button>

      <div className="section-head"><span className="t-section">Settings</span></div>
      <div className="card" style={{ padding: '4px 16px' }}>
        <Stepper label="Cycle length" value={cycle.cycleLength} min={CYCLE_MIN} max={CYCLE_MAX}
          onChange={(cycleLength) => onSettings({ cycleLength })} />
        <div style={{ borderTop: '1px solid var(--border)' }} />
        <Stepper label="Remind me before" value={cycle.remindDays} min={1} max={10}
          onChange={(remindDays) => onSettings({ remindDays })} />
      </div>
      {average && average !== cycle.cycleLength && average >= CYCLE_MIN && average <= CYCLE_MAX && (
        <div className="card row between" style={{ padding: 14, marginTop: 10, gap: 12, background: 'var(--lavender)' }}>
          <span className="t-help">Your recorded cycles average {average} days.</span>
          <button className="t-label" style={{ color: 'var(--purple)', flexShrink: 0 }} onClick={() => { haptic(); onSettings({ cycleLength: average }) }}>Use {average} days</button>
        </div>
      )}
      <p className="t-caption" style={{ marginTop: 10 }}>
        28 days is only a starting estimate. Everyone's cycle is different, and yours can vary. These dates stay on this phone and are not sent to the cloud.
      </p>

      {periods.length > 0 && (
        <>
          <div className="section-head"><span className="t-section">History</span></div>
          {periods.map((p, i) => (
            <PeriodRow key={p.id} period={p} note={i === 0 ? 'Current cycle' : `${lengths[i - 1]}-day cycle`} onEdit={onEdit} onLongPress={onLongPress} />
          ))}
          <p className="t-caption" style={{ textAlign: 'center' }}>Tap a date to correct it. Hold to delete.</p>
        </>
      )}
    </div>
  )
}

function PeriodRow({ period, note, onEdit, onLongPress }) {
  const lp = useLongPress(() => onLongPress(period))
  return (
    <div className="habit-card" role="button" {...lp.handlers} onClick={(e) => { if (!lp.suppressClick(e)) onEdit(period) }}>
      <div className="habit-icon" style={{ background: 'var(--pink-soft)' }}><Droplet size={22} color="var(--pink)" /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t-habit">{prettyDate(period.start)}</div>
        <div className="t-caption">{note}</div>
      </div>
      <Pencil size={16} color="var(--placeholder)" />
    </div>
  )
}

function Stepper({ label, value, min, max, onChange }) {
  const set = (v) => { if (v >= min && v <= max) { haptic(); onChange(v) } }
  return (
    <div className="row between" style={{ padding: '10px 0' }}>
      <span className="t-card">{label}</span>
      <div className="row" style={{ gap: 10 }}>
        <button className="check-btn" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => set(value - 1)}><Minus size={16} color="var(--purple)" /></button>
        <span className="t-label" style={{ minWidth: 56, textAlign: 'center' }}>{plural(value, 'day')}</span>
        <button className="check-btn" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => set(value + 1)}><Plus size={16} color="var(--purple)" /></button>
      </div>
    </div>
  )
}

/* Record / correct the first day of a period */
export function LogPeriod({ cycle, today, editing, defaultDate, onClose, onSave, onDelete }) {
  const [start, setStart] = useState(editing?.start || (defaultDate && defaultDate <= today ? defaultDate : today))
  const [error, setError] = useState('')
  const others = cycle.periods.filter(p => p.id !== editing?.id)
  const close = start && others.find(p => p.start !== start && Math.abs(diffDays(p.start, start)) < 15)

  const save = () => {
    if (!start) return setError('Choose a date.')
    if (start > today) return setError("This date is in the future. Record the day your period actually starts.")
    if (others.some(p => p.start === start)) return setError('This date is already recorded.')
    if (!onSave({ id: editing?.id || uid(), start, createdAt: editing?.createdAt || new Date().toISOString() })) {
      setError("Couldn't save on this phone. Free up some storage and try again.")
    }
  }

  return (
    <Sheet onClose={onClose} title={editing ? 'Correct the date' : 'First day of period'}>
      <Field label="First day">
        <input type="date" className="input" value={start} max={today} onChange={e => { setStart(e.target.value); setError('') }} />
      </Field>
      {close && !error && (
        <p className="t-help" style={{ marginBottom: 14 }}>
          You already recorded {prettyDate(close.start)}, very close to this date. If that one was wrong, correct it in the history instead of adding a new one.
        </p>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="btn-primary" onClick={save}>{editing ? 'Save changes' : 'Save'}</button>
      {editing && (
        <button className="btn-ghost" style={{ width: '100%', marginTop: 12, color: 'var(--error)' }} onClick={() => onDelete(editing)}>Delete this date</button>
      )}
    </Sheet>
  )
}
