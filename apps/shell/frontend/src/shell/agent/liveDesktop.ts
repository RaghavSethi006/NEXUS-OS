import { isAppId, type AppId } from '@/apps/registry'
import type { Theme } from '@/theme'
import type { UiCommandEvent, WmState } from '@/types/agentEvents'
import type { DesktopStore } from '@/wm/desktopStore'
import { isSize, type Size } from '@/wm/layout'
import type { MediaCommand, TimerCommand } from '@/shell/events/bus'
import { isAnchor, type Anchor } from './anchors'
import type { UiCommandResult } from './engineClient'

export interface DesktopCommandHandlers {
  setAnchor?: (anchor: Anchor) => void
  setTheme?: (theme: Theme) => void
  getTheme?: () => Theme
  onMediaCommand?: (cmd: MediaCommand) => void
  onTimerCommand?: (cmd: TimerCommand) => void
}

export function desktopSnapshot(store: DesktopStore): WmState {
  const state = store.getState()
  const apps = state.instances.filter(it => !it.exiting)
  return {
    apps: apps.map(({ appId, mode, col, row, size }) => ({ app_id: appId, mode, col, row, size })),
    focused_app_id: apps.find(it => it.id === state.focusedId)?.appId ?? null,
  }
}

export function applyDesktopCommand(
  store: DesktopStore,
  command: UiCommandEvent['data'],
  handlersOrSetAnchor?: DesktopCommandHandlers | ((anchor: Anchor) => void),
): UiCommandResult {
  const handlers: DesktopCommandHandlers =
    typeof handlersOrSetAnchor === 'function'
      ? { setAnchor: handlersOrSetAnchor }
      : (handlersOrSetAnchor ?? {})

  const { action } = command
  const rawId = command.app_id === 'calculator' ? 'calc' : command.app_id

  if (action === 'tidy') {
    store.tidy()
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'open_all_apps') {
    store.openAllApps()
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'show_desktop') {
    store.showDesktop()
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'hide_desktop') {
    store.hideDesktop()
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'undo') {
    const message = store.undo()
    return { ok: message !== 'nothing to undo.', error: message === 'nothing to undo.' ? message : undefined, wmState: desktopSnapshot(store) }
  }
  if (action === 'redo') {
    const message = store.redo()
    return { ok: message !== 'nothing to redo.', error: message === 'nothing to redo.' ? message : undefined, wmState: desktopSnapshot(store) }
  }
  if (action === 'close_all') {
    store.closeAll()
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'next_workspace') {
    const message = store.nextPage()
    const ok = message.startsWith('switched to')
    return { ok, error: ok ? undefined : message, wmState: desktopSnapshot(store) }
  }
  if (action === 'prev_workspace') {
    const message = store.prevPage()
    const ok = message.startsWith('switched to')
    return { ok, error: ok ? undefined : message, wmState: desktopSnapshot(store) }
  }
  if (action === 'new_workspace') {
    const name = typeof command.data?.name === 'string' && command.data.name.trim()
      ? command.data.name.trim()
      : `Desktop ${store.getPages().length + 1}`
    store.createPage(name)
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'switch_workspace') {
    const rawPage = command.data?.page
    const index = typeof rawPage === 'number' ? rawPage : Number(rawPage)
    if (Number.isInteger(index) && index >= 1 && index <= 9) {
      const message = store.goToPage(index)
      const ok = !message.includes('out of range')
      return { ok, error: ok ? undefined : message, wmState: desktopSnapshot(store) }
    }
    if (typeof rawPage === 'string' && rawPage.trim()) {
      const match = store.getPages().find(
        p => p.id.toLowerCase() === rawPage.toLowerCase() || p.name.toLowerCase() === rawPage.toLowerCase(),
      )
      if (match) {
        store.switchPage(match.id)
        return { ok: true, wmState: desktopSnapshot(store) }
      }
      const message = store.createPage(rawPage.trim())
      return { ok: !message.includes("doesn't"), wmState: desktopSnapshot(store) }
    }
    return { ok: false, error: 'switch_workspace requires a workspace index or name', wmState: desktopSnapshot(store) }
  }
  if (action === 'apply_template') {
    const tpl = String(command.data?.template ?? '').trim()
    if (!tpl) return { ok: false, error: 'apply_template requires a template name', wmState: desktopSnapshot(store) }
    const message = store.applyTemplate(tpl)
    const ok = message.startsWith('applied template')
    return { ok, error: ok ? undefined : message, wmState: desktopSnapshot(store) }
  }
  if (action === 'set_theme') {
    const requested = String(command.data?.theme ?? 'toggle').toLowerCase()
    const current = handlers.getTheme?.() ?? (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
    const target: Theme = requested === 'dark' ? 'dark' : requested === 'light' ? 'light' : (current === 'dark' ? 'light' : 'dark')
    handlers.setTheme?.(target)
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'media_control') {
    const rawOp = String(command.data?.action ?? 'toggle').toLowerCase()
    const mediaAction: MediaCommand['action'] =
      rawOp === 'play' || rawOp === 'pause' || rawOp === 'next' || rawOp === 'prev' || rawOp === 'toggle'
        ? rawOp
        : 'toggle'
    const rawTrack = command.data?.track
    const track =
      rawTrack === 'drone' || rawTrack === 'rain' || rawTrack === 'brown' || rawTrack === 'binaural'
        ? rawTrack
        : undefined
    const wasOpen = Boolean(store.find('music'))
    store.open('music')
    const emit = () => handlers.onMediaCommand?.({ action: mediaAction, ...(track ? { track } : {}) })
    emit()
    if (!wasOpen) {
      setTimeout(emit, 60)
    }
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'timer_start') {
    const minutes = Number(command.data?.minutes ?? 5)
    const ms = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * 60_000) : 5 * 60_000
    try {
      localStorage.setItem('nexus-timer', JSON.stringify({
        remainingMs: ms,
        running: true,
        endsAt: Date.now() + ms,
      }))
    } catch {
      /* ignore storage errors */
    }
    store.open('timer')
    handlers.onTimerCommand?.({ action: 'set', ms })
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'set_avatar_position') {
    const raw = String(command.data?.position ?? '').replace(/_/g, '-')
    if (isAnchor(raw) && handlers.setAnchor) {
      handlers.setAnchor(raw)
      return { ok: true, wmState: desktopSnapshot(store) }
    }
    return { ok: false, error: `Unknown avatar anchor: ${raw}`, wmState: desktopSnapshot(store) }
  }

  const focusedFallbackAllowed =
    action === 'toggle_floating' ||
    action === 'toggle_pin' ||
    action === 'grow' ||
    action === 'shrink' ||
    action === 'center' ||
    action === 'reset_size'

  const resolvedId: AppId | null = isAppId(rawId)
    ? rawId
    : focusedFallbackAllowed && (!rawId || rawId === 'focused')
      ? (store.findFocused()?.appId ?? null)
      : null

  if (!resolvedId) return { ok: false, error: 'Unknown application', wmState: desktopSnapshot(store) }
  const id = resolvedId

  let message: string
  let ok: boolean
  switch (action) {
    case 'open_app': {
      message = store.open(id)
      if (message.startsWith('no room')) {
        const s = store.getState()
        const candidates = [...s.instances]
          .reverse()
          .filter(it => !it.exiting && it.mode === 'widget' && it.appId !== id)
          .sort((a, b) => (a.id === s.focusedId ? 1 : b.id === s.focusedId ? -1 : 0))
        for (const c of candidates) {
          store.minimize(c.appId)
          message = store.open(id)
          if (!message.startsWith('no room')) break
        }
      }
      ok = !!store.find(id) && store.find(id)?.mode !== 'minimized'
      break
    }
    case 'close_app':
      message = store.close(id)
      ok = !store.find(id)
      break
    case 'minimize':
      message = store.minimize(id)
      ok = store.find(id)?.mode === 'minimized'
      break
    case 'restore':
      message = store.restore(id)
      ok = !!store.find(id) && store.find(id)?.mode !== 'minimized'
      break
    case 'focus': {
      const target = store.find(id)
      if (target) store.focus(target.id)
      message = target ? `focused ${id}` : `${id} isn't open`
      ok = !!target && store.getState().focusedId === target.id
      break
    }
    case 'move': {
      const col = Number(command.data?.col)
      const row = Number(command.data?.row)
      if (!Number.isInteger(col) || !Number.isInteger(row)) {
        return { ok: false, error: 'move requires integer col and row', wmState: desktopSnapshot(store) }
      }
      message = store.move(id, col, row)
      ok = store.find(id)?.col === col && store.find(id)?.row === row
      break
    }
    case 'resize': {
      const rawSize = command.data?.size
      if (rawSize !== 'up' && rawSize !== 'down' && !isSize(rawSize)) {
        return { ok: false, error: 'resize requires a valid size', wmState: desktopSnapshot(store) }
      }
      message = store.resize(id, rawSize as Size | 'up' | 'down')
      ok = !message.startsWith('no ') && !message.startsWith("isn't")
      break
    }
    case 'snap': {
      const dir = String(command.data?.direction ?? 'right')
      if (dir === 'left' || dir === 'right' || dir === 'up' || dir === 'down') {
        message = store.moveDirection(id, dir)
        ok = !message.startsWith('nothing') && !message.includes("isn't")
      } else {
        message = 'Invalid snap direction'
        ok = false
      }
      break
    }
    case 'maximize':
    case 'fullscreen': {
      message = store.fullscreen(id)
      if (message.startsWith('no room')) {
        const s = store.getState()
        const candidates = [...s.instances]
          .reverse()
          .filter(it => !it.exiting && it.mode === 'widget' && it.appId !== id)
          .sort((a, b) => (a.id === s.focusedId ? 1 : b.id === s.focusedId ? -1 : 0))
        for (const c of candidates) {
          store.minimize(c.appId)
          message = store.fullscreen(id)
          if (!message.startsWith('no room')) break
        }
      }
      ok = store.find(id)?.mode === 'fullscreen'
      break
    }
    case 'toggle_floating':
      message = store.toggleFloating(id)
      ok = !message.includes("isn't open")
      break
    case 'toggle_pin':
      message = store.togglePin(id)
      ok = !message.includes("isn't open")
      break
    case 'grow':
      message = store.grow(id)
      ok = !message.startsWith('not enough') && !message.includes("isn't open")
      break
    case 'shrink':
      message = store.shrink(id)
      ok = !message.startsWith('not enough') && !message.includes("isn't open")
      break
    case 'center':
      message = store.center(id)
      ok = message.startsWith('centered')
      break
    case 'reset_size':
      message = store.resetSize(id)
      ok = !message.startsWith('not enough') && !message.includes("isn't open")
      break
    default:
      return { ok: false, error: `Unsupported desktop action: ${action}`, wmState: desktopSnapshot(store) }
  }
  return { ok, error: ok ? undefined : message, wmState: desktopSnapshot(store) }
}
