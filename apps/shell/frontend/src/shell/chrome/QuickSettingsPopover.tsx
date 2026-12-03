import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTheme } from '@/theme'
import { Button, Switch } from '@/ui'
import { useDesktop } from '@/wm/desktopStore'
import {
  getShellPreferences,
  setDndEnabled,
  setMasterVolume,
  subscribeShellPreferences,
} from '../preferences'
import { useSpeechSink } from '../voice/speechSink'

export interface QuickSettingsPopoverProps {
  onOpenScratchpad?: () => void
  onLockScreen?: () => void
}

/**
 * MenuBar Quick Settings drawer (#116): instant toggles for DND, voice mute,
 * master volume, accessibility (high contrast & reduced transparency), plus
 * direct shortcuts for Scratchpad, Lock Screen, and Settings.
 */
export function QuickSettingsPopover({ onOpenScratchpad, onLockScreen }: QuickSettingsPopoverProps) {
  const { contrast, setContrast, transparency, setTransparency, reduced, setMotion } = useTheme()
  const { store } = useDesktop()
  const { sink, state: voiceState } = useSpeechSink()
  const prefs = useSyncExternalStore(subscribeShellPreferences, getShellPreferences)
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="nx-qs-wrap" ref={wrapRef}>
      <button
        type="button"
        className="nx-menubar-btn nx-press"
        aria-expanded={open}
        aria-label="quick settings"
        onClick={() => setOpen((v) => !v)}
      >
        {prefs.dnd ? 'dnd' : 'ctl'}
      </button>

      {open && (
        <div className="nx-qs" role="dialog" aria-label="quick settings panel">
          <div className="nx-qs-row">
            <span>do not disturb</span>
            <Switch
              checked={prefs.dnd}
              onChange={(on) => setDndEnabled(on)}
              label="do not disturb"
            />
          </div>

          <div className="nx-qs-row">
            <span>speak replies</span>
            <Switch
              checked={!voiceState.muted}
              onChange={(on) => sink.setMuted(!on)}
              label="speak replies"
            />
          </div>

          <label className="nx-qs-vol">
            <span className="nx-qs-vol-head">
              <span>master volume</span>
              <span>{Math.round(prefs.masterVolume * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={prefs.masterVolume}
              aria-label="master volume"
              onChange={(e) => setMasterVolume(Number(e.target.value))}
            />
          </label>

          <div className="nx-qs-row">
            <span>high contrast</span>
            <Switch
              checked={contrast === 'high'}
              onChange={(on) => setContrast(on ? 'high' : 'normal')}
              label="high contrast"
            />
          </div>

          <div className="nx-qs-row">
            <span>reduced glass</span>
            <Switch
              checked={transparency === 'reduced'}
              onChange={(on) => setTransparency(on ? 'reduced' : 'normal')}
              label="reduced transparency"
            />
          </div>

          <div className="nx-qs-row">
            <span>reduced motion</span>
            <Switch
              checked={reduced}
              onChange={(on) => setMotion(on ? 'reduced' : 'full')}
              label="reduced motion"
            />
          </div>

          <div className="nx-qs-actions">
            {onOpenScratchpad && (
              <Button
                onClick={() => {
                  setOpen(false)
                  onOpenScratchpad()
                }}
              >
                scratchpad
              </Button>
            )}
            <Button
              onClick={() => {
                setOpen(false)
                store.fullscreen('settings')
              }}
            >
              settings
            </Button>
            {onLockScreen && (
              <Button
                variant="action"
                onClick={() => {
                  setOpen(false)
                  onLockScreen()
                }}
              >
                lock
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
