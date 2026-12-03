import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Select, useDesktopCommands } from '@/ui'
import { sizeDims } from '@/wm/layout'
import { useGesture } from '@/hooks/useGesture'
import {
  getGestureBindings,
  setGestureBinding,
  startVisionCamera,
  stopVisionCamera,
  triggerGesture,
  type GestureDesktopAction,
} from '@/vision'
import type { GestureName } from '@/vision/gestureClassifier'
import type { AppProps } from '@/apps/types'
import './vision.css'

const GESTURES: Array<{ id: GestureName; label: string }> = [
  { id: 'swipe_left', label: 'swipe left' },
  { id: 'swipe_right', label: 'swipe right' },
  { id: 'open_palm', label: 'open palm' },
  { id: 'closed_fist', label: 'closed fist' },
  { id: 'pinch', label: 'pinch' },
]

const ACTION_OPTIONS: Array<{ value: GestureDesktopAction; label: string }> = [
  { value: 'next_desktop', label: 'next desktop' },
  { value: 'prev_desktop', label: 'previous desktop' },
  { value: 'open_spotlight', label: 'open spotlight' },
  { value: 'tidy_desk', label: 'tidy desk' },
  { value: 'show_overview', label: 'overview' },
  { value: 'none', label: 'disabled' },
]

const EYE_BREAK_SECONDS = 20 * 60

export function VisionApp({ size, mode }: AppProps) {
  const commands = useDesktopCommands()
  const { w, h } = sizeDims(size)
  const tiny = w === 1 && h === 1 && mode !== 'fullscreen'

  const vision = useGesture()
  const [bindings, setBindings] = useState(getGestureBindings)
  const [eyeBreakOn, setEyeBreakOn] = useState(false)
  const [remaining, setRemaining] = useState(EYE_BREAK_SECONDS)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!eyeBreakOn) return
    const id = window.setInterval(() => {
      setRemaining((s) => (s <= 1 ? EYE_BREAK_SECONDS : s - 1))
    }, 1000)
    return () => window.clearInterval(id)
  }, [eyeBreakOn])

  useEffect(() => () => stopVisionCamera(), [])

  const toggleCamera = () => {
    if (vision.active) {
      stopVisionCamera()
    } else if (videoRef.current) {
      void startVisionCamera(videoRef.current, canvasRef.current)
    }
  }

  const updateBinding = (gesture: GestureName, action: GestureDesktopAction) => {
    setGestureBinding(gesture, action)
    setBindings(getGestureBindings())
  }

  const mins = String(Math.floor(remaining / 60)).padStart(2, '0')
  const secs = String(remaining % 60).padStart(2, '0')

  if (tiny) {
    return (
      <div className="w-vis" data-view="compact">
        <Badge tone={vision.active ? 'accent' : 'default'}>{vision.active ? 'camera on' : 'camera off'}</Badge>
        <span className="w-vis-stat">{vision.gesture ?? 'opt-in hand control'}</span>
        <button type="button" className="w-vis-btn" onClick={() => commands.fullscreen('vision')}>
          configure
        </button>
      </div>
    )
  }

  return (
    <div className="w-vis" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-vis-head">
        <div className="w-vis-status">
          <Badge tone={vision.active ? 'accent' : 'default'}>
            {vision.loading ? 'starting…' : vision.active ? 'tracking active' : 'camera off (opt-in)'}
          </Badge>
          {vision.gesture && (
            <span className="w-vis-detected">
              {vision.gesture} ({Math.round(vision.confidence * 100)}%)
            </span>
          )}
        </div>
        <Button variant={vision.active ? 'default' : 'action'} onClick={toggleCamera}>
          {vision.active ? 'stop camera' : 'enable camera'}
        </Button>
      </header>

      {vision.error && <p className="w-vis-error">{vision.error}</p>}

      <div className="w-vis-stage">
        <div className="w-vis-preview">
          <video ref={videoRef} className="w-vis-video" muted playsInline />
          <canvas ref={canvasRef} className="w-vis-canvas" />
          {!vision.active && (
            <div className="w-vis-placeholder">
              <span>camera stays off until enabled</span>
              <div className="w-vis-sim-row">
                {GESTURES.slice(0, 4).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="w-vis-btn"
                    onClick={() => triggerGesture(g.id)}
                  >
                    test {g.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="w-vis-panel">
          <div className="w-vis-sec-title">gesture bindings</div>
          <ul className="w-vis-bindings">
            {GESTURES.map((g) => (
              <li key={g.id} className="w-vis-bind-row">
                <span className="w-vis-glabel">{g.label}</span>
                <Select
                  label={`binding for ${g.label}`}
                  value={bindings[g.id]}
                  options={ACTION_OPTIONS}
                  onChange={(v) => updateBinding(g.id, v as GestureDesktopAction)}
                />
              </li>
            ))}
          </ul>

          <div className="w-vis-wellness">
            <span className="w-vis-sec-title">20-20-20 eye break</span>
            <span className="w-vis-timer">
              {mins}:{secs}
            </span>
            <Button onClick={() => setEyeBreakOn((v) => !v)}>
              {eyeBreakOn ? 'pause' : 'start'}
            </Button>
            <Button onClick={() => setRemaining(EYE_BREAK_SECONDS)}>
              reset
            </Button>
          </div>
          {vision.lastAction && <div className="w-vis-last">last: {vision.lastAction}</div>}
        </div>
      </div>
    </div>
  )
}
