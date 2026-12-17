import { useCallback, useEffect, useState } from 'react'
import { Badge, Button, EmptyState, Input, Label, Select, type SelectOption } from '@/ui'
import type { AppProps } from '@/apps/types'
import { sizeDims } from '@/wm/layout'
import { engineBaseUrl } from '@/shell/engineConfig'
import { subscribeDataChanged } from '@/shell/events/bus'
import './devices.css'

export interface DeviceItem {
  id: string
  name: string
  kind: 'light' | 'thermostat' | 'plug' | 'companion'
  room: string
  power: boolean
  level?: number
  status_label: string
  updated_at: string
}

export interface PairingRecord {
  code: string
  device_name: string
  platform: 'android' | 'ios' | 'desktop'
  status: 'pending' | 'paired'
  created_at: string
  expires_at: string
}

const PLATFORM_OPTIONS: SelectOption[] = [
  { value: 'android', label: 'android' },
  { value: 'ios', label: 'ios' },
  { value: 'desktop', label: 'desktop' },
]

export function DevicesApp({ size, mode }: AppProps) {
  const { w, h } = sizeDims(size)
  const compact = w <= 1 && h <= 1 && mode !== 'fullscreen'

  const [devices, setDevices] = useState<DeviceItem[]>([])
  const [pairings, setPairings] = useState<PairingRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [pairName, setPairName] = useState('Nexus Connect Phone')
  const [platform, setPlatform] = useState<'android' | 'ios' | 'desktop'>('android')

  const base = engineBaseUrl().replace(/\/$/, '')

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${base}/api/v1/devices`)
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as { devices: DeviceItem[]; pairings: PairingRecord[] }
      setDevices(data.devices ?? [])
      setPairings(data.pairings ?? [])
      setError(null)
    } catch {
      setError('x engine offline — unable to reach devices bridge')
    } finally {
      setLoading(false)
    }
  }, [base])

  useEffect(() => {
    void refresh()
    return subscribeDataChanged('devices', () => void refresh())
  }, [refresh])

  const patchDevice = async (id: string, patch: { power?: boolean; level?: number }) => {
    try {
      const res = await fetch(`${base}/api/v1/devices/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) return
      const data = (await res.json()) as { device: DeviceItem }
      setDevices((prev) => prev.map((d) => (d.id === id ? data.device : d)))
    } catch {
      setStatus('x failed to update device')
    }
  }

  const applyScene = async (scene: 'focus' | 'night' | 'away') => {
    try {
      const res = await fetch(`${base}/api/v1/devices/scenes/${scene}`, { method: 'POST' })
      if (!res.ok) return
      const data = (await res.json()) as { devices: DeviceItem[] }
      setDevices(data.devices ?? [])
      setStatus(`scene applied: ${scene}`)
    } catch {
      setStatus('x failed to apply scene')
    }
  }

  const createPair = async () => {
    try {
      const res = await fetch(`${base}/api/v1/devices/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ device_name: pairName.trim() || 'Companion Phone', platform }),
      })
      if (!res.ok) return
      const data = (await res.json()) as { pairing: PairingRecord }
      setPairings((prev) => [data.pairing, ...prev.slice(0, 9)])
      setStatus(`pairing code ${data.pairing.code} ready`)
    } catch {
      setStatus('x failed to generate pairing code')
    }
  }

  const confirmPair = async (code: string) => {
    try {
      const res = await fetch(`${base}/api/v1/devices/pair/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      if (!res.ok) return
      const data = (await res.json()) as { pairing: PairingRecord; devices: DeviceItem[] }
      setDevices(data.devices ?? [])
      setPairings((prev) => prev.map((p) => (p.code === code ? data.pairing : p)))
      setStatus(`paired ${data.pairing.device_name}`)
    } catch {
      setStatus('x pairing confirmation failed')
    }
  }

  const onlineCount = devices.filter((d) => d.power).length

  if (compact) {
    return (
      <div className="w-devices w-devices-compact">
        <div className="w-devices-count">{onlineCount}/{devices.length} on</div>
        <div className="w-devices-scene-row">
          <Button onClick={() => void applyScene('focus')}>focus</Button>
          <Button onClick={() => void applyScene('night')}>night</Button>
        </div>
        <span className="w-devices-meta">{status || (error ?? 'scenes ready')}</span>
      </div>
    )
  }

  return (
    <div className="w-devices" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-devices-head">
        <div className="w-devices-title-row">
          <Label>smart home &amp; companion bridge</Label>
          <Badge tone={onlineCount > 0 ? 'accent' : 'default'}>
            {onlineCount}/{devices.length} active
          </Badge>
        </div>
        <div className="w-devices-scene-row" aria-label="device scenes">
          <Button onClick={() => void applyScene('focus')}>scene: focus</Button>
          <Button onClick={() => void applyScene('night')}>night</Button>
          <Button onClick={() => void applyScene('away')}>away</Button>
        </div>
      </header>

      {error ? (
        <p className="w-devices-error" role="status">
          {error}
        </p>
      ) : null}

      {loading ? (
        <EmptyState hint="reading paired devices…" />
      ) : devices.length === 0 ? (
        <EmptyState hint="no devices registered" />
      ) : (
        <ul className="w-devices-list" aria-label="Device controls">
          {devices.map((dev) => (
            <li key={dev.id} className="w-devices-card" data-on={dev.power || undefined}>
              <div className="w-devices-card-top">
                <div className="w-devices-card-info">
                  <span className="w-devices-name">{dev.name}</span>
                  <span className="w-devices-sub">
                    {dev.room} · {dev.kind} · {dev.status_label}
                  </span>
                </div>
                <Button
                  variant={dev.power ? 'action' : 'default'}
                  aria-label={`toggle ${dev.name}`}
                  onClick={() => void patchDevice(dev.id, { power: !dev.power })}
                >
                  {dev.power ? 'on' : 'off'}
                </Button>
              </div>
              {typeof dev.level === 'number' ? (
                <label className="w-devices-slider">
                  <span>{dev.kind === 'thermostat' ? 'target °C' : 'level %'}</span>
                  <input
                    type="range"
                    min={dev.kind === 'thermostat' ? 15 : 0}
                    max={dev.kind === 'thermostat' ? 28 : 100}
                    value={dev.level}
                    aria-label={`${dev.name} level`}
                    onChange={(e) => void patchDevice(dev.id, { level: Number(e.target.value) })}
                  />
                  <span className="w-devices-val">
                    {dev.level}
                    {dev.kind === 'thermostat' ? '°C' : '%'}
                  </span>
                </label>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <section className="w-devices-pair" aria-label="Companion pairing">
        <Label>companion pairing (nexus connect)</Label>
        <div className="w-devices-pair-form">
          <Input
            aria-label="companion device name"
            value={pairName}
            onChange={(e) => setPairName(e.target.value)}
            placeholder="Phone or tablet name…"
          />
          <Select
            label="companion platform"
            value={platform}
            options={PLATFORM_OPTIONS}
            onChange={(v) => setPlatform(v as 'android' | 'ios' | 'desktop')}
          />
          <Button variant="action" onClick={() => void createPair()}>
            pair code
          </Button>
        </div>

        {pairings.length > 0 ? (
          <ul className="w-devices-pair-list">
            {pairings.slice(0, 3).map((p) => (
              <li key={p.code} className="w-devices-pair-row">
                <span className="w-devices-pair-code">{p.code}</span>
                <span className="w-devices-pair-name">
                  {p.device_name} ({p.platform})
                </span>
                {p.status === 'pending' ? (
                  <Button onClick={() => void confirmPair(p.code)}>confirm link</Button>
                ) : (
                  <Badge tone="accent">paired</Badge>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {status ? (
        <div className="w-devices-meta" role="status">
          {status}
        </div>
      ) : null}
    </div>
  )
}
