import { useEffect, useState } from 'react'
import { getApp } from '@/apps/registry'
import { useDesktop } from '@/wm/desktopStore'
import { Button, Input, Kbd } from '@/ui'

interface OverviewModalProps {
  open: boolean
  onClose: () => void
}

/**
 * Activity Overview / Task View: every virtual desktop side by side, with its
 * live apps, inline rename, add/remove desktop, and cross-desktop window move.
 */
export function OverviewModal({ open, onClose }: OverviewModalProps) {
  const { state, store } = useDesktop()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [movingWindow, setMovingWindow] = useState<{ id: string; label: string; fromPageId: string } | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setEditingId(null)
      setMovingWindow(null)
      setStatus(null)
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (movingWindow) setMovingWindow(null)
        else onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, movingWindow, onClose])

  if (!open) return null

  const pages = store.getPages()

  const commitRename = (pageId: string) => {
    if (draftName.trim()) {
      setStatus(store.renamePage(pageId, draftName.trim()))
    }
    setEditingId(null)
  }

  return (
    <div
      className="nx-overview-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="desktop overview"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="nx-overview-panel nx-glass">
        <header className="nx-overview-head">
          <div className="nx-overview-title-group">
            <span className="nx-overview-title">overview</span>
            <span className="nx-overview-sub">
              {pages.length} {pages.length === 1 ? 'desktop' : 'desktops'} ·{' '}
              {movingWindow ? `pick target desktop for ${movingWindow.label}` : 'select a desktop or window'}
            </span>
          </div>
          <div className="nx-overview-actions">
            <Button
              variant="action"
              onClick={() => setStatus(store.createPage(`Desktop ${pages.length + 1}`))}
            >
              + new desktop
            </Button>
            <Button onClick={onClose}>
              close <Kbd>Esc</Kbd>
            </Button>
          </div>
        </header>

        {status && <p className="nx-overview-status">{status}</p>}

        <div className="nx-overview-grid">
          {pages.map((page, idx) => {
            const pState = state.pages[page.id]
            const live = (pState?.instances ?? []).filter((it) => !it.exiting)
            const active = page.id === state.activePageId
            const canMoveHere = movingWindow && movingWindow.fromPageId !== page.id
            const isEditing = editingId === page.id

            return (
              <section
                key={page.id}
                className="nx-overview-card"
                data-active={active || undefined}
                data-target={canMoveHere || undefined}
              >
                <div className="nx-overview-card-head">
                  {isEditing ? (
                    <Input
                      value={draftName}
                      autoFocus
                      aria-label={`rename ${page.name}`}
                      onChange={(e) => setDraftName(e.target.value)}
                      onBlur={() => commitRename(page.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          commitRename(page.id)
                        } else if (e.key === 'Escape') {
                          setEditingId(null)
                        }
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="nx-overview-name"
                      onClick={() => {
                        store.switchPage(page.id)
                        onClose()
                      }}
                    >
                      <span className="nx-overview-num">{idx + 1}</span>
                      <span>{page.name}</span>
                      {active && <span className="nx-overview-here">active</span>}
                    </button>
                  )}

                  <div className="nx-overview-card-tools">
                    <button
                      type="button"
                      className="nx-overview-mini"
                      aria-label={`rename ${page.name}`}
                      onClick={() => {
                        setEditingId(page.id)
                        setDraftName(page.name)
                      }}
                    >
                      edit
                    </button>
                    {pages.length > 1 && (
                      <button
                        type="button"
                        className="nx-overview-mini"
                        aria-label={`close ${page.name}`}
                        onClick={() => setStatus(store.removePage(page.id, live.length > 0))}
                      >
                        x
                      </button>
                    )}
                  </div>
                </div>

                {canMoveHere ? (
                  <button
                    type="button"
                    className="nx-overview-drop"
                    onClick={() => {
                      if (state.activePageId !== movingWindow.fromPageId) {
                        store.switchPage(movingWindow.fromPageId)
                      }
                      const reply = store.moveWindowToPage(movingWindow.id, page.id)
                      setStatus(reply)
                      setMovingWindow(null)
                    }}
                  >
                    move {movingWindow.label} here →
                  </button>
                ) : live.length === 0 ? (
                  <button
                    type="button"
                    className="nx-overview-empty"
                    onClick={() => {
                      store.switchPage(page.id)
                      onClose()
                    }}
                  >
                    empty desktop — click to switch
                  </button>
                ) : (
                  <ul className="nx-overview-apps">
                    {live.map((inst) => {
                      const app = getApp(inst.appId)
                      return (
                        <li key={inst.id} className="nx-overview-app">
                          <button
                            type="button"
                            className="nx-overview-app-btn"
                            onClick={() => {
                              store.switchPage(page.id)
                              store.focus(inst.id)
                              onClose()
                            }}
                          >
                            <span className="nx-overview-glyph">{app.glyph}</span>
                            <span>{app.label}</span>
                            <span className="nx-overview-meta">
                              {inst.size}
                              {inst.mode !== 'widget' ? ` · ${inst.mode}` : ''}
                            </span>
                          </button>
                          {pages.length > 1 && (
                            <button
                              type="button"
                              className="nx-overview-mini"
                              aria-label={`move ${app.label} to another desktop`}
                              onClick={() =>
                                setMovingWindow({ id: inst.id, label: app.label, fromPageId: page.id })
                              }
                            >
                              →
                            </button>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
