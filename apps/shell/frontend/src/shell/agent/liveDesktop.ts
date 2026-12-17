import { isAppId } from '@/apps/registry'
import type { UiCommandEvent, WmState } from '@/types/agentEvents'
import type { DesktopStore } from '@/wm/desktopStore'
import { isSize, type Size } from '@/wm/layout'
import { isAnchor, type Anchor } from './anchors'
import type { UiCommandResult } from './engineClient'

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
  setAnchor?: (anchor: Anchor) => void,
): UiCommandResult {
  const { action } = command
  const id = command.app_id === 'calculator' ? 'calc' : command.app_id
  if (action === 'tidy') {
    store.tidy()
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'open_all_apps') {
    store.openAllApps()
    return { ok: true, wmState: desktopSnapshot(store) }
  }
  if (action === 'set_avatar_position') {
    const raw = String(command.data?.position ?? '').replace(/_/g, '-')
    if (isAnchor(raw) && setAnchor) {
      setAnchor(raw)
      return { ok: true, wmState: desktopSnapshot(store) }
    }
    return { ok: false, error: `Unknown avatar anchor: ${raw}`, wmState: desktopSnapshot(store) }
  }
  if (!isAppId(id)) return { ok: false, error: 'Unknown application', wmState: desktopSnapshot(store) }
  let message: string
  let ok: boolean
  switch (action) {
    case 'open_app':
      message = store.open(id)
      ok = !!store.find(id) && store.find(id)?.mode !== 'minimized'
      break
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
    case 'fullscreen':
      message = store.fullscreen(id)
      ok = store.find(id)?.mode === 'fullscreen'
      break
    default:
      return { ok: false, error: `Unsupported desktop action: ${action}`, wmState: desktopSnapshot(store) }
  }
  return { ok, error: ok ? undefined : message, wmState: desktopSnapshot(store) }
}
