import { useEffect, useRef, useState } from 'react'
import { AsciiMeter, Badge, Button } from '@/ui'
import { sizeDims } from '@/wm/layout'
import type { AppProps } from '@/apps/types'
import { getShellPreferences, setMasterVolume, subscribeShellPreferences } from '@/shell/preferences'
import { subscribeMediaCommand, type MediaCommand } from '@/shell/events/bus'
import './music.css'

export interface FocusTrack {
  id: string
  title: string
  subtitle: string
  mode: 'drone' | 'rain' | 'brown' | 'binaural'
}

const TRACKS: FocusTrack[] = [
  { id: 'drone', title: 'Warm Harmonic Drone', subtitle: '432 Hz fifth chord · steady focus', mode: 'drone' },
  { id: 'rain', title: 'Quiet Terminal Rain', subtitle: 'filtered pink noise · soft canopy', mode: 'rain' },
  { id: 'brown', title: 'Deep Brown Noise', subtitle: 'low-pass acoustic masking', mode: 'brown' },
  { id: 'binaural', title: 'Alpha Focus Pulse', subtitle: '200 Hz / 210 Hz gentle 10 Hz beat', mode: 'binaural' },
]

export function MusicApp({ size, mode }: AppProps) {
  const { w, h } = sizeDims(size)
  const tiny = w === 1 && h === 1 && mode !== 'fullscreen'

  const [trackIndex, setTrackIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [volume, setVolumeState] = useState(() => getShellPreferences().masterVolume)
  const [level, setLevel] = useState(0)

  const setVolume = (next: number) => {
    setVolumeState(next)
    setMasterVolume(next)
  }

  useEffect(() => {
    return subscribeShellPreferences(() => {
      setVolumeState(getShellPreferences().masterVolume)
    })
  }, [])

  const ctxRef = useRef<AudioContext | null>(null)
  const gainRef = useRef<GainNode | null>(null)
  const stopNodesRef = useRef<Array<() => void>>([])

  const track = TRACKS[trackIndex]

  const stopEngine = () => {
    for (const stop of stopNodesRef.current) stop()
    stopNodesRef.current = []
    setPlaying(false)
    setLevel(0)
  }

  const startEngine = (nextTrack: FocusTrack) => {
    for (const stop of stopNodesRef.current) stop()
    stopNodesRef.current = []

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) {
      setPlaying(false)
      return
    }
    const ctx = ctxRef.current ?? new AudioCtx()
    ctxRef.current = ctx
    if (ctx.state === 'suspended') void ctx.resume()

    const master = gainRef.current ?? ctx.createGain()
    master.gain.setValueAtTime(volume * 0.25, ctx.currentTime)
    master.connect(ctx.destination)
    gainRef.current = master

    if (nextTrack.mode === 'drone' || nextTrack.mode === 'binaural') {
      const freqs = nextTrack.mode === 'drone' ? [144, 216, 288] : [200, 210]
      for (const f of freqs) {
        const osc = ctx.createOscillator()
        const g = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = f
        g.gain.value = 0.28 / freqs.length
        osc.connect(g)
        g.connect(master)
        osc.start()
        stopNodesRef.current.push(() => {
          try {
            osc.stop()
            osc.disconnect()
          } catch {
            /* already stopped */
          }
        })
      }
    } else {
      const bufferSize = ctx.sampleRate * 2
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      let lastOut = 0
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1
        lastOut = (lastOut + 0.03 * white) / 1.03
        data[i] = lastOut * 2.5
      }
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = nextTrack.mode === 'rain' ? 1100 : 380
      src.connect(filter)
      filter.connect(master)
      src.start()
      stopNodesRef.current.push(() => {
        try {
          src.stop()
          src.disconnect()
        } catch {
          /* already stopped */
        }
      })
    }

    setPlaying(true)
  }

  useEffect(() => {
    if (gainRef.current && ctxRef.current) {
      gainRef.current.gain.setValueAtTime(volume * 0.25, ctxRef.current.currentTime)
    }
  }, [volume])

  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      setLevel(Math.min(1, Math.max(0.15, volume * (0.65 + Math.random() * 0.35))))
    }, 220)
    return () => window.clearInterval(id)
  }, [playing, volume])

  useEffect(() => () => stopEngine(), [])

  const togglePlay = () => {
    if (playing) stopEngine()
    else startEngine(track)
  }

  const selectTrack = (index: number) => {
    setTrackIndex(index)
    if (playing) startEngine(TRACKS[index])
  }

  const commandHandlerRef = useRef<(cmd: MediaCommand) => void>(() => {})
  commandHandlerRef.current = (cmd) => {
    const requestedIdx = cmd.track ? TRACKS.findIndex((t) => t.id === cmd.track || t.mode === cmd.track) : -1
    if (requestedIdx >= 0) {
      setTrackIndex(requestedIdx)
    }
    const targetTrack = requestedIdx >= 0 ? TRACKS[requestedIdx] : track
    switch (cmd.action) {
      case 'play':
        startEngine(targetTrack)
        break
      case 'pause':
        stopEngine()
        break
      case 'toggle':
        if (playing) stopEngine()
        else startEngine(targetTrack)
        break
      case 'next': {
        const nextIdx = (trackIndex + 1) % TRACKS.length
        setTrackIndex(nextIdx)
        if (playing) startEngine(TRACKS[nextIdx])
        break
      }
      case 'prev': {
        const prevIdx = (trackIndex - 1 + TRACKS.length) % TRACKS.length
        setTrackIndex(prevIdx)
        if (playing) startEngine(TRACKS[prevIdx])
        break
      }
    }
  }

  useEffect(() => {
    return subscribeMediaCommand((cmd) => commandHandlerRef.current(cmd))
  }, [])

  if (tiny) {
    return (
      <div className="w-music" data-view="compact">
        <span className="w-music-label">{track.title}</span>
        <Button variant={playing ? 'action' : 'default'} onClick={togglePlay}>
          {playing ? 'pause' : 'play'}
        </Button>
      </div>
    )
  }

  return (
    <div className="w-music" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-music-head">
        <div>
          <div className="w-music-title">{track.title}</div>
          <div className="w-music-sub">{track.subtitle}</div>
        </div>
        <Badge tone={playing ? 'accent' : 'default'}>{playing ? 'playing' : 'paused'}</Badge>
      </header>

      <div className="w-music-controls">
        <Button variant={playing ? 'action' : 'default'} onClick={togglePlay}>
          {playing ? 'pause' : 'play'}
        </Button>
        <Button onClick={() => selectTrack((trackIndex + 1) % TRACKS.length)}>
          next track
        </Button>
        <label className="w-music-vol">
          <span>vol</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            aria-label="audio volume"
            onChange={(e) => setVolume(Number(e.target.value))}
          />
        </label>
      </div>

      <AsciiMeter value={playing ? level : 0} label="output" />

      <ul className="w-music-list">
        {TRACKS.map((item, i) => (
          <li key={item.id}>
            <button
              type="button"
              className="w-music-track"
              data-active={i === trackIndex || undefined}
              onClick={() => selectTrack(i)}
            >
              <span>{i === trackIndex && playing ? '>' : '·'}</span>
              <span>{item.title}</span>
              <span className="w-music-track-sub">{item.mode}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
