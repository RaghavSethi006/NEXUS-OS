import { useCallback, useEffect, useState } from 'react'
import type { AppProps } from '@/apps/types'
import { engineBaseUrl } from '@/shell/engineConfig'
import { emitDataChanged, subscribeDataChanged } from '@/shell/events/bus'
import { sizeDims } from '@/wm/layout'
import './calendar.css'

const WDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

interface ReminderItem {
  id: string
  title: string
  due_at: string
  completed: boolean
}

interface EventItem {
  id: string
  title: string
  date: string
  start_time?: string
}

const inTest = Boolean(import.meta.env.VITEST || import.meta.env.MODE === 'test')

function toDateStr(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0')
  const d = String(day).padStart(2, '0')
  return `${year}-${m}-${d}`
}

export function CalendarApp({ size, mode }: AppProps) {
  const [offset, setOffset] = useState(0)
  const full = mode === 'fullscreen'
  const { w, h } = sizeDims(size)
  const isTiny = w === 1 && h === 1
  useEffect(() => {
    if (isTiny) setOffset(0)
  }, [isTiny])

  const [, setNowTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setNowTick((n) => n + 1), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const now = new Date()
  const today = now.getDate()
  const view = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate()
  const first = view.getDay()
  const month = view.toLocaleString(undefined, { month: 'long' })
  const year = view.getFullYear()
  const isNow = offset === 0

  const [selectedDay, setSelectedDay] = useState<number>(today)
  const [reminders, setReminders] = useState<ReminderItem[]>([])
  const [events, setEvents] = useState<EventItem[]>([])
  const [newTitle, setNewTitle] = useState('')
  const [newKind, setNewKind] = useState<'event' | 'reminder'>('event')

  const selectedDate = toDateStr(view.getFullYear(), view.getMonth(), Math.min(selectedDay, days))
  const baseUrl = engineBaseUrl().replace(/\/$/, '')

  const loadSchedule = useCallback(async () => {
    if (inTest) return
    try {
      const [rRes, eRes] = await Promise.all([
        fetch(`${baseUrl}/api/v1/reminders`),
        fetch(`${baseUrl}/api/v1/events`),
      ])
      if (rRes.ok) {
        const rJson = (await rRes.json()) as { reminders?: ReminderItem[] }
        setReminders(rJson.reminders ?? [])
      }
      if (eRes.ok) {
        const eJson = (await eRes.json()) as { events?: EventItem[] }
        setEvents(eJson.events ?? [])
      }
    } catch {
      /* offline */
    }
  }, [baseUrl])

  useEffect(() => {
    if (!isTiny && !(h === 1 && w >= 2 && !full)) {
      void loadSchedule()
    }
    return subscribeDataChanged('calendar', () => {
      if (!isTiny && !(h === 1 && w >= 2 && !full)) {
        void loadSchedule()
      }
    })
  }, [isTiny, h, w, full, loadSchedule])

  const addEntry = async () => {
    const clean = newTitle.trim()
    if (!clean) return
    try {
      if (newKind === 'event') {
        await fetch(`${baseUrl}/api/v1/events`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: clean, date: selectedDate, start_time: '09:00' }),
        })
      } else {
        await fetch(`${baseUrl}/api/v1/reminders`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: clean, due_at: `${selectedDate}T09:00` }),
        })
      }
      setNewTitle('')
      await loadSchedule()
      emitDataChanged('notifications')
    } catch {
      /* offline */
    }
  }

  const toggleReminder = async (r: ReminderItem) => {
    try {
      await fetch(`${baseUrl}/api/v1/reminders/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ completed: !r.completed }),
      })
      await loadSchedule()
    } catch {
      /* ignore */
    }
  }

  const deleteEntry = async (kind: 'event' | 'reminder', id: string) => {
    try {
      await fetch(`${baseUrl}/api/v1/${kind === 'event' ? 'events' : 'reminders'}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      await loadSchedule()
    } catch {
      /* ignore */
    }
  }

  if (isTiny && !full) {
    return (
      <div className="w-cal" data-view="day">
        <span className="w-cal-wday">{now.toLocaleString(undefined, { weekday: 'long' })}</span>
        <span className="w-cal-big">{today}</span>
        <span className="w-cal-sub">
          {month} {year}
        </span>
      </div>
    )
  }

  const cells: Array<number | null> = [...Array<null>(first), ...Array.from({ length: days }, (_, i) => i + 1)]

  if (h === 1 && w >= 2 && !full) {
    return (
      <div className="w-cal" data-view="mini">
        <span className="w-cal-head">
          {month} {year}
          {!isNow && (
            <button type="button" className="w-cal-today" aria-label="back to today" onClick={() => setOffset(0)}>
              today
            </button>
          )}
        </span>
        <div className="w-cal-grid" data-mini>
          {WDAYS.map((d, i) => (
            <span key={`w${i}`} className="w-cal-w">
              {d}
            </span>
          ))}
          {cells.map((d, i) => (
            <span key={i} className="w-cal-d" data-today={(d === today && isNow) || undefined}>
              {d ?? ''}
            </span>
          ))}
        </div>
      </div>
    )
  }

  const dayEvents = events.filter((e) => e.date === selectedDate)
  const dayReminders = reminders.filter((r) => r.due_at.startsWith(selectedDate))

  return (
    <div className="w-cal" data-view={full ? 'full' : 'month'}>
      <div className="w-cal-nav">
        <button type="button" className="w-cal-step" aria-label="previous month" onClick={() => setOffset((o) => o - 1)}>
          ‹
        </button>
        <span className="w-cal-head">
          {month} {year}
        </span>
        <button type="button" className="w-cal-step" aria-label="next month" onClick={() => setOffset((o) => o + 1)}>
          ›
        </button>
      </div>
      <div className="w-cal-body">
        <div className="w-cal-grid">
          {WDAYS.map((d, i) => (
            <span key={`w${i}`} className="w-cal-w">
              {d}
            </span>
          ))}
          {cells.map((d, i) => {
            if (!d) return <span key={i} className="w-cal-d" />
            const iso = toDateStr(view.getFullYear(), view.getMonth(), d)
            const hasItems = events.some((e) => e.date === iso) || reminders.some((r) => r.due_at.startsWith(iso))
            return (
              <button
                key={i}
                type="button"
                className="w-cal-d w-cal-day-btn"
                data-today={(d === today && isNow) || undefined}
                data-selected={d === selectedDay || undefined}
                data-has={hasItems || undefined}
                onClick={() => setSelectedDay(d)}
              >
                {d}
              </button>
            )
          })}
        </div>

        <aside className="w-cal-agenda" aria-label="selected date schedule">
          <div className="w-cal-agenda-head">{selectedDate}</div>
          <div className="w-cal-add">
            <input
              type="text"
              className="nx-input w-cal-input"
              aria-label="add event or reminder"
              placeholder="add item…"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addEntry()
              }}
            />
            <button
              type="button"
              className="w-cal-kind"
              onClick={() => setNewKind((k) => (k === 'event' ? 'reminder' : 'event'))}
            >
              {newKind}
            </button>
            <button type="button" className="w-cal-add-btn" onClick={() => void addEntry()}>
              +
            </button>
          </div>
          <ul className="w-cal-agenda-list">
            {dayEvents.map((ev) => (
              <li key={ev.id} className="w-cal-agenda-item">
                <span className="w-cal-tag">evt</span>
                <span>{ev.title}</span>
                <button type="button" className="w-cal-del" onClick={() => void deleteEntry('event', ev.id)}>
                  x
                </button>
              </li>
            ))}
            {dayReminders.map((r) => (
              <li key={r.id} className="w-cal-agenda-item" data-done={r.completed || undefined}>
                <button type="button" className="w-cal-tag" onClick={() => void toggleReminder(r)}>
                  {r.completed ? '[x]' : '[ ]'}
                </button>
                <span>{r.title}</span>
                <button type="button" className="w-cal-del" onClick={() => void deleteEntry('reminder', r.id)}>
                  x
                </button>
              </li>
            ))}
            {dayEvents.length === 0 && dayReminders.length === 0 && (
              <li className="w-cal-agenda-empty">nothing scheduled</li>
            )}
          </ul>
        </aside>
      </div>
    </div>
  )
}
