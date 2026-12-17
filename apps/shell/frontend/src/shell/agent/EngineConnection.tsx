import { presentInWidget } from '@/apps/mediaInbox'
import { searchPageFromResponse } from '@/internal-apps/search-results/agentResponse'
import { useTheme } from '@/theme'
import type { WidgetPayload } from '@/types/agentEvents'
import { useEffect, type RefObject } from 'react'
import { useDesktop } from '@/wm/desktopStore'
import { emitDataChanged, emitMediaCommand, emitTimerCommand, type ShellDataDomain } from '../events/bus'
import { useAgent } from './agentStore'
import { createEngineClient, type EngineClient } from './engineClient'
import { engineSessionId } from './engineSession'
import { applyDesktopCommand, desktopSnapshot } from './liveDesktop'

const ALL_DOMAINS: ShellDataDomain[] = [
  'memory',
  'calendar',
  'files',
  'notifications',
  'devices',
  'mail',
  'tools',
]

function notifyAffectedDomains(appId: string | null): void {
  if (appId === 'calendar') emitDataChanged('calendar')
  if (appId === 'notifications') emitDataChanged('notifications')
  if (appId === 'memory') emitDataChanged('memory')
  if (appId === 'devices') emitDataChanged('devices')
  if (appId === 'mail') emitDataChanged('mail')
  if (appId === 'files') emitDataChanged('files')
  if (appId === 'tools') emitDataChanged('tools')
}

export function EngineConnection({ handle }: { handle: RefObject<EngineClient | null> }) {
  const { store: agent } = useAgent()
  const { store: desktop } = useDesktop()
  const { theme, setTheme } = useTheme()

  useEffect(() => {
    const engine = createEngineClient({
      sessionId: engineSessionId(),
      onConnectionChange: (connected) => {
        agent.setOnline(connected)
        agent.pushEvent('ws.connection', connected ? 'engine online' : 'engine disconnected')
      },
      onUiCommand: (command) => {
        agent.pushEvent('ui.command', `${command.action}${command.app_id ? ` ${command.app_id}` : ''}`)
        notifyAffectedDomains(command.app_id)
        return applyDesktopCommand(desktop, command, {
          setAnchor: agent.setAnchor,
          setTheme,
          getTheme: () => theme,
          onMediaCommand: emitMediaCommand,
          onTimerCommand: emitTimerCommand,
        })
      },
      onEvent(event) {
        switch (event.type) {
          case 'agent.state':
            agent.engineState(event.data.state)
            break
          case 'run.response': {
            agent.setPendingInterrupt(null)
            agent.pushEvent('run.response', event.data.speech.slice(0, 80))
            const media = event.data.widgets.find(
              (widget): widget is Extract<WidgetPayload, { kind: 'video' | 'image' | 'article' }> =>
                widget.kind === 'video' || widget.kind === 'image' || widget.kind === 'article',
            )
            if (media) {
              presentInWidget(media, desktop, 'browser')
            }
            if (event.data.widgets.some(widget => widget.kind === 'search')) {
              const page = searchPageFromResponse(event.data)
              desktop.startBrowserSearch(page.query, page)
            }
            for (const domain of ALL_DOMAINS) {
              emitDataChanged(domain)
            }
            agent.say(event.data.speech)
            break
          }
          case 'run.error':
            agent.setPendingInterrupt(null)
            agent.pushEvent('run.error', event.data.error.message)
            agent.say({ text: event.data.error.message, error: true })
            break
          case 'run.completed':
            agent.setPendingInterrupt(null)
            agent.pushEvent('run.completed', event.data.status)
            break
          case 'run.interrupt': {
            if (!event.run_id) break
            agent.pushEvent('run.interrupt', event.data.message)
            agent.setPendingInterrupt({ runId: event.run_id, interrupt: event.data })
            break
          }
          case 'agent.updated':
            agent.pushEvent('agent.updated', `${event.data.role}: ${event.data.status}`)
            break
        }
      },
    })
    handle.current = engine
    agent.setInterruptHandler(async (runId, answer) => {
      if (answer === 'cancel') {
        await engine.cancel(runId)
      } else {
        await engine.resume(runId, answer)
      }
    })
    const publish = () => engine.pushWmState(desktopSnapshot(desktop))
    publish()
    const unsubscribe = desktop.subscribe(publish)
    engine.connect()
    return () => {
      unsubscribe()
      agent.setInterruptHandler(null)
      agent.setPendingInterrupt(null)
      handle.current = null
      engine.close()
    }
  }, [agent, desktop, handle, setTheme, theme])
  return null
}
