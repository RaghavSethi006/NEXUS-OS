import { useCallback, useMemo } from 'react'
import {
  useDesktop,
  type AppInstance,
  type LayoutTemplate,
  type SizeRequest,
  type WindowRule,
} from '@/wm/desktopStore'
import { getApp, type AppId } from '@/apps/registry'

// The WM integration seam: the one place the library reaches into the window
// manager, so apps never import `@/wm` directly (plan §6.2). It is thin and
// additive on purpose — the store keeps every capability; this only names the
// requests an app may make: about itself, about the desk, and what's on it.

export interface AppActions {
  /** Fullscreen if the app declares support; otherwise a polite no-op reply. */
  requestFullscreen: () => string
  requestMinimize: () => string
  requestClose: () => string
}

/**
 * App-side window requests, routed through the store like every other command.
 * Commands answer with the same short replies the agent speaks; an app that wants
 * the reply spoken passes it to the agent layer (shell-owned) itself.
 */
export function useAppActions(appId: AppId): AppActions {
  const { store } = useDesktop()

  const requestFullscreen = useCallback(
    () => store.fullscreen(appId),
    [appId, store],
  )
  const requestMinimize = useCallback(() => store.minimize(appId), [appId, store])
  const requestClose = useCallback(() => store.close(appId), [appId, store])

  return { requestFullscreen, requestMinimize, requestClose }
}

/** Every desk command an app may drive, answered with the agent's reply strings. */
export interface DesktopCommands {
  open: (appId: AppId, size?: SizeRequest) => string
  close: (appId: AppId) => string
  resize: (appId: AppId, req: SizeRequest) => string
  minimize: (appId: AppId) => string
  restore: (appId: AppId) => string
  fullscreen: (appId: AppId) => string
  exitFullscreen: () => string
  toggleFloating: (appId: AppId) => string
  togglePin: (appId: AppId) => string
  undo: () => string
  redo: () => string
  canUndo: () => boolean
  canRedo: () => boolean
  tidy: () => string
  closeAll: () => string
  openAllApps: () => string
}

/** Desk-wide commands for the gallery and the window-manager widget. */
export function useDesktopCommands(): DesktopCommands {
  const { store } = useDesktop()
  return useMemo(
    () => ({
      open: (appId, size) => store.open(appId, size),
      close: (appId) => store.close(appId),
      resize: (appId, req) => store.resize(appId, req),
      minimize: (appId) => store.minimize(appId),
      restore: (appId) => store.restore(appId),
      fullscreen: (appId) => store.fullscreen(appId),
      exitFullscreen: () => store.exitFullscreen(),
      toggleFloating: (appId) => store.toggleFloating(appId),
      togglePin: (appId) => store.togglePin(appId),
      undo: () => store.undo(),
      redo: () => store.redo(),
      canUndo: () => store.canUndo(),
      canRedo: () => store.canRedo(),
      tidy: () => store.tidy(),
      closeAll: () => store.closeAll(),
      openAllApps: () => store.openAllApps(),
    }),
    [store],
  )
}

export interface DesktopPageSummary {
  id: string
  name: string
  active: boolean
  windowCount: number
}

export interface DesktopPagesHandle {
  pages: DesktopPageSummary[]
  activePageId: string | null
  stickyAppIds: readonly AppId[]
  switchPage: (pageId: string) => string
  createPage: (name: string) => string
  removePage: (pageId: string, force?: boolean) => string
  renamePage: (pageId: string, name: string) => string
  setSticky: (appId: AppId, sticky: boolean) => string
  exportWorkspace: () => string
  importWorkspace: (jsonText: string) => string
}

/** Multi-desktop / page controls for Settings, Overview, and WM widgets. */
export function useDesktopPages(): DesktopPagesHandle {
  const { state, store } = useDesktop()
  return useMemo(() => {
    const metas = store.getPages()
    const pages: DesktopPageSummary[] = metas.map((m) => ({
      id: m.id,
      name: m.name,
      active: m.id === state.activePageId,
      windowCount: (state.pages[m.id]?.instances ?? []).filter((i) => !i.exiting).length,
    }))
    return {
      pages,
      activePageId: state.activePageId,
      stickyAppIds: state.stickyAppIds,
      switchPage: (pageId) => store.switchPage(pageId),
      createPage: (name) => store.createPage(name),
      removePage: (pageId, force) => store.removePage(pageId, force),
      renamePage: (pageId, name) => store.renamePage(pageId, name),
      setSticky: (appId, sticky) => store.setSticky(appId, sticky),
      exportWorkspace: () =>
        JSON.stringify(
          {
            version: 1,
            exportedAt: new Date().toISOString(),
            desktop: store.getState(),
          },
          null,
          2,
        ),
      importWorkspace: (jsonText) => {
        try {
          const parsed = JSON.parse(jsonText) as Record<string, unknown>
          const raw = parsed && typeof parsed === 'object' && 'desktop' in parsed ? parsed.desktop : parsed
          if (!raw || typeof raw !== 'object') return 'invalid workspace file.'
          const candidate = raw as Record<string, unknown>
          if (!candidate.pages && !candidate.instances) return 'missing pages in workspace file.'
          store.hydrate(candidate as never)
          return 'imported workspace layout.'
        } catch {
          return 'could not parse workspace json.'
        }
      },
    }
  }, [state, store])
}

export interface DesktopTemplatesRulesHandle {
  templates: LayoutTemplate[]
  saveTemplate: (name: string) => string
  applyTemplate: (idOrName: string) => string
  deleteTemplate: (id: string) => string
  rules: Partial<Record<AppId, WindowRule>>
  setRule: (appId: AppId, rule: WindowRule | null) => string
}

export function useDesktopTemplatesRules(): DesktopTemplatesRulesHandle {
  const { state, store } = useDesktop()
  return useMemo(
    () => ({
      templates: store.getTemplates(),
      saveTemplate: (name) => store.saveTemplate(name),
      applyTemplate: (idOrName) => store.applyTemplate(idOrName),
      deleteTemplate: (id) => store.deleteTemplate(id),
      rules: store.getRules(),
      setRule: (appId, rule) => store.setRule(appId, rule),
    }),
    [state, store],
  )
}

/** What's on the desk, for status dots and lists (excludes exiting instances). */
export function useDesktopInstances(): readonly AppInstance[] {
  const { state } = useDesktop()
  return useMemo(() => state.instances.filter((it) => !it.exiting), [state.instances])
}
