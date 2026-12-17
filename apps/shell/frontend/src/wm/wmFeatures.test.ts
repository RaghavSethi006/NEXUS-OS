import { beforeEach, describe, expect, it } from 'vitest'
import { APP_IDS } from '@/apps/registry'
import { createDesktopStore, defaultDesktop } from './desktopStore'
import { checkInvariants } from './testing/gridInvariants'
import { parseCommand } from '@/shell/agent/parseCommand'

beforeEach(() => {
  localStorage.clear()
})

describe('wm features: undo/redo, pin, rules, templates', () => {
  it('supports undo and redo across window operations', () => {
    const store = createDesktopStore(defaultDesktop())
    const initialCount = store.getState().instances.length
    store.open('calc')
    expect(store.getState().instances.some((i) => i.appId === 'calc')).toBe(true)
    expect(store.canUndo()).toBe(true)

    store.undo()
    expect(store.getState().instances.length).toBe(initialCount)
    expect(store.getState().instances.some((i) => i.appId === 'calc')).toBe(false)
    expect(store.canRedo()).toBe(true)

    store.redo()
    expect(store.getState().instances.some((i) => i.appId === 'calc')).toBe(true)
  })

  it('pins windows and skips pinned windows on showDesktop', () => {
    const store = createDesktopStore(defaultDesktop())
    store.open('clock')
    store.open('notes')
    store.togglePin('clock')
    expect(store.find('clock')?.pinned).toBe(true)

    store.showDesktop()
    expect(store.find('clock')?.mode).toBe('widget')
    expect(store.find('notes')?.mode).toBe('minimized')
  })

  it('applies per-app window rules when opening an app', () => {
    const store = createDesktopStore(defaultDesktop())
    store.setRule('calc', { size: '2x1', floating: true, pinned: true })
    store.open('calc')
    const calc = store.find('calc')
    expect(calc?.size).toBe('2x1')
    expect(calc?.mode).toBe('floating')
    expect(calc?.pinned).toBe(true)
  })

  it('saves, applies, and deletes custom layout templates', () => {
    const store = createDesktopStore(defaultDesktop())
    store.closeAll()
    store.open('clock', '2x2')
    store.saveTemplate('Deep Work')
    const saved = store.getTemplates().find((t) => t.name === 'Deep Work')
    expect(saved).toBeDefined()

    store.closeAll()
    expect(store.getState().instances.filter((i) => !i.exiting).length).toBe(0)

    store.applyTemplate('Deep Work')
    expect(store.find('clock')?.size).toBe('2x2')

    if (saved) store.deleteTemplate(saved.id)
    expect(store.getTemplates().some((t) => t.name === 'Deep Work')).toBe(false)
  })

  it('opens every registered app across multiple desktops with zero grid overlaps', () => {
    const store = createDesktopStore(defaultDesktop())
    const reply = store.openAllApps()
    expect(reply).toContain(`${APP_IDS.length} apps`)

    const pages = store.getPages()
    expect(pages.length).toBeGreaterThanOrEqual(3)

    const opened = new Set<string>()
    for (const p of pages) {
      store.switchPage(p.id)
      const state = store.getState()
      expect(checkInvariants(state)).toEqual([])
      for (const it of state.instances) opened.add(it.appId)
    }

    for (const id of APP_IDS) {
      expect(opened.has(id)).toBe(true)
    }
  })

  it('parses undo, redo, pin, template, and openAllApps NLU commands', () => {
    expect(parseCommand('undo')).toEqual({ type: 'undo' })
    expect(parseCommand('redo')).toEqual({ type: 'redo' })
    expect(parseCommand('pin clock')).toEqual({ type: 'togglePin', appId: 'clock' })
    expect(parseCommand('apply template Focus')).toEqual({ type: 'applyTemplate', name: 'focus' })
    expect(parseCommand('open all apps across desktops')).toEqual({ type: 'openAllApps' })
  })
})
