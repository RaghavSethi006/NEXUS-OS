import {
  useDesktopCommands,
  useDesktopInstances,
  useDesktopTemplatesRules,
  type DesktopCommands,
} from '@/ui'
import { getApp, type AppId } from '@/apps/registry'
import type { AppMode, AppProps } from '@/apps/types'
import { sizeDims, type Size } from '@/wm/layout'
import './wm.css'

// The window manager widget: the desk, as a list. Every row is one open app with
// its controls — pin, float, resize, fullscreen, minimize, close — driven through
// the same store commands the agent uses, via the UI seam.

export function WmApp({ size, mode }: AppProps) {
  const commands = useDesktopCommands()
  const instances = useDesktopInstances()
  const { templates, applyTemplate } = useDesktopTemplatesRules()

  const { h } = sizeDims(size)
  // Fullscreen or multi-row layouts get the roomy layout.
  const roomy = h >= 2 || mode === 'fullscreen'

  if (instances.length === 0) {
    return (
      <div className="w-wm">
        <p className="w-wm-empty">the desk is clear.</p>
        {roomy && (
          <div className="w-wm-foot">
            <button type="button" className="w-wm-verb" disabled={!commands.canUndo()} onClick={() => commands.undo()}>
              undo
            </button>
            <button type="button" className="w-wm-verb" disabled={!commands.canRedo()} onClick={() => commands.redo()}>
              redo
            </button>
            <button type="button" className="w-wm-verb" onClick={() => commands.openAllApps()}>
              open all
            </button>
            {templates.map((tpl) => (
              <button key={tpl.name} type="button" className="w-wm-verb" onClick={() => applyTemplate(tpl.name)}>
                {tpl.name.toLowerCase()}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="w-wm" data-view={mode === 'fullscreen' ? 'full' : undefined}>
      <ul className="w-wm-list">
        {instances.map((it) => (
          <Row
            key={it.id}
            id={it.appId}
            size={it.size}
            mode={it.mode}
            pinned={Boolean(it.pinned)}
            floating={it.mode === 'floating'}
            roomy={roomy}
            commands={commands}
          />
        ))}
      </ul>
      {roomy && (
        <div className="w-wm-foot">
          <button type="button" className="w-wm-verb" onClick={() => commands.tidy()}>
            tidy
          </button>
          <button type="button" className="w-wm-verb" onClick={() => commands.closeAll()}>
            clear desk
          </button>
          <button type="button" className="w-wm-verb" disabled={!commands.canUndo()} onClick={() => commands.undo()}>
            undo
          </button>
          <button type="button" className="w-wm-verb" disabled={!commands.canRedo()} onClick={() => commands.redo()}>
            redo
          </button>
          <button type="button" className="w-wm-verb" onClick={() => commands.openAllApps()}>
            open all
          </button>
          <span className="w-wm-templates">
            {templates.slice(0, 3).map((tpl) => (
              <button key={tpl.name} type="button" className="w-wm-verb" onClick={() => applyTemplate(tpl.name)}>
                {tpl.name.toLowerCase()}
              </button>
            ))}
          </span>
        </div>
      )}
    </div>
  )
}

interface RowProps {
  id: AppId
  size: Size
  mode: AppMode
  pinned: boolean
  floating: boolean
  roomy: boolean
  commands: DesktopCommands
}

function Row({ id, size, mode, pinned, floating, roomy, commands }: RowProps) {
  const app = getApp(id)
  return (
    <li className="w-wm-row">
      <span className="w-wm-glyph" aria-hidden="true">
        {app.glyph}
      </span>
      <span className="w-wm-label">{app.label}</span>
      {roomy && <span className="w-wm-size">{size}</span>}
      {mode !== 'widget' && <span className="w-wm-mode">{mode}</span>}
      {pinned && <span className="w-wm-mode">pinned</span>}
      <span className="w-wm-controls">
        <button
          type="button"
          className="w-wm-ctl"
          data-active={pinned || undefined}
          aria-label={`pin ${app.label}`}
          title="Pin / Always on top"
          onClick={() => commands.togglePin(id)}
        >
          *
        </button>
        <button
          type="button"
          className="w-wm-ctl"
          data-active={floating || undefined}
          aria-label={`float ${app.label}`}
          title="Float / Tile"
          onClick={() => commands.toggleFloating(id)}
        >
          {floating ? '~' : '#'}
        </button>
        <button type="button" className="w-wm-ctl" aria-label={`make ${app.label} smaller`} onClick={() => commands.resize(id, 'down')}>
          −
        </button>
        <button type="button" className="w-wm-ctl" aria-label={`make ${app.label} bigger`} onClick={() => commands.resize(id, 'up')}>
          +
        </button>
        {app.fullscreen && (
          <button
            type="button"
            className="w-wm-ctl"
            aria-label={`${app.label} fullscreen`}
            onClick={() => (mode === 'fullscreen' ? commands.exitFullscreen() : commands.fullscreen(id))}
          >
            {mode === 'fullscreen' ? 'v' : '^'}
          </button>
        )}
        {mode === 'minimized' ? (
          <button type="button" className="w-wm-ctl" aria-label={`restore ${app.label}`} onClick={() => commands.restore(id)}>
            o
          </button>
        ) : (
          <button type="button" className="w-wm-ctl" aria-label={`minimize ${app.label}`} onClick={() => commands.minimize(id)}>
            _
          </button>
        )}
        <button type="button" className="w-wm-ctl" aria-label={`close ${app.label}`} onClick={() => commands.close(id)}>
          x
        </button>
      </span>
    </li>
  )
}
