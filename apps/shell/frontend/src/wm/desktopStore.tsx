import type { SearchPayload } from '@/internal-apps/browser/frontend/src/source'
// Desktop state: which apps are open, where they sit on the grid, and how they're shown.
// Every command returns a short reply the agent can say back to the user.
//
// The desk is now a set of named pages (virtual desktops). `state.instances` and
// `state.focusedId` always reflect the *active* page so the rest of the shell
// (WidgetGrid, chrome, the agent) keep seeing one desk. Switching pages swaps
// `instances` out from under them.
//
// Persistence (./workspacePersistence.ts): every change is written to the localStorage
// cache at once and, debounced, to SQLite `workspaces.layout` through the engine's
// `persist_workspace`. On launch the cache paints the desk, then the SQLite copy
// restores it if newer. Without the engine the cache alone keeps the layout.

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { APP_IDS, allowsSize, getApp, isAppId, nearestSize, type AppId } from '@/apps/registry'
import type { ResultSet } from '@/internal-apps/search-results/fixtures'
import type { SearchResult } from '@/types/search'
import type { AppMode } from '@/apps/types'
import { engineBaseUrl } from '@/shell/engineConfig'
import {
  COLS,
  ROWS,
  SIZE_ORDER,
  clampSize,
  findSlot,
  fits,
  intersecting,
  isSize,
  makeSize,
  pack,
  sizeDims,
  subscribeGridDensity,
  type Placement,
  type PresetSize,
  type Size,
  type Slot,
} from './layout'
import {
  createEngineWorkspaceBackend,
  createWorkspaceSync,
  makeEnvelope,
  readCache,
  writeCache,
  type WorkspaceBackend,
} from './workspacePersistence'
import { setSyncStatus } from './syncStatus'

export interface AppInstance extends Placement {
  appId: AppId
  mode: AppMode
  /** Pinned windows float at higher z-order and stay visible during showDesktop. */
  pinned?: boolean
  /** Playing its exit animation; removed from state once that finishes. */
  exiting?: boolean
}

export interface WindowRule {
  size?: Size
  pageIndex?: number
  floating?: boolean
  pinned?: boolean
  sticky?: boolean
}

export interface LayoutTemplate {
  id: string
  name: string
  builtin?: boolean
  instances: Array<{ appId: AppId; size: Size; mode: AppMode; col?: number; row?: number; pinned?: boolean }>
}

export interface DesktopPage {
  id: string
  name: string
  /** Apps marked sticky are opened on every page when launched. */
  stickyAppIds: AppId[]
}

export interface PageState {
  instances: AppInstance[]
  focusedId: string | null
}

export interface DesktopState {
  pages: Record<string, PageState>
  activePageId: string | null
  /** Active page's instances — kept in sync with pages[activePageId] so the shell sees one desk. */
  instances: AppInstance[]
  focusedId: string | null
  /** App IDs that open on every page. */
  stickyAppIds: AppId[]
  /** Optional custom page names persisted alongside the layout. */
  pageNames?: Record<string, string>
  /** Transient source content; only placements are saved to localStorage. */
  searchResults?: ResultSet
  browserSearch?: { query: string; page?: SearchPayload }
  searchReader?: SearchResult
}

/** A size, or one step up/down from the current size. */
export type SizeRequest = Size | 'up' | 'down'

const MODES: AppMode[] = ['widget', 'fullscreen', 'minimized', 'floating']

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

let seq = 0
const newId = (appId: AppId) => `${appId}-${Date.now().toString(36)}${++seq}`

const instance = (appId: AppId, size: Size, slot: Slot): AppInstance => ({
  id: newId(appId),
  appId,
  size,
  ...slot,
  mode: 'widget',
})

/** First launch: a single page called "Main" with a rich, mixed desk. */
export function defaultDesktop(): DesktopState {
  const instances = [
    instance('clock', '2x2', { col: 0, row: 0 }),
    instance('browser', '2x2', { col: 2, row: 0 }),
    instance('notes', '2x1', { col: 4, row: 0 }),
    instance('gallery', '1x2', { col: 4, row: 1 }),
    instance('timer', '1x1', { col: 5, row: 1 }),
    instance('wm', '2x1', { col: 0, row: 2 }),
    instance('files', '2x1', { col: 2, row: 2 }),
    instance('monitor', '1x1', { col: 5, row: 2 }),
    instance('calendar', '2x1', { col: 0, row: 3 }),
    instance('settings', '1x1', { col: 2, row: 3 }),
    instance('terminal', '2x1', { col: 3, row: 3 }),
  ]
  return {
    pages: {
      'desktop-1': { instances, focusedId: null },
    },
    activePageId: 'desktop-1',
    instances,
    focusedId: null,
    stickyAppIds: [],
  }
}

/** Curated 3-desktop layout opening every registered Nexus OS app without overlaps on 6x4+. */
export function buildShowcasePages(): {
  pages: Record<string, PageState>
  pageNames: Record<string, string>
} {
  const desktop1: AppInstance[] = [
    instance('clock', '2x2', { col: 0, row: 0 }),
    instance('browser', '2x2', { col: 2, row: 0 }),
    instance('notes', '2x1', { col: 4, row: 0 }),
    instance('gallery', '1x2', { col: 4, row: 1 }),
    instance('timer', '1x1', { col: 5, row: 1 }),
    instance('wm', '2x1', { col: 0, row: 2 }),
    instance('files', '2x1', { col: 2, row: 2 }),
    instance('monitor', '1x1', { col: 5, row: 2 }),
    instance('calendar', '2x1', { col: 0, row: 3 }),
    instance('settings', '1x1', { col: 2, row: 3 }),
    instance('terminal', '2x1', { col: 3, row: 3 }),
  ]

  const desktop2: AppInstance[] = [
    instance('documents', '2x2', { col: 0, row: 0 }),
    instance('mail', '2x2', { col: 2, row: 0 }),
    instance('globe', '2x2', { col: 4, row: 0 }),
    instance('weather', '2x1', { col: 0, row: 2 }),
    instance('devices', '2x1', { col: 2, row: 2 }),
    instance('notifications', '2x1', { col: 4, row: 2 }),
    instance('clipboard', '2x1', { col: 0, row: 3 }),
    instance('music', '2x1', { col: 2, row: 3 }),
    instance('calc', '1x1', { col: 4, row: 3 }),
  ]

  const desktop3: AppInstance[] = [
    instance('agents', '2x2', { col: 0, row: 0 }),
    instance('tools', '2x2', { col: 2, row: 0 }),
    instance('memory', '2x2', { col: 4, row: 0 }),
    instance('search-results', '2x2', { col: 0, row: 2 }),
    instance('reader', '2x2', { col: 2, row: 2 }),
    instance('video', '2x1', { col: 4, row: 2 }),
    instance('vision', '2x1', { col: 4, row: 3 }),
  ]

  const pages: Record<string, PageState> = {
    'desktop-1': { instances: desktop1, focusedId: desktop1[0]?.id ?? null },
    'desktop-2': { instances: desktop2, focusedId: desktop2[0]?.id ?? null },
    'desktop-3': { instances: desktop3, focusedId: desktop3[0]?.id ?? null },
  }
  const pageNames: Record<string, string> = {
    'desktop-1': 'Main',
    'desktop-2': 'Workspace',
    'desktop-3': 'Agents & Lab',
  }

  // Dynamically place any future registered apps that are not in the curated sets above.
  const placed = new Set<AppId>([
    ...desktop1.map((i) => i.appId),
    ...desktop2.map((i) => i.appId),
    ...desktop3.map((i) => i.appId),
  ])
  let overflowIdx = 4
  for (const appId of APP_IDS) {
    if (placed.has(appId)) continue
    const size = nearestSize(appId, getApp(appId).defaultSize)
    let didPlace = false
    for (const pid of Object.keys(pages)) {
      const slot = findSlot(pages[pid].instances, size)
      if (slot) {
        pages[pid].instances.push(instance(appId, size, slot))
        didPlace = true
        break
      }
    }
    if (!didPlace) {
      const extraId = `desktop-${overflowIdx++}`
      pages[extraId] = { instances: [instance(appId, size, { col: 0, row: 0 })], focusedId: null }
      pageNames[extraId] = `Extra ${overflowIdx - 4}`
    }
    placed.add(appId)
  }

  return { pages, pageNames }
}

export type DesktopStore = ReturnType<typeof createDesktopStore>

export function createDesktopStore(initial: Partial<DesktopState>) {
  // Normalize legacy / partial states (tests, callers) into the multi-page shape.
  const pages: Record<string, PageState> = {}
  let activePageId: string | null = initial.activePageId ?? null
  if (isObject(initial.pages)) {
    for (const [id, p] of Object.entries(initial.pages)) {
      if (isObject(p) && Array.isArray(p.instances)) {
        pages[id] = {
          instances: [...p.instances],
          focusedId: p.focusedId ?? null,
        }
      }
    }
    if (!activePageId || !pages[activePageId]) activePageId = Object.keys(pages)[0] ?? null
  } else if (initial.instances) {
    pages['desktop-1'] = { instances: [...initial.instances], focusedId: initial.focusedId ?? null }
    activePageId = 'desktop-1'
  } else {
    pages['desktop-1'] = { instances: [], focusedId: null }
    activePageId = 'desktop-1'
  }
  if (!activePageId || !pages[activePageId]) {
    activePageId = Object.keys(pages)[0] ?? null
  }
  const active = pages[activePageId ?? 'desktop-1'] ?? pages[Object.keys(pages)[0] ?? 'desktop-1']
  const state: DesktopState = {
    pages,
    activePageId: activePageId ?? null,
    instances: active ? active.instances : [],
    focusedId: active ? active.focusedId : null,
    stickyAppIds: initial.stickyAppIds ?? [],
    ...(initial.pageNames && Object.keys(initial.pageNames).length > 0 ? { pageNames: { ...initial.pageNames } } : {}),
    searchResults: initial.searchResults,
    browserSearch: initial.browserSearch,
    searchReader: initial.searchReader,
  }

  let current = state
  const listeners = new Set<() => void>()

  type HistorySnap = {
    pages: Record<string, PageState>
    activePageId: string | null
    stickyAppIds: AppId[]
    pageNames?: Record<string, string>
  }
  const undoStack: HistorySnap[] = []
  const redoStack: HistorySnap[] = []

  const snapshotDesk = (): HistorySnap => ({
    pages: Object.fromEntries(
      Object.entries(current.pages).map(([pid, p]) => [
        pid,
        { instances: p.instances.map((i) => ({ ...i })), focusedId: p.focusedId },
      ]),
    ),
    activePageId: current.activePageId,
    stickyAppIds: [...current.stickyAppIds],
    ...(current.pageNames ? { pageNames: { ...current.pageNames } } : {}),
  })

  const pushHistory = () => {
    undoStack.push(snapshotDesk())
    if (undoStack.length > 25) undoStack.shift()
    redoStack.length = 0
  }

  const restoreHistorySnap = (snap: HistorySnap) => {
    current = {
      ...current,
      pages: snap.pages,
      activePageId: snap.activePageId,
      stickyAppIds: snap.stickyAppIds,
      ...(snap.pageNames ? { pageNames: snap.pageNames } : {}),
    }
    syncActive()
    save(current)
    listeners.forEach((l) => l())
  }

  const activePage = (): PageState | null => {
    if (!current.activePageId) return null
    return current.pages[current.activePageId] ?? null
  }

  /** Mirror the active page onto current.instances / current.focusedId. */
  const syncActive = (): void => {
    const page = activePage()
    current.instances = page ? page.instances : []
    current.focusedId = page ? page.focusedId : null
  }

  const set = (next: DesktopState) => {
    // Copy on write so every change produces a new state object that React's
    // external-store subscription can pick up.
    current = { ...next }
    syncActive()
    save(current)
    listeners.forEach((l) => l())
  }

  // --- queries ---

  const live = () => current.instances.filter((i) => !i.exiting)
  const onGrid = () => live().filter((i) => i.mode !== 'minimized' && i.mode !== 'floating')
  const find = (appId: AppId) => live().find((i) => i.appId === appId)
  const findAnywhere = (appId: AppId) => {
    for (const page of Object.values(current.pages)) {
      const it = page.instances.find((i) => i.appId === appId && !i.exiting)
      if (it) return it
    }
    return null
  }

  // --- updates ---

  /** Merges changed instances (matched by id) into the active page. */
  const update = (changed: AppInstance[], focusedId = current.focusedId) => {
    const page = activePage()
    if (!page) return
    const byId = new Map(changed.map((c) => [c.id, c]))
    const known = new Set(page.instances.map((i) => i.id))
    page.instances = [
      ...page.instances.map((i) => byId.get(i.id) ?? i),
      ...changed.filter((c) => !known.has(c.id)),
    ]
    page.focusedId = focusedId
    set(current)
  }

  /** Puts `it` on the active page's grid at `size`: its own spot if free, else any free spot, else repack everything. */
  const place = (it: AppInstance, size: Size): 'placed' | 'packed' | null => {
    const page = activePage()
    if (!page) return null
    const others = onGrid().filter((i) => i.id !== it.id)
    const slot = findSlot(others, size, undefined, { col: it.col, row: it.row })
    if (slot) {
      update([{ ...it, size, ...slot, mode: it.mode === 'minimized' ? 'widget' : it.mode }], it.id)
      return 'placed'
    }
    const packed = pack([...others, { ...it, size, mode: it.mode === 'minimized' ? 'widget' : it.mode }])
    if (!packed) return null
    update(packed, it.id)
    return 'packed'
  }

  const resolveSize = (appId: AppId, currentSize: Size, req: SizeRequest): Size => {
    if (req !== 'up' && req !== 'down') return nearestSize(appId, req)
    const sizes = [...getApp(appId).sizes].sort((a, b) => SIZE_ORDER.indexOf(a) - SIZE_ORDER.indexOf(b))
    const idx = sizes.indexOf(currentSize as PresetSize)
    if (idx !== -1) {
      return sizes[Math.min(sizes.length - 1, Math.max(0, idx + (req === 'up' ? 1 : -1)))]
    }
    const d = sizeDims(currentSize)
    const nextW = req === 'up' ? Math.min(COLS, d.w + 1) : Math.max(1, d.w - 1)
    return nearestSize(appId, `${nextW}x${d.h}` as Size)
  }

  // --- commands ---

  const open = (appId: AppId, req?: SizeRequest): string => {
    const { label, defaultSize } = getApp(appId)
    const rule = readWindowRules()[appId]
    if (rule?.pageIndex && rule.pageIndex >= 1 && rule.pageIndex <= 9) {
      const ids = Object.keys(current.pages)
      const targetIdx = rule.pageIndex - 1
      if (ids[targetIdx] && ids[targetIdx] !== current.activePageId) {
        switchPage(ids[targetIdx])
      } else if (!ids[targetIdx]) {
        goToPage(rule.pageIndex)
      }
    }
    const page = activePage()
    if (!page) return 'no active desktop.'
    const existing = find(appId)
    if (existing?.mode === 'minimized') return restore(appId)
    if (existing) {
      if (req) return resize(appId, req)
      update([], existing.id)
      return `${label} is already here.`
    }
    pushHistory()
    const size =
      req && req !== 'up' && req !== 'down'
        ? nearestSize(appId, req)
        : rule?.size
          ? nearestSize(appId, rule.size)
          : defaultSize
    const slot = findSlot(onGrid(), size)
    const fresh: AppInstance = {
      ...instance(appId, size, slot ?? { col: 0, row: 0 }),
      ...(rule?.floating ? { mode: 'floating' as const } : {}),
      ...(rule?.pinned ? { pinned: true } : {}),
    }
    let madeRoom = false
    if (fresh.mode === 'floating' || slot) {
      update([fresh], fresh.id)
    } else {
      const packed = pack([...onGrid(), fresh])
      if (!packed && appId === 'search-results' && !req) return open(appId, '1x1')
      if (!packed) return `no room for ${label}. hide something first.`
      update(packed, fresh.id)
      madeRoom = true
    }
    // Sticky apps open on every page.
    if (rule?.sticky && !current.stickyAppIds.includes(appId)) {
      current.stickyAppIds.push(appId)
    }
    if (current.stickyAppIds.includes(appId)) {
      for (const [pid, p] of Object.entries(current.pages)) {
        if (pid === current.activePageId) continue
        const already = p.instances.find((i) => i.appId === appId && i.mode !== 'minimized')
        if (!already) {
          const s2 = findSlot(p.instances.filter((i) => i.mode !== 'minimized' && !i.exiting), size)
          const f2 = instance(appId, size, s2 ?? { col: 0, row: 0 })
          const p2 = pack([...p.instances.filter((i) => i.mode !== 'minimized' && !i.exiting), f2])
          if (p2) {
            p.instances = p2
            if (!p.focusedId) p.focusedId = f2.id
          }
        }
      }
      set(current)
    }
    return madeRoom ? `made room and placed ${label}.` : `placed ${label}.`
  }

  const close = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    pushHistory()
    if (it.mode === 'minimized') remove(it.id)
    else update([{ ...it, exiting: true }], current.focusedId === it.id ? null : current.focusedId)
    // Sticky apps: close on every page.
    if (current.stickyAppIds.includes(appId)) {
      for (const p of Object.values(current.pages)) {
        p.instances = p.instances.filter((i) => i.id !== it.id)
      }
      set(current)
    }
    return `closed ${label}.`
  }

  const closeAll = (): string => {
    if (live().length === 0) return 'nothing to close.'
    const page = activePage()
    if (!page) return 'nothing to close.'
    pushHistory()
    page.instances = page.instances
      .filter((i) => i.mode !== 'minimized' || i.exiting)
      .map((i) => ({ ...i, exiting: true }))
    page.focusedId = null
    set(current)
    return 'cleared the desk.'
  }

  /** Drops an instance from the active page. The grid calls this when an exit animation finishes. */
  const remove = (id: string) => {
    const removed = current.instances.find((it) => it.id === id)
    const page = activePage()
    if (page) {
      page.instances = page.instances.filter((i) => i.id !== id)
      if (page.focusedId === id) page.focusedId = null
    }
    set({
      ...current,
      ...(removed?.appId === 'browser' && !find('browser') ? { searchReader: undefined } : {}),
      ...(removed?.appId === 'search-results' && !find('search-results') ? { searchResults: undefined } : {}),
    })
  }

  const resize = (appId: AppId, req: SizeRequest): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return open(appId, req)
    const size = resolveSize(appId, it.size, req)
    if (size === it.size) return `${label} is already ${size}.`
    if (it.mode === 'minimized') {
      pushHistory()
      update([{ ...it, size }])
      return `${label} will be ${size} when restored.`
    }
    pushHistory()
    const result = place(it, size)
    if (result === 'placed') return `${label} is now ${size}.`
    if (result === 'packed') return `rearranged to make ${label} ${size}.`
    return `not enough room to make ${label} ${size}.`
  }

  /** Drag-resize: set an exact size, in place. Never rearranges the desk. */
  const setSize = (appId: AppId, size: Size): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    if (!allowsSize(appId, size)) return `${label} can't be ${size}.`
    if (size === it.size) return `${label} is already ${size}.`
    if (it.mode === 'minimized') {
      pushHistory()
      update([{ ...it, size }])
      return `${label} will be ${size} when restored.`
    }
    const others = onGrid().filter((o) => o.id !== it.id)
    if (!fits(others, size, it)) return `not enough room to make ${label} ${size}.`
    pushHistory()
    update([{ ...it, size }], it.id)
    return `${label} is now ${size}.`
  }

  const minimize = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    if (it.mode === 'minimized') return `${label} is already minimized.`
    pushHistory()
    update([{ ...it, mode: 'minimized' }], current.focusedId === it.id ? null : current.focusedId)
    return `minimized ${label}.`
  }

  const restore = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    if (it.mode !== 'minimized') {
      update([], it.id)
      return `${label} is already on screen.`
    }
    pushHistory()
    const result = place(it, it.size)
    if (result) return `restored ${label}.`
    return `no room to restore ${label}. hide something first.`
  }

  const fullscreen = (appId: AppId): string => {
    const { label, fullscreen: supported } = getApp(appId)
    if (!supported) return `${label} doesn't have a fullscreen view.`
    let it = find(appId)
    if (!it || it.mode === 'minimized') {
      const reply = it ? restore(appId) : open(appId)
      it = find(appId)
      if (!it || it.mode === 'minimized') return reply
    }
    if (it.mode === 'fullscreen') return `${label} is already fullscreen.`
    const others = live()
      .filter((i) => i.mode === 'fullscreen')
      .map((i) => ({ ...i, mode: 'widget' as const }))
    update([...others, { ...it, mode: 'fullscreen' }], it.id)
    return `${label} is fullscreen.`
  }

  const exitFullscreen = (): string => {
    const full = live().filter((i) => i.mode === 'fullscreen')
    if (full.length === 0) return 'nothing is fullscreen.'
    update(full.map((i) => ({ ...i, mode: 'widget' as const })))
    return 'back to the grid.'
  }

  const focus = (id: string) => {
    const page = activePage()
    if (page) page.focusedId = id
    set(current)
  }

  // --- tiling / focus verbs ---

  const findFocused = (): AppInstance | null => {
    const id = current.focusedId
    return id ? current.instances.find((i) => i.id === id) ?? null : null
  }

  const centerOf = (it: AppInstance) => {
    const d = sizeDims(it.size)
    return { x: it.col + d.w / 2, y: it.row + d.h / 2 }
  }

  const gridCandidates = () =>
    current.instances.filter((i) => i.mode === 'widget' && !i.exiting)

  const focusByDirection = (dir: 'left' | 'right' | 'up' | 'down'): string => {
    const focused = findFocused()
    if (!focused || focused.mode !== 'widget') return 'nothing focusable is on the grid.'
    const f = centerOf(focused)
    const others = gridCandidates().filter((i) => i.id !== focused.id)
    const inDir = others.filter((it) => {
      const c = centerOf(it)
      if (dir === 'left') return c.x < f.x
      if (dir === 'right') return c.x > f.x
      if (dir === 'up') return c.y < f.y
      return c.y > f.y
    })
    if (inDir.length === 0) return `nothing to focus to the ${dir}.`
    const nearest = inDir.reduce((best, it) => {
      const cd = Math.hypot(centerOf(it).x - f.x, centerOf(it).y - f.y)
      const bd = Math.hypot(centerOf(best).x - f.x, centerOf(best).y - f.y)
      return cd < bd ? it : best
    })
    update([], nearest.id)
    return `focused ${getApp(nearest.appId).label}.`
  }

  const focusNext = (): string => {
    const grid = gridCandidates()
    if (grid.length === 0) return 'nothing on the grid.'
    const focused = findFocused()
    let idx = focused ? grid.findIndex((i) => i.id === focused.id) : -1
    idx = (idx + 1) % grid.length
    update([], grid[idx].id)
    return `focused ${getApp(grid[idx].appId).label}.`
  }

  const focusPrev = (): string => {
    const grid = gridCandidates()
    if (grid.length === 0) return 'nothing on the grid.'
    const focused = findFocused()
    let idx = focused ? grid.findIndex((i) => i.id === focused.id) : -1
    idx = (idx - 1 + grid.length) % grid.length
    update([], grid[idx].id)
    return `focused ${getApp(grid[idx].appId).label}.`
  }

  const toggleFloating = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    pushHistory()
    const next: AppMode = it.mode === 'floating' ? 'widget' : 'floating'
    update([{ ...it, mode: next }], current.focusedId === it.id ? it.id : current.focusedId)
    return next === 'floating' ? `floated ${label}.` : `returned ${label} to the grid.`
  }

  const togglePin = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    pushHistory()
    const nextPinned = !it.pinned
    const updated: AppInstance = { ...it }
    if (nextPinned) updated.pinned = true
    else delete updated.pinned
    update([updated], current.focusedId === it.id ? it.id : current.focusedId)
    return nextPinned ? `pinned ${label} on top.` : `unpinned ${label}.`
  }

  const grow = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    const d = sizeDims(it.size)
    return setSize(appId, makeSize(d.w + 1, d.h))
  }

  const shrink = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    const d = sizeDims(it.size)
    return setSize(appId, makeSize(Math.max(1, d.w - 1), Math.max(1, d.h - 1)))
  }

  const center = (appId: AppId): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    const d = sizeDims(it.size)
    const slot = { col: Math.floor((COLS - d.w) / 2), row: Math.floor((ROWS - d.h) / 2) }
    const others = onGrid().filter((i) => i.id !== it.id)
    if (!fits(others, it.size, slot)) return `not enough room to center ${label}.`
    update([{ ...it, ...slot }], it.id)
    return `centered ${label}.`
  }

  const resetSize = (appId: AppId): string => {
    const { label, defaultSize } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    if (it.size === defaultSize) return `${label} is already ${defaultSize}.`
    return setSize(appId, defaultSize)
  }

  const moveDirection = (appId: AppId, dir: 'left' | 'right' | 'up' | 'down'): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    if (it.mode !== 'widget') return `${label} isn't on the grid.`
    const f = centerOf(it)
    const others = gridCandidates().filter((i) => i.id !== it.id)
    const inDir = others.filter((t) => {
      const c = centerOf(t)
      if (dir === 'left') return c.x < f.x
      if (dir === 'right') return c.x > f.x
      if (dir === 'up') return c.y < f.y
      return c.y > f.y
    })
    if (inDir.length === 0) return `nothing to swap with to the ${dir}.`
    const nearest = inDir.reduce((best, t) => {
      const cd = Math.hypot(centerOf(t).x - f.x, centerOf(t).y - f.y)
      const bd = Math.hypot(centerOf(best).x - f.x, centerOf(best).y - f.y)
      return cd < bd ? t : best
    })
    pushHistory()
    update(
      [
        { ...it, col: nearest.col, row: nearest.row },
        { ...nearest, col: it.col, row: it.row },
      ],
      it.id
    )
    return `moved ${label} ${dir}.`
  }

  /** Drag-and-drop repositioning: a free cell takes the widget, an equal-size
   *  widget swaps with it, and a lone different-size widget steps aside. */
  const move = (appId: AppId, col: number, row: number): string => {
    const { label } = getApp(appId)
    const it = find(appId)
    if (!it) return `${label} isn't open.`
    if (it.mode === 'minimized') return `${label} is minimized — restore it first.`
    if (it.mode === 'fullscreen') return `${label} is fullscreen right now.`
    const d = sizeDims(it.size)
    const target = {
      col: Math.max(0, Math.min(COLS - d.w, col)),
      row: Math.max(0, Math.min(ROWS - d.h, row)),
    }
    if (target.col === it.col && target.row === it.row) return `${label} is already there.`
    const others = onGrid().filter((o) => o.id !== it.id)
    if (fits(others, it.size, target)) {
      pushHistory()
      update([{ ...it, ...target }], it.id)
      return `moved ${label}.`
    }
    const blockers = intersecting(others, it.size, target)
    if (blockers.length === 1) {
      const o = blockers[0]
      const rest = others.filter((x) => x.id !== o.id)
      const occupied = [...rest, { ...it, ...target }]
      const home = { col: it.col, row: it.row }
      if (o.size === it.size && fits(occupied, o.size, home)) {
        pushHistory()
        update([{ ...it, ...target }, { ...o, ...home }], it.id)
        return `swapped ${label} and ${getApp(o.appId).label}.`
      }
      const spot = fits(occupied, o.size, home) ? home : findSlot(occupied, o.size, undefined, home)
      if (spot) {
        pushHistory()
        update([{ ...it, ...target }, { ...o, ...spot }], it.id)
        return `moved ${label}; ${getApp(o.appId).label} stepped aside.`
      }
    }
    return `no room to put ${label} there.`
  }

  // --- multi-desktop (pages) ---

  let hiddenByDesktop: AppId[] = []
  const showDesktop = (): string => {
    const grid = onGrid().filter((i) => !i.pinned)
    if (grid.length === 0) return 'desktop is already clear.'
    pushHistory()
    hiddenByDesktop = grid.map((i) => i.appId)
    update(grid.map((i) => ({ ...i, mode: 'minimized' as const })), null)
    return 'cleared the desk.'
  }

  const hideDesktop = (): string => {
    if (hiddenByDesktop.length === 0) return 'nothing was hidden.'
    const toRestore = [...hiddenByDesktop]
    hiddenByDesktop = []
    pushHistory()
    let restored = 0
    for (const appId of toRestore) {
      const it = find(appId)
      if (it && it.mode === 'minimized') {
        const result = place(it, it.size)
        if (result) restored++
      }
    }
    return restored === 0 ? 'nothing to restore.' : `restored ${restored} window${restored === 1 ? '' : 's'}.`
  }

  // Page metadata (names + sticky preference) kept beside the layouts.
  const pageMeta = new Map<string, { name: string; stickyAppIds: AppId[] }>()
  if (initial.pageNames) {
    for (const [id, name] of Object.entries(initial.pageNames)) {
      if (current.pages[id] && typeof name === 'string' && name.trim()) {
        pageMeta.set(id, { name: name.trim(), stickyAppIds: [...(initial.stickyAppIds ?? [])] })
      }
    }
  }

  const defaultNameFor = (pageId: string): string =>
    pageId === 'desktop-1'
      ? 'Main'
      : pageId === 'desktop-2'
        ? 'Workspace'
        : pageId === 'desktop-3'
          ? 'Agents & Lab'
          : pageId

  const initPageMeta = (pageId: string, name: string) => {
    if (!pageMeta.has(pageId)) pageMeta.set(pageId, { name, stickyAppIds: [...current.stickyAppIds] })
  }

  const syncPageNames = () => {
    const names: Record<string, string> = {}
    for (const id of Object.keys(current.pages)) {
      const m = pageMeta.get(id)
      if (m && m.name && m.name !== id) names[id] = m.name
    }
    if (Object.keys(names).length > 0) current.pageNames = names
    else delete current.pageNames
  }

  const getPagesMeta = (): DesktopPage[] =>
    Object.keys(current.pages).map((id) => {
      const m = pageMeta.get(id)
      return {
        id,
        name: m?.name ?? defaultNameFor(id),
        stickyAppIds: m?.stickyAppIds ?? [...current.stickyAppIds],
      }
    })

  const pageLabel = (pageId: string): string => pageMeta.get(pageId)?.name ?? defaultNameFor(pageId)

  const switchPage = (pageId: string): string => {
    const page = current.pages[pageId]
    if (!page) return `desktop "${pageId}" doesn't exist.`
    if (current.activePageId === pageId) return `already on ${pageLabel(pageId)}.`
    current.activePageId = pageId
    // Sticky apps follow you: ensure every sticky app has a live instance on the target page.
    const sticky = Array.from(new Set([...(pageMeta.get(pageId)?.stickyAppIds ?? []), ...current.stickyAppIds]))
    for (const appId of sticky) {
      const already = page.instances.find((i) => i.appId === appId && i.mode !== 'minimized' && !i.exiting)
      if (!already) {
        const size = getApp(appId).defaultSize
        const slot = findSlot(page.instances.filter((i) => i.mode !== 'minimized' && !i.exiting), size)
        const f = instance(appId, size, slot ?? { col: 0, row: 0 })
        page.instances = [...page.instances, f]
      }
    }
    set(current)
    return `switched to ${pageLabel(pageId)}.`
  }

  const createPage = (name: string): string => {
    const clean = name.trim() || `Desktop ${Object.keys(current.pages).length + 1}`
    let id = `desktop-${Date.now().toString(36)}-${++seq}`
    while (current.pages[id]) id = `desktop-${Date.now().toString(36)}-${++seq}`
    current.pages[id] = { instances: [], focusedId: null }
    initPageMeta(id, clean)
    syncPageNames()
    return switchPage(id)
  }

  const removePage = (pageId: string, force = false): string => {
    const page = current.pages[pageId]
    if (!page) return `desktop "${pageId}" doesn't exist.`
    if (Object.keys(current.pages).length <= 1) return "can't remove the only desktop."
    const label = pageLabel(pageId)
    const liveCount = page.instances.filter((i) => !i.exiting).length
    if (liveCount > 0 && !force) return `desktop "${label}" isn't empty. close its apps first.`
    delete current.pages[pageId]
    pageMeta.delete(pageId)
    syncPageNames()
    if (current.activePageId === pageId) {
      current.activePageId = Object.keys(current.pages)[0] ?? null
    }
    set(current)
    return `removed desktop "${label}".`
  }

  const renamePage = (pageId: string, name: string): string => {
    const page = current.pages[pageId]
    if (!page) return `desktop "${pageId}" doesn't exist.`
    const clean = name.trim()
    if (!clean) return 'desktop name cannot be empty.'
    initPageMeta(pageId, clean)
    pageMeta.get(pageId)!.name = clean
    syncPageNames()
    set(current)
    return `renamed to ${clean}.`
  }

  const nextPage = (): string => {
    const ids = Object.keys(current.pages)
    if (ids.length <= 1) return 'only one desktop open.'
    const idx = current.activePageId ? ids.indexOf(current.activePageId) : 0
    const nextId = ids[(idx + 1) % ids.length]
    return switchPage(nextId)
  }

  const prevPage = (): string => {
    const ids = Object.keys(current.pages)
    if (ids.length <= 1) return 'only one desktop open.'
    const idx = current.activePageId ? ids.indexOf(current.activePageId) : 0
    const prevId = ids[(idx - 1 + ids.length) % ids.length]
    return switchPage(prevId)
  }

  const goToPage = (index: number): string => {
    if (index < 1 || index > 9) return `desktop ${index} is out of range.`
    const ids = Object.keys(current.pages)
    if (ids[index - 1]) return switchPage(ids[index - 1])
    return createPage(`Desktop ${index}`)
  }

  const moveFocusedToPage = (index: number): string => {
    if (index < 1 || index > 9) return `desktop ${index} is out of range.`
    const it = findFocused()
    if (!it) return 'nothing is focused.'
    const ids = Object.keys(current.pages)
    let targetId = ids[index - 1]
    if (!targetId) {
      const label = `Desktop ${index}`
      let id = `desktop-${Date.now().toString(36)}-${++seq}`
      while (current.pages[id]) id = `desktop-${Date.now().toString(36)}-${++seq}`
      current.pages[id] = { instances: [], focusedId: null }
      initPageMeta(id, label)
      syncPageNames()
      targetId = id
    }
    return moveWindowToPage(it.id, targetId)
  }

  const setSticky = (appId: AppId, sticky: boolean): string => {
    const { label } = getApp(appId)
    for (const meta of pageMeta.values()) {
      if (sticky) {
        if (!meta.stickyAppIds.includes(appId)) meta.stickyAppIds.push(appId)
      } else {
        meta.stickyAppIds = meta.stickyAppIds.filter((a) => a !== appId)
      }
    }
    if (sticky && !current.stickyAppIds.includes(appId)) current.stickyAppIds.push(appId)
    else if (!sticky) current.stickyAppIds = current.stickyAppIds.filter((a) => a !== appId)
    set(current)
    return sticky ? `${label} will open on every desktop.` : `${label} stays on its own desktop.`
  }

  const openOnPage = (appId: AppId, pageId: string, req?: SizeRequest): string => {
    const page = current.pages[pageId]
    if (!page) return `desktop "${pageId}" doesn't exist.`
    const { label, defaultSize } = getApp(appId)
    const existing = page.instances.find((i) => i.appId === appId && !i.exiting)
    if (existing) return `${label} is already on ${pageLabel(pageId)}.`
    const size = req && req !== 'up' && req !== 'down' ? nearestSize(appId, req) : defaultSize
    const others = page.instances.filter((i) => i.mode !== 'minimized' && i.mode !== 'floating' && !i.exiting)
    const slot = findSlot(others, size)
    const fresh = instance(appId, size, slot ?? { col: 0, row: 0 })
    const packed = slot ? null : pack([...others, fresh])
    if (slot) {
      page.instances = [...page.instances, fresh]
    } else if (packed) {
      page.instances = packed
    } else {
      return `no room for ${label} on ${pageLabel(pageId)}.`
    }
    set(current)
    return `placed ${label} on ${pageLabel(pageId)}.`
  }

  const moveWindowToPage = (windowId: string, pageId: string): string => {
    const page = current.pages[pageId]
    if (!page) return `desktop "${pageId}" doesn't exist.`
    const it = current.instances.find((i) => i.id === windowId && !i.exiting)
    if (!it) return 'window not found.'
    if (current.activePageId === pageId) return "that window's already here."
    const others = page.instances.filter((i) => i.mode !== 'minimized' && i.mode !== 'floating' && !i.exiting)
    const slot = findSlot(others, it.size)
    if (!slot) return `no room on ${pageLabel(pageId)} for ${getApp(it.appId).label}.`
    pushHistory()
    const pageIdFrom = current.activePageId
    const fromPage = pageIdFrom ? current.pages[pageIdFrom] : null
    if (fromPage) {
      fromPage.instances = fromPage.instances.filter((i) => i.id !== windowId)
      if (fromPage.focusedId === windowId) fromPage.focusedId = null
    }
    page.instances = [...page.instances, { ...it, ...slot }]
    set(current)
    return `moved ${getApp(it.appId).label} to ${pageLabel(pageId)}.`
  }

  const tidy = (): string => {
    const grid = onGrid()
    const packed = pack(grid)
    if (!packed || packed.every((p, i) => p.col === grid[i].col && p.row === grid[i].row)) return 'already tidy.'
    pushHistory()
    update(packed)
    return 'tidied up.'
  }

  const undo = (): string => {
    const prev = undoStack.pop()
    if (!prev) return 'nothing to undo.'
    redoStack.push(snapshotDesk())
    restoreHistorySnap(prev)
    return 'undid last desk change.'
  }

  const redo = (): string => {
    const next = redoStack.pop()
    if (!next) return 'nothing to redo.'
    undoStack.push(snapshotDesk())
    restoreHistorySnap(next)
    return 'redid desk change.'
  }

  const getTemplates = (): LayoutTemplate[] => listLayoutTemplates()

  const saveTemplate = (name: string): string => {
    const clean = name.trim()
    if (!clean) return 'template name cannot be empty.'
    const items = live().map((i) => ({
      appId: i.appId,
      size: i.size,
      mode: i.mode,
      col: i.col,
      row: i.row,
      ...(i.pinned ? { pinned: true } : {}),
    }))
    if (items.length === 0) return 'open at least one widget to save a template.'
    saveCustomTemplate({
      id: `tpl-${Date.now().toString(36)}`,
      name: clean,
      instances: items,
    })
    listeners.forEach((l) => l())
    return `saved template "${clean}".`
  }

  const applyTemplate = (idOrName: string): string => {
    const q = idOrName.trim().toLowerCase()
    const tpl = listLayoutTemplates().find(
      (t) => t.id.toLowerCase() === q || t.name.toLowerCase() === q,
    )
    if (!tpl) return `template "${idOrName}" not found.`
    const page = activePage()
    if (!page) return 'no active desktop.'
    pushHistory()
    const next: AppInstance[] = []
    for (const item of tpl.instances) {
      if (!isAppId(item.appId)) continue
      const size = nearestSize(item.appId, item.size)
      const onGridNow = next.filter((x) => x.mode !== 'minimized' && x.mode !== 'floating')
      const wanted =
        typeof item.col === 'number' && typeof item.row === 'number'
          ? { col: item.col, row: item.row }
          : undefined
      const slot =
        wanted && fits(onGridNow, size, wanted)
          ? wanted
          : findSlot(onGridNow, size)
      if (!slot && item.mode !== 'floating' && item.mode !== 'minimized') continue
      next.push({
        id: newId(item.appId),
        appId: item.appId,
        size,
        ...(slot ?? { col: 0, row: 0 }),
        mode: item.mode,
        ...(item.pinned ? { pinned: true } : {}),
      })
    }
    page.instances = next
    page.focusedId = next[0]?.id ?? null
    set(current)
    return `applied template "${tpl.name}".`
  }

  const deleteTemplate = (id: string): string => {
    const ok = removeCustomTemplate(id)
    listeners.forEach((l) => l())
    return ok ? 'deleted template.' : 'built-in templates cannot be deleted.'
  }

  const openAllApps = (): string => {
    pushHistory()
    const { pages: nextPages, pageNames } = buildShowcasePages()
    current.pages = nextPages
    current.activePageId = 'desktop-1'
    current.pageNames = pageNames
    pageMeta.clear()
    for (const [pid, name] of Object.entries(pageNames)) {
      pageMeta.set(pid, { name, stickyAppIds: [...current.stickyAppIds] })
    }
    set(current)
    return `opened all ${APP_IDS.length} apps across ${Object.keys(nextPages).length} desktops.`
  }

  const getRules = (): Partial<Record<AppId, WindowRule>> => readWindowRules()

  const setRule = (appId: AppId, rule: WindowRule | null): string => {
    writeWindowRule(appId, rule)
    listeners.forEach((l) => l())
    return rule ? `saved rule for ${getApp(appId).label}.` : `cleared rule for ${getApp(appId).label}.`
  }

  /** Replace the whole desk with a saved one (restore on launch). */
  const hydrate = (next: DesktopState) => {
    pageMeta.clear()
    if (next.pageNames) {
      for (const [id, name] of Object.entries(next.pageNames)) {
        if (next.pages[id] && typeof name === 'string' && name.trim()) {
          pageMeta.set(id, { name: name.trim(), stickyAppIds: [...(next.stickyAppIds ?? [])] })
        }
      }
    }
    set({
      pages: next.pages,
      activePageId: next.activePageId,
      instances: next.pages?.[next.activePageId ?? '']?.instances ?? [],
      focusedId: next.pages?.[next.activePageId ?? '']?.focusedId ?? null,
      stickyAppIds: next.stickyAppIds ?? [],
      ...(next.pageNames && Object.keys(next.pageNames).length > 0 ? { pageNames: { ...next.pageNames } } : {}),
      searchResults: next.searchResults,
      browserSearch: next.browserSearch,
      searchReader: next.searchReader,
    })
  }

  return {
    startBrowserSearch(query: string, page?: SearchPayload) {
      const reply = open('browser')
      const browser = find('browser')
      if (!browser || browser.mode === 'minimized') return reply
      if (browser.mode !== 'fullscreen') exitFullscreen()
      set({ ...current, searchReader: undefined, browserSearch: { query, page } })
      return 'Searching the web.'
    },
    consumeBrowserSearch() {
      const request = current.browserSearch
      if (request) set({ ...current, browserSearch: undefined })
      return request
    },
    presentSearch(data: ResultSet) {
      const message = open('search-results')
      const it = find('search-results')
      if (!it || it.mode === 'minimized') return message
      if (it.mode !== 'fullscreen') exitFullscreen()
      set({ ...current, searchResults: data, searchReader: undefined })
    },
    openSearchReader(hit: SearchResult) {
      const message = fullscreen('browser')
      if (find('browser')?.mode !== 'fullscreen') return message
      set({ ...current, searchReader: hit })
    },
    leaveSearchReader() {
      set({ ...current, searchReader: undefined })
      exitFullscreen()
      open('search-results')
    },
    getState: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    find,
    findAnywhere,
    open,
    close,
    closeAll,
    remove,
    resize,
    setSize,
    minimize,
    restore,
    fullscreen,
    exitFullscreen,
    focus,
    move,
    tidy,
    hydrate,
    focusByDirection,
    focusNext,
    focusPrev,
    findFocused,
    toggleFloating,
    togglePin,
    grow,
    shrink,
    center,
    resetSize,
    moveDirection,
    getPages: getPagesMeta,
    switchPage,
    createPage,
    removePage,
    renamePage,
    nextPage,
    prevPage,
    goToPage,
    moveFocusedToPage,
    setSticky,
    openOnPage,
    moveWindowToPage,
    showDesktop,
    hideDesktop,
    undo,
    redo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    getTemplates,
    saveTemplate,
    applyTemplate,
    deleteTemplate,
    openAllApps,
    getRules,
    setRule,
  }
}

const RULES_KEY = 'nexus-window-rules-v1'
const TEMPLATES_KEY = 'nexus-layout-templates-v1'

const BUILTIN_TEMPLATES: LayoutTemplate[] = [
  {
    id: 'builtin-focus',
    name: 'Focus',
    builtin: true,
    instances: [
      { appId: 'clock', size: '2x2', mode: 'widget', col: 0, row: 0 },
      { appId: 'notes', size: '2x2', mode: 'widget', col: 2, row: 0 },
      { appId: 'music', size: '2x1', mode: 'widget', col: 4, row: 0 },
      { appId: 'timer', size: '2x1', mode: 'widget', col: 4, row: 1 },
    ],
  },
  {
    id: 'builtin-research',
    name: 'Research',
    builtin: true,
    instances: [
      { appId: 'browser', size: '2x2', mode: 'widget', col: 0, row: 0 },
      { appId: 'reader', size: '2x2', mode: 'widget', col: 2, row: 0 },
      { appId: 'memory', size: '2x2', mode: 'widget', col: 4, row: 0 },
      { appId: 'notes', size: '2x2', mode: 'widget', col: 0, row: 2 },
      { appId: 'documents', size: '2x2', mode: 'widget', col: 2, row: 2 },
    ],
  },
  {
    id: 'builtin-developer',
    name: 'Developer',
    builtin: true,
    instances: [
      { appId: 'terminal', size: '4x2', mode: 'widget', col: 0, row: 0 },
      { appId: 'files', size: '2x2', mode: 'widget', col: 4, row: 0 },
      { appId: 'agents', size: '2x2', mode: 'widget', col: 0, row: 2 },
      { appId: 'tools', size: '2x2', mode: 'widget', col: 2, row: 2 },
      { appId: 'monitor', size: '2x1', mode: 'widget', col: 4, row: 2 },
    ],
  },
]

function readWindowRules(): Partial<Record<AppId, WindowRule>> {
  try {
    const raw = localStorage.getItem(RULES_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, WindowRule>) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Partial<Record<AppId, WindowRule>>) : {}
  } catch {
    return {}
  }
}

function writeWindowRule(appId: AppId, rule: WindowRule | null) {
  try {
    const rules = readWindowRules()
    if (!rule) delete rules[appId]
    else rules[appId] = rule
    localStorage.setItem(RULES_KEY, JSON.stringify(rules))
  } catch {
    /* ignore */
  }
}

function listLayoutTemplates(): LayoutTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY)
    const custom = raw ? (JSON.parse(raw) as LayoutTemplate[]) : []
    return [...BUILTIN_TEMPLATES, ...(Array.isArray(custom) ? custom : [])]
  } catch {
    return [...BUILTIN_TEMPLATES]
  }
}

function saveCustomTemplate(tpl: LayoutTemplate) {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY)
    const custom = raw ? (JSON.parse(raw) as LayoutTemplate[]) : []
    const next = [...(Array.isArray(custom) ? custom : []).filter((t) => t.name.toLowerCase() !== tpl.name.toLowerCase()), tpl]
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

function removeCustomTemplate(id: string): boolean {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY)
    const custom = raw ? (JSON.parse(raw) as LayoutTemplate[]) : []
    if (!Array.isArray(custom)) return false
    const filtered = custom.filter((t) => t.id !== id)
    if (filtered.length === custom.length) return false
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(filtered))
    return true
  } catch {
    return false
  }
}

// --- persistence ---

/** Write-through to the localStorage cache. The SQLite copy is synced by the provider. */
function save(state: DesktopState) {
  writeCache(makeEnvelope(state))
}

/** Last cached desktop, cleaned up. Falls back to the default layout if it's missing or broken. */
export function loadDesktop(): DesktopState {
  const cached = readCache()
  return (cached && sanitizeDesktop(cached.session)) ?? defaultDesktop()
}

/**
 * Validate an untrusted saved desk (cache or SQLite). Accepts the new multi-page
 * shape `{ pages, activePageId, ... }` and the legacy single-page shape
 * `{ instances, focusedId }` (migrated to one page). Drops unknown apps, sizes
 * and duplicates, and re-packs if the layout no longer fits. Null if unusable.
 */
export function sanitizeDesktop(raw: unknown): DesktopState | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>

  const pagesRaw = r.pages
  let pages: Record<string, PageState> = {}
  let activePageId: string | null = null

  if (isObject(pagesRaw)) {
    // New multi-page shape.
    activePageId = typeof r.activePageId === 'string' ? r.activePageId : null
    for (const [id, pageRaw] of Object.entries(pagesRaw)) {
      if (!isObject(pageRaw)) continue
      const { instances, focusedId } = pageRaw as Record<string, unknown>
      if (!Array.isArray(instances)) continue
      const valid: AppInstance[] = []
      const seen = new Set<AppId>()
      for (const inst of instances) {
        if (!inst || typeof inst !== 'object') continue
        const { id, appId, size, col, row, mode, pinned } = inst as Record<string, unknown>
        if (typeof id !== 'string' || !isAppId(appId) || seen.has(appId)) continue
        if (!isSize(size)) continue
        const clampedSize = nearestSize(appId, clampSize(size))
        if (!Number.isInteger(col) || !Number.isInteger(row)) continue
        seen.add(appId)
        valid.push({
          id,
          appId,
          size: clampedSize,
          col: col as number,
          row: row as number,
          mode: MODES.includes(mode as AppMode) ? (mode as AppMode) : 'widget',
          ...(pinned === true ? { pinned: true } : {}),
        })
      }
      const grid = valid.filter((i) => i.mode !== 'minimized' && i.mode !== 'floating')
      const validLayout = grid.every((it, idx) => fits(grid.slice(0, idx), it.size, it))
      const finalInstances = validLayout ? valid : (pack(grid) ?? [])
      pages[id] = {
        instances: finalInstances,
        focusedId:
          typeof focusedId === 'string' && finalInstances.some((i) => i.id === focusedId) ? focusedId : null,
      }
    }
    if (!activePageId || !pages[activePageId]) {
      activePageId = Object.keys(pages)[0] ?? null
    }
  } else if (Array.isArray(r.instances)) {
    // Legacy single-page shape: migrate to one page.
    const instances = r.instances as unknown[]
    const valid: AppInstance[] = []
    const seen = new Set<AppId>()
    for (const inst of instances) {
      if (!inst || typeof inst !== 'object') continue
      const { id, appId, size, col, row, mode } = inst as Record<string, unknown>
      if (typeof id !== 'string' || !isAppId(appId) || seen.has(appId)) continue
      if (!isSize(size)) continue
      const clampedSize = nearestSize(appId, clampSize(size))
      if (!Number.isInteger(col) || !Number.isInteger(row)) continue
      seen.add(appId)
      valid.push({
        id,
        appId,
        size: clampedSize,
        col: col as number,
        row: row as number,
        mode: MODES.includes(mode as AppMode) ? (mode as AppMode) : 'widget',
      })
    }
    const grid = valid.filter((i) => i.mode !== 'minimized' && i.mode !== 'floating')
    const finalInstances = grid.every((it, idx) => fits(grid.slice(0, idx), it.size, it))
      ? valid
      : (pack(grid) ?? [])
    pages['desktop-1'] = {
      instances: finalInstances,
      focusedId:
        typeof r.focusedId === 'string' && finalInstances.some((i) => i.id === r.focusedId)
          ? (r.focusedId as string)
          : null,
    }
    activePageId = 'desktop-1'
  } else {
    return null
  }

  if (!pages || Object.keys(pages).length === 0) return null
  if (!activePageId || !pages[activePageId]) activePageId = Object.keys(pages)[0] ?? null
  const page = pages[activePageId!]
  const stickyAppIds = Array.isArray(r.stickyAppIds) ? (r.stickyAppIds as string[]).filter(isAppId) : []
  const pageNames: Record<string, string> = {}
  if (isObject(r.pageNames)) {
    for (const [k, v] of Object.entries(r.pageNames)) {
      if (pages[k] && typeof v === 'string' && v.trim()) {
        pageNames[k] = v.trim()
      }
    }
  }

  return {
    pages,
    activePageId,
    instances: page ? page.instances : [],
    focusedId: page ? page.focusedId : null,
    stickyAppIds,
    ...(Object.keys(pageNames).length > 0 ? { pageNames } : {}),
  }
}

// --- React binding ---

export const DesktopContext = createContext<DesktopStore | null>(null)

const defaultBackend = (): WorkspaceBackend | null =>
  // Tests never reach a real engine (a dev engine on :8000 would get their layouts).
  import.meta.env.MODE === 'test' ? null : createEngineWorkspaceBackend({ baseUrl: engineBaseUrl() })

export function DesktopProvider({
  children,
  initial,
  backend,
}: {
  children: ReactNode
  initial?: DesktopState
  /** Where the SQLite copy lives. Defaults to the engine; null keeps it localStorage-only. */
  backend?: WorkspaceBackend | null
}) {
  const [store] = useState(() => createDesktopStore(initial ?? loadDesktop()))
  const [remote] = useState(() => (backend === undefined ? defaultBackend() : backend))

  useEffect(() => {
    if (!remote) return
    const sync = createWorkspaceSync(store, {
      backend: remote,
      sanitize: sanitizeDesktop,
      onStatus: setSyncStatus,
    })
    void sync.start()
    const onPageHide = () => void sync.flush({ keepalive: true })
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onPageHide()
    }
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      document.removeEventListener('visibilitychange', onVisibility)
      sync.dispose()
    }
  }, [store, remote])

  // A density change re-shapes the grid; tidy re-packs onto it right away so
  // nothing is left off-board until the next command.
  useEffect(() => subscribeGridDensity(() => void store.tidy()), [store])

  return <DesktopContext.Provider value={store}>{children}</DesktopContext.Provider>
}

/** The desktop store plus its current state (re-renders on every change). */
export function useDesktop() {
  const store = useContext(DesktopContext)
  if (!store) throw new Error('useDesktop must be used inside <DesktopProvider>')
  const state = useSyncExternalStore(store.subscribe, store.getState)
  return { state, store }
}
