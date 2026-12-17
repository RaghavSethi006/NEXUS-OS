import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTheme } from '@/theme'
import { AgentStatus } from '@/ui'
import { useDesktop } from '@/wm/desktopStore'
import { useAgent } from '../agent/agentStore'
import { engineBaseUrl } from '../engineConfig'
import { subscribeDataChanged } from '../events/bus'
import { comboLabel, createKeybindings, subscribeKeybindings } from '@/keybindings'
import { getShellPreferences, subscribeShellPreferences } from '../preferences'
import { AnchorPicker } from './AnchorPicker'
import { MicButton } from './MicButton'
import { QuickSettingsPopover } from './QuickSettingsPopover'
import { WorkspacePager } from './WorkspacePager'

export const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
export const MOD = IS_MAC ? '⌘' : 'Ctrl'
const inTest = Boolean(import.meta.env.VITEST || import.meta.env.MODE === 'test')

interface MenuBarProps {
  onAsk: (origin: HTMLElement) => void
  onToggleTheme: () => void
  overviewOpen?: boolean
  onToggleOverview?: () => void
  onOpenScratchpad?: () => void
  onLockScreen?: () => void
}

/**
 * One quiet glass line at the top. Status on the left, controls and the time on the right.
 * Every value here is real: no invented health numbers.
 */
export function MenuBar({
  onAsk,
  onToggleTheme,
  overviewOpen = false,
  onToggleOverview,
  onOpenScratchpad,
  onLockScreen,
}: MenuBarProps) {
  const { state } = useAgent()
  const { theme } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'

  const [spotLabel, setSpotLabel] = useState(() => comboLabel(createKeybindings().comboFor('spotlight')))

  useEffect(() => {
    return subscribeKeybindings(() => {
      setSpotLabel(comboLabel(createKeybindings().comboFor('spotlight')))
    })
  }, [])

  return (
    <header className="nx-menubar nx-glass">
      <div className="nx-menubar-group">
        <span className="nx-wordmark">nexus</span>
        <AgentStatus status={state.status} className="nx-menubar-status" />
        {onToggleOverview && (
          <WorkspacePager overviewOpen={overviewOpen} onToggleOverview={onToggleOverview} />
        )}
      </div>
      <div className="nx-menubar-group">
        <MicButton />
        <NotificationBell />
        <span className="nx-menubar-item" role="status">
          engine {state.online ? 'online' : 'offline'}
        </span>
        <button
          type="button"
          className="nx-menubar-btn nx-press"
          data-spotlight-origin
          onClick={(e) => onAsk(e.currentTarget)}
          aria-keyshortcuts={IS_MAC ? 'Meta+K' : 'Control+K'}
        >
          <kbd>{spotLabel}</kbd>ask
        </button>
        <button
          type="button"
          className="nx-menubar-btn nx-press"
          onClick={onToggleTheme}
          // Starts with the visible word, so voice control can say what it sees.
          aria-label={`${theme} mode, switch to ${next}`}
        >
          {theme}
        </button>
        <QuickSettingsPopover onOpenScratchpad={onOpenScratchpad} onLockScreen={onLockScreen} />
        <AnchorPicker />
        <Clock />
      </div>
    </header>
  )
}

function NotificationBell() {
  const { store } = useDesktop()
  const prefs = useSyncExternalStore(subscribeShellPreferences, getShellPreferences)
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    if (inTest) return
    let alive = true
    const poll = async () => {
      try {
        const res = await fetch(`${engineBaseUrl().replace(/\/$/, '')}/api/v1/notifications`)
        if (!res.ok) return
        const data = (await res.json()) as { unread?: number }
        if (alive && typeof data.unread === 'number') setUnread(data.unread)
      } catch {
        /* offline */
      }
    }
    void poll()
    const id = window.setInterval(() => void poll(), 10_000)
    const unsub = subscribeDataChanged('notifications', () => void poll())
    return () => {
      alive = false
      window.clearInterval(id)
      unsub()
    }
  }, [])

  return (
    <button
      type="button"
      className="nx-menubar-btn nx-press"
      onClick={() => store.open('notifications')}
      aria-label={`notifications (${unread} unread${prefs.dnd ? ', dnd' : ''})`}
      title={prefs.dnd ? 'notifications (do not disturb active)' : 'open notifications'}
    >
      {prefs.dnd ? '[z]' : unread > 0 ? `[!${unread}]` : '[!]'}
    </button>
  )
}

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let id = 0
    // Tick on the minute so the time never lags.
    const schedule = () => {
      id = window.setTimeout(() => {
        setNow(new Date())
        schedule()
      }, 60_000 - (Date.now() % 60_000) + 50)
    }
    schedule()
    return () => window.clearTimeout(id)
  }, [])
  const text = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return (
    <time className="nx-menubar-item nx-menubar-clock" dateTime={now.toISOString()}>
      {text}
    </time>
  )
}
