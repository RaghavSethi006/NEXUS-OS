import { useCallback, useEffect, useState } from 'react'
import { Badge, Button, Input } from '@/ui'
import { engineBaseUrl } from '@/shell/engineConfig'
import { sizeDims } from '@/wm/layout'
import type { AppProps } from '@/apps/types'
import './weather.css'

interface ForecastDay {
  date: string
  temp_max_c: number
  temp_min_c: number
  condition: string
  precip_prob: number
}

interface WeatherReport {
  location: string
  resolved_name: string
  temperature_c: number
  feels_like_c: number
  condition: string
  humidity: number
  wind_kph: number
  updated_at: string
  source: 'live' | 'fallback'
  notice?: string
  forecast: ForecastDay[]
}

interface BriefingItem {
  id: string
  title: string
  when: string
  kind: 'reminder' | 'event'
}

const LOC_KEY = 'nexus-weather-location-v1'
const UNIT_KEY = 'nexus-weather-unit-v1'

function toDisplayTemp(celsius: number, unit: 'C' | 'F'): string {
  const v = unit === 'F' ? Math.round((celsius * 9) / 5 + 32) : Math.round(celsius)
  return `${v}°${unit}`
}

export function WeatherApp({ size, mode }: AppProps) {
  const { w, h } = sizeDims(size)
  const tiny = w === 1 && h === 1 && mode !== 'fullscreen'
  const wide = w >= 2 && h >= 2 || mode === 'fullscreen'

  const [location, setLocation] = useState<string>(() => {
    try {
      return localStorage.getItem(LOC_KEY) || 'San Francisco'
    } catch {
      return 'San Francisco'
    }
  })
  const [draft, setDraft] = useState(location)
  const [unit, setUnit] = useState<'C' | 'F'>(() => {
    try {
      return localStorage.getItem(UNIT_KEY) === 'F' ? 'F' : 'C'
    } catch {
      return 'C'
    }
  })
  const [report, setReport] = useState<WeatherReport | null>(null)
  const [briefing, setBriefing] = useState<BriefingItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const baseUrl = engineBaseUrl().replace(/\/$/, '')

  const load = useCallback(
    async (city: string) => {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(`${baseUrl}/api/v1/weather?location=${encodeURIComponent(city)}`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = (await res.json()) as { weather: WeatherReport }
        setReport(json.weather)
        const [rRes, eRes] = await Promise.all([
          fetch(`${baseUrl}/api/v1/reminders`),
          fetch(`${baseUrl}/api/v1/events`),
        ])
        const todayIso = new Date().toISOString().slice(0, 10)
        const items: BriefingItem[] = []
        if (rRes.ok) {
          const rJson = (await rRes.json()) as { reminders?: Array<{ id: string; title: string; due_at: string; completed?: boolean }> }
          for (const r of rJson.reminders ?? []) {
            if (!r.completed) items.push({ id: r.id, title: r.title, when: r.due_at, kind: 'reminder' })
          }
        }
        if (eRes.ok) {
          const eJson = (await eRes.json()) as { events?: Array<{ id: string; title: string; date: string; start_time?: string }> }
          for (const ev of eJson.events ?? []) {
            if (ev.date >= todayIso) {
              items.push({ id: ev.id, title: ev.title, when: `${ev.date}${ev.start_time ? ` ${ev.start_time}` : ''}`, kind: 'event' })
            }
          }
        }
        setBriefing(items.slice(0, 5))
      } catch {
        setError('x weather service offline')
      } finally {
        setLoading(false)
      }
    },
    [baseUrl],
  )

  useEffect(() => {
    void load(location)
  }, [load, location])

  const commitCity = () => {
    const clean = draft.trim()
    if (!clean) return
    setLocation(clean)
    try {
      localStorage.setItem(LOC_KEY, clean)
    } catch {
      /* ignore */
    }
  }

  const toggleUnit = () => {
    const next = unit === 'C' ? 'F' : 'C'
    setUnit(next)
    try {
      localStorage.setItem(UNIT_KEY, next)
    } catch {
      /* ignore */
    }
  }

  if (tiny) {
    return (
      <div className="w-wx" data-view="compact">
        <span className="w-wx-city">{report?.resolved_name ?? location}</span>
        <button type="button" className="w-wx-temp-btn" onClick={toggleUnit} title="toggle °C / °F">
          {report ? toDisplayTemp(report.temperature_c, unit) : error ? '—' : '…'}
        </button>
        <span className="w-wx-cond">{report?.condition ?? error ?? 'loading'}</span>
      </div>
    )
  }

  return (
    <div className="w-wx" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-wx-head">
        <div className="w-wx-search">
          <Input
            aria-label="weather location"
            placeholder="city…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitCity()
            }}
          />
          <Button onClick={commitCity} disabled={loading}>
            go
          </Button>
        </div>
        <div className="w-wx-meta">
          <Button onClick={toggleUnit}>
            °{unit}
          </Button>
          {report?.source === 'fallback' && <Badge>offline fallback</Badge>}
        </div>
      </header>

      {error ? (
        <p className="w-wx-error">{error}</p>
      ) : report ? (
        <>
          <div className="w-wx-hero">
            <div className="w-wx-primary">
              <span className="w-wx-temp">{toDisplayTemp(report.temperature_c, unit)}</span>
              <div>
                <div className="w-wx-place">{report.resolved_name}</div>
                <div className="w-wx-cond">{report.condition}</div>
              </div>
            </div>
            <div className="w-wx-stats">
              <span>feels {toDisplayTemp(report.feels_like_c, unit)}</span>
              <span>humidity {report.humidity}%</span>
              <span>wind {report.wind_kph} km/h</span>
            </div>
          </div>

          {report.notice && <p className="w-wx-notice">{report.notice}</p>}

          {wide && (
            <div className="w-wx-lower">
              <div className="w-wx-forecast">
                {report.forecast.map((day) => (
                  <div key={day.date} className="w-wx-day">
                    <span className="w-wx-day-date">{day.date.slice(5)}</span>
                    <span className="w-wx-day-cond">{day.condition}</span>
                    <span className="w-wx-day-range">
                      {toDisplayTemp(day.temp_max_c, unit)} / {toDisplayTemp(day.temp_min_c, unit)}
                    </span>
                    <span className="w-wx-day-rain">{day.precip_prob}% precip</span>
                  </div>
                ))}
              </div>

              <div className="w-wx-briefing">
                <div className="w-wx-brief-title">daily briefing</div>
                {briefing.length === 0 ? (
                  <p className="w-wx-cond">no upcoming reminders or events.</p>
                ) : (
                  <ul className="w-wx-brief-list">
                    {briefing.map((b) => (
                      <li key={b.id}>
                        <Badge tone={b.kind === 'event' ? 'accent' : 'default'}>{b.kind}</Badge>
                        <span>{b.title}</span>
                        <span className="w-wx-brief-when">{b.when}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="w-wx-cond">fetching forecast…</p>
      )}
    </div>
  )
}
