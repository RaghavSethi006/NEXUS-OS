import { useEffect, useState, useSyncExternalStore } from 'react'
import { Button, Input } from '@/ui'
import { useDesktop } from '@/wm/desktopStore'
import { getShellPreferences, subscribeShellPreferences } from '../preferences'

export interface LockScreenProps {
  locked: boolean
  onUnlock: () => void
}

/**
 * Full-screen Quiet Terminal lock overlay (#115). Displays live clock, current
 * desktop badge, and unlocks either directly or with the configured PIN.
 */
export function LockScreen({ locked, onUnlock }: LockScreenProps) {
  const { state, store } = useDesktop()
  const prefs = useSyncExternalStore(subscribeShellPreferences, getShellPreferences)
  const [pinDraft, setPinDraft] = useState('')
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (!locked) return
    setPinDraft('')
    setError('')
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [locked])

  if (!locked) return null

  const activeName =
    store.getPages().find((p) => p.id === state.activePageId)?.name ?? 'Main'

  const attemptUnlock = () => {
    if (!prefs.lockPin || pinDraft === prefs.lockPin) {
      setError('')
      setPinDraft('')
      onUnlock()
      return
    }
    setError('x incorrect passkey')
    setPinDraft('')
  }

  return (
    <div
      className="nx-lockscreen"
      role="dialog"
      aria-modal="true"
      aria-label="nexus lock screen"
    >
      <div className="nx-lockscreen-card nx-glass">
        <div className="nx-lockscreen-kicker">nexus os · locked · {activeName}</div>
        <time className="nx-lockscreen-time" dateTime={now.toISOString()}>
          {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </time>
        <div className="nx-lockscreen-date">
          {now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}
        </div>

        <form
          className="nx-lockscreen-form"
          onSubmit={(e) => {
            e.preventDefault()
            attemptUnlock()
          }}
        >
          {prefs.lockPin ? (
            <Input
              autoFocus
              type="password"
              aria-label="unlock passkey"
              placeholder="enter passkey…"
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value)}
            />
          ) : null}
          <Button type="submit" variant="action">
            unlock desktop
          </Button>
        </form>

        {error && <p className="nx-lockscreen-err">{error}</p>}
      </div>
    </div>
  )
}
