import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Select, type SelectOption } from '@/ui'
import type { AppProps } from '@/apps/types'
import { sizeDims } from '@/wm/layout'
import { engineBaseUrl } from '@/shell/engineConfig'
import './globe.css'

export interface CityMarker {
  id: string
  name: string
  lat: number
  lon: number
  tz: string
}

const CITIES: CityMarker[] = [
  { id: 'sf', name: 'San Francisco', lat: 37.77, lon: -122.42, tz: 'America/Los_Angeles' },
  { id: 'nyc', name: 'New York', lat: 40.71, lon: -74.01, tz: 'America/New_York' },
  { id: 'sp', name: 'São Paulo', lat: -23.55, lon: -46.63, tz: 'America/Sao_Paulo' },
  { id: 'lon', name: 'London', lat: 51.51, lon: -0.13, tz: 'Europe/London' },
  { id: 'ber', name: 'Berlin', lat: 52.52, lon: 13.4, tz: 'Europe/Berlin' },
  { id: 'dxb', name: 'Dubai', lat: 25.2, lon: 55.27, tz: 'Asia/Dubai' },
  { id: 'tyo', name: 'Tokyo', lat: 35.68, lon: 139.69, tz: 'Asia/Tokyo' },
  { id: 'syd', name: 'Sydney', lat: -33.87, lon: 151.21, tz: 'Australia/Sydney' },
]

// Simplified continental outlines ([lat, lon] polygons) for orthographic 3D projection.
const LANDMASSES: Array<Array<[number, number]>> = [
  // North America
  [
    [68, -162], [70, -135], [60, -95], [52, -58], [44, -66], [30, -81], [25, -80], [21, -90],
    [15, -86], [9, -79], [16, -98], [24, -110], [34, -120], [49, -125], [60, -148], [68, -162],
  ],
  // South America
  [
    [11, -74], [9, -62], [0, -50], [-6, -35], [-23, -42], [-38, -57], [-54, -68], [-50, -75],
    [-34, -72], [-18, -71], [-5, -81], [11, -74],
  ],
  // Europe
  [
    [36, -9], [43, -9], [48, -4], [54, 8], [58, 5], [70, 24], [66, 40], [54, 38],
    [45, 30], [41, 29], [38, 22], [40, 15], [43, 5], [36, -5], [36, -9],
  ],
  // Africa
  [
    [36, -6], [34, 10], [31, 32], [12, 44], [11, 51], [-2, 41], [-18, 36], [-34, 26],
    [-34, 18], [-15, 12], [4, 9], [5, -8], [15, -17], [28, -13], [36, -6],
  ],
  // Asia
  [
    [70, 40], [72, 100], [66, 170], [55, 160], [42, 132], [35, 129], [22, 114], [10, 105],
    [2, 103], [16, 96], [22, 91], [8, 77], [24, 67], [26, 56], [30, 48], [40, 35], [55, 40], [70, 40],
  ],
  // Australia
  [
    [-12, 130], [-14, 142], [-25, 153], [-37, 150], [-38, 141], [-32, 132], [-34, 115], [-21, 114], [-12, 130],
  ],
]

function deg2rad(d: number) {
  return (d * Math.PI) / 180
}

function project(lat: number, lon: number, rotLon: number, rotLat: number, r: number, cx: number, cy: number) {
  const phi = deg2rad(lat)
  const lam = deg2rad(lon - rotLon)
  const phi0 = deg2rad(rotLat)

  const cosC = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(lam)
  const x = cx + r * Math.cos(phi) * Math.sin(lam)
  const y = cy - r * (Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(lam))
  return { x, y, visible: cosC >= 0, z: cosC }
}

function haversineKm(a: CityMarker, b: CityMarker): number {
  const R = 6371
  const dLat = deg2rad(b.lat - a.lat)
  const dLon = deg2rad(b.lon - a.lon)
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(deg2rad(a.lat)) * Math.cos(deg2rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return Math.round(2 * R * Math.asin(Math.sqrt(s)))
}

function localTimeIn(tz: string): string {
  try {
    return new Intl.DateTimeFormat([], {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    }).format(new Date())
  } catch {
    return '—'
  }
}

export function GlobeApp({ size, mode }: AppProps) {
  const { w, h } = sizeDims(size)
  const compact = w <= 1 && h <= 1 && mode !== 'fullscreen'

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [rotLon, setRotLon] = useState(-35)
  const [rotLat, setRotLat] = useState(22)
  const [zoom, setZoom] = useState(1)
  const [spinning, setSpinning] = useState(true)
  const [selectedId, setSelectedId] = useState('sf')
  const [wxSummary, setWxSummary] = useState<string | null>(null)
  const dragRef = useRef<{ x: number; y: number; lon: number; lat: number } | null>(null)

  const selected = useMemo(() => CITIES.find((c) => c.id === selectedId) ?? CITIES[0], [selectedId])
  const home = CITIES[0]

  useEffect(() => {
    if (!spinning) return
    const id = window.setInterval(() => {
      setRotLon((prev) => ((prev + 0.4 + 180) % 360) - 180)
    }, 50)
    return () => window.clearInterval(id)
  }, [spinning])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const css = getComputedStyle(document.documentElement)
    const ink = css.getPropertyValue('--ink').trim() || '#26261f'
    const muted = css.getPropertyValue('--muted').trim() || '#6b685f'
    const line = css.getPropertyValue('--line').trim() || '#dcd8ce'
    const surface = css.getPropertyValue('--surface').trim() || '#fdfcfa'
    const accent = css.getPropertyValue('--accent').trim() || '#2f6b62'

    const width = canvas.width
    const height = canvas.height
    const cx = width / 2
    const cy = height / 2
    const r = Math.min(width, height) * 0.42 * zoom

    ctx.clearRect(0, 0, width, height)

    // Globe sphere disk
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = surface
    ctx.fill()
    ctx.strokeStyle = line
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.clip()

    // Graticule lines
    ctx.strokeStyle = line
    ctx.lineWidth = 0.6
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath()
      let started = false
      for (let lon = -180; lon <= 180; lon += 6) {
        const p = project(lat, lon, rotLon, rotLat, r, cx, cy)
        if (p.visible) {
          if (!started) {
            ctx.moveTo(p.x, p.y)
            started = true
          } else {
            ctx.lineTo(p.x, p.y)
          }
        } else {
          started = false
        }
      }
      ctx.stroke()
    }
    for (let lon = -150; lon <= 180; lon += 30) {
      ctx.beginPath()
      let started = false
      for (let lat = -85; lat <= 85; lat += 5) {
        const p = project(lat, lon, rotLon, rotLat, r, cx, cy)
        if (p.visible) {
          if (!started) {
            ctx.moveTo(p.x, p.y)
            started = true
          } else {
            ctx.lineTo(p.x, p.y)
          }
        } else {
          started = false
        }
      }
      ctx.stroke()
    }

    // Continents
    ctx.fillStyle = `${accent}28`
    ctx.strokeStyle = accent
    ctx.lineWidth = 1
    for (const poly of LANDMASSES) {
      ctx.beginPath()
      let any = false
      for (let i = 0; i < poly.length; i++) {
        const p = project(poly[i][0], poly[i][1], rotLon, rotLat, r, cx, cy)
        if (!any) {
          ctx.moveTo(p.x, p.y)
          any = true
        } else {
          ctx.lineTo(p.x, p.y)
        }
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }

    // Night-side solar shadow shading (approximate solar sub-longitude from UTC hour)
    const now = new Date()
    const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60
    const sunLon = (12 - utcHours) * 15
    const sunProj = project(15, sunLon, rotLon, rotLat, r, cx, cy)
    const grad = ctx.createRadialGradient(
      sunProj.visible ? sunProj.x : cx - (sunProj.x - cx),
      sunProj.visible ? sunProj.y : cy - (sunProj.y - cy),
      r * 0.25,
      cx,
      cy,
      r * 1.15,
    )
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(1, 'rgba(20,24,22,0.12)')
    ctx.fillStyle = grad
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)

    // City markers
    ctx.font = '10px monospace'
    for (const city of CITIES) {
      const p = project(city.lat, city.lon, rotLon, rotLat, r, cx, cy)
      if (!p.visible) continue
      const isSel = city.id === selected.id
      ctx.beginPath()
      ctx.arc(p.x, p.y, isSel ? 4.5 : 3, 0, Math.PI * 2)
      ctx.fillStyle = isSel ? accent : ink
      ctx.fill()
      ctx.fillStyle = isSel ? accent : muted
      ctx.fillText(city.name, p.x + 6, p.y + 3)
    }

    ctx.restore()
  }, [rotLon, rotLat, zoom, selected])

  const focusCity = (id: string) => {
    setSelectedId(id)
    setWxSummary(null)
    const target = CITIES.find((c) => c.id === id)
    if (target) {
      setSpinning(false)
      setRotLon(target.lon)
      setRotLat(target.lat * 0.65)
    }
  }

  const checkWeather = async () => {
    setWxSummary('checking weather…')
    try {
      const res = await fetch(
        `${engineBaseUrl().replace(/\/$/, '')}/api/v1/weather?location=${encodeURIComponent(selected.name)}`,
      )
      if (!res.ok) {
        setWxSummary('x weather unavailable')
        return
      }
      const data = (await res.json()) as {
        weather: { temperature_c: number; condition: string; wind_kph: number }
      }
      setWxSummary(`${data.weather.temperature_c}°C · ${data.weather.condition} · ${data.weather.wind_kph} km/h`)
    } catch {
      setWxSummary('x engine offline')
    }
  }

  const cityOptions: SelectOption[] = CITIES.map((c) => ({ value: c.id, label: c.name }))

  return (
    <div className="w-globe" data-view={compact ? 'compact' : 'full'}>
      <header className="w-globe-head">
        <Select label="select city" value={selected.id} options={cityOptions} onChange={focusCity} />
        <div className="w-globe-controls">
          <Button onClick={() => setSpinning((v) => !v)}>{spinning ? 'pause' : 'spin'}</Button>
          {!compact && (
            <>
              <Button onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}>−</Button>
              <Button onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}>+</Button>
            </>
          )}
        </div>
      </header>

      <div className="w-globe-stage">
        <canvas
          ref={canvasRef}
          width={compact ? 180 : 320}
          height={compact ? 140 : 240}
          className="w-globe-canvas"
          aria-label="interactive 3D earth globe"
          onPointerDown={(e) => {
            setSpinning(false)
            dragRef.current = { x: e.clientX, y: e.clientY, lon: rotLon, lat: rotLat }
          }}
          onPointerMove={(e) => {
            const d = dragRef.current
            if (!d) return
            setRotLon(d.lon - (e.clientX - d.x) * 0.5)
            setRotLat(Math.max(-75, Math.min(75, d.lat + (e.clientY - d.y) * 0.4)))
          }}
          onPointerUp={() => {
            dragRef.current = null
          }}
          onPointerLeave={() => {
            dragRef.current = null
          }}
        />
      </div>

      <footer className="w-globe-foot">
        <div className="w-globe-facts">
          <Badge tone="accent">{selected.name}</Badge>
          <span>{localTimeIn(selected.tz)}</span>
          {!compact && (
            <span>
              {selected.lat.toFixed(1)}°, {selected.lon.toFixed(1)}° · {haversineKm(home, selected)} km from {home.name}
            </span>
          )}
        </div>
        {!compact && (
          <div className="w-globe-wx">
            <Button onClick={() => void checkWeather()}>weather</Button>
            {wxSummary && <span className="w-globe-wx-text">{wxSummary}</span>}
          </div>
        )}
      </footer>
    </div>
  )
}
