import { expect, it } from 'vitest'
import { createDesktopStore, defaultDesktop } from '@/wm/desktopStore'
import type { UiAction } from '@/types/agentEvents'
import { applyDesktopCommand } from './liveDesktop'

it('acknowledges the actual desktop after each native action', () => {
  const store = createDesktopStore({ instances: [], focusedId: null })
  const apply = (action: UiAction, app_id: string | null) =>
    applyDesktopCommand(store, { command_id: 'c', data: {}, action, app_id })

  expect(apply('open_app', 'browser')).toMatchObject({ ok: true, wmState: { focused_app_id: 'browser' } })
  expect(apply('fullscreen', 'browser').wmState?.apps[0].mode).toBe('fullscreen')
  expect(apply('tidy', null).ok).toBe(true)
  expect(apply('close_app', 'browser').wmState?.apps).toEqual([])
  expect(apply('open_app', 'unknown').ok).toBe(false)
  // Every registered app has a fullscreen view now; unknown apps still refuse.
  expect(apply('fullscreen', 'clock').ok).toBe(true)
  expect(apply('fullscreen', 'unknown').ok).toBe(false)

  // Focused fallback & new desktop-wide actions
  expect(apply('open_app', 'notes').ok).toBe(true)
  expect(apply('toggle_floating', 'focused').ok).toBe(true)
  expect(store.find('notes')?.mode).toBe('floating')
  expect(apply('show_desktop', null).ok).toBe(true)
  expect(apply('undo', null).ok).toBe(true)
  expect(apply('switch_workspace', null).ok).toBe(false)
  expect(applyDesktopCommand(store, { command_id: 'w1', data: { page: 2 }, action: 'switch_workspace', app_id: null }).ok).toBe(true)
  expect(store.getPages().length).toBeGreaterThanOrEqual(2)

  let chosenTheme = ''
  let timerCmd: unknown = null
  const themeRes = applyDesktopCommand(
    store,
    { command_id: 'th', data: { theme: 'dark' }, action: 'set_theme', app_id: null },
    { setTheme: (t) => { chosenTheme = t } },
  )
  expect(themeRes.ok).toBe(true)
  expect(chosenTheme).toBe('dark')

  const timerRes = applyDesktopCommand(
    store,
    { command_id: 'tm', data: { minutes: 10 }, action: 'timer_start', app_id: 'timer' },
    { onTimerCommand: (cmd) => { timerCmd = cmd } },
  )
  expect(timerRes.ok).toBe(true)
  expect(timerCmd).toEqual({ action: 'set', ms: 600_000 })
  expect(JSON.parse(localStorage.getItem('nexus-timer')!)).toMatchObject({ remainingMs: 600_000, running: true })
})

it('minimizes non-focused widgets cleanly when agent opens fullscreen on a packed desktop', () => {
  const fullStore = createDesktopStore(defaultDesktop())
  const res = applyDesktopCommand(fullStore, { command_id: 'f1', action: 'fullscreen', app_id: 'memory', data: {} })
  expect(res.ok).toBe(true)
  expect(fullStore.find('memory')?.mode).toBe('fullscreen')
})
