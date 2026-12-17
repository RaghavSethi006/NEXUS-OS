import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ThemeProvider, useReducedMotion, useTheme } from '@/theme'
import { defaultRosterSource } from '@/internal-apps/agents-manager/frontend/src/roster'
import { DesktopProvider, useDesktop } from '@/wm/desktopStore'
import { AgentProvider, useAgent, type AgentRun } from './agent/agentStore'
import { anchorPoint } from './agent/anchors'
import { EngineConnection } from './agent/EngineConnection'
import type { EngineClient } from './agent/engineClient'
import { RosterSourceProvider } from './agent/rosterContext'
import { subscribeRosterAggregate, type RosterAggregate, type RosterDressing } from './events/bus'
import { runCommand } from './agent/runCommand'
import { engineBaseUrl } from './engineConfig'
import { createSpeechSink, SpeechSinkProvider } from './voice/speechSink'
import { AgentAvatar, AVATAR_SIZE } from './avatar/AgentAvatar'
import { Dock } from './chrome/Dock'
import { FullscreenHost } from './chrome/FullscreenHost'
import { MenuBar } from './chrome/MenuBar'
import { usePushToTalk } from './chrome/MicButton'
import { OverviewModal } from './chrome/OverviewModal'
import { ScratchpadModal } from './chrome/ScratchpadModal'
import { LockScreen } from './chrome/LockScreen'
import { Spotlight } from './chrome/Spotlight'
import { DotField, type Soul } from './DotField'
import { InstanceHost } from './InstanceHost'
import { createVoiceStore, VoiceProvider } from './voice/voiceStore'
import { WidgetGrid } from './WidgetGrid'
import { comboEqual, createKeybindings, subscribeKeybindings, type KeybindingContext } from '@/keybindings'
import { subscribeGestureAction } from '@/vision'

/** The whole screen. Providers first, then the layers back to front. */
export function Desktop() {
  return (
    <ThemeProvider>
      <DesktopProvider>
        <AgentLayer />
      </DesktopProvider>
    </ThemeProvider>
  )
}

/** Connects the agent to the desktop and theme, and owns the dock summon signal. */
function AgentLayer() {
  const { theme, setTheme } = useTheme()
  const { store: desktop } = useDesktop()
  const [dockSummon, setDockSummon] = useState(0)

  // One roster for the whole shell: the orb reads its aggregate and the widget
  // reads its rows, so there is no second socket behind a minimized window.
  const roster = useMemo(() => defaultRosterSource(), [])
  const [aggregate, setAggregate] = useState<RosterAggregate | null>(null)
  useEffect(() => subscribeRosterAggregate(setAggregate), [])
  useEffect(() => roster.start(), [roster])

  // Replies are spoken through the engine's /voice/tts (#36); same endpoint as every other client.
  const sink = useMemo(() => createSpeechSink({ baseUrl: engineBaseUrl() }), [])

  const engine = useRef<EngineClient | null>(null)
  const run: AgentRun = (text, agent, source) => {
    if (engine.current?.isConnected()) {
      return engine.current.startRun(text, source).then(() => undefined)
    }
    return runCommand(text, {
      desktop,
      theme,
      setTheme,
      moveAvatar: agent.setAnchor,
      showDock: () => setDockSummon((n) => n + 1),
    })
  }

  return (
    <SpeechSinkProvider sink={sink}>
      <AgentProvider run={run} sink={sink}>
        <EngineConnection handle={engine} />
        <RosterSourceProvider source={roster}>
          <DesktopScreen
            sink={sink}
            dockSummon={dockSummon}
            summonDock={() => setDockSummon((n) => n + 1)}
            dressing={aggregate?.dressing ?? 'quiet'}
          />
        </RosterSourceProvider>
      </AgentProvider>
    </SpeechSinkProvider>
  )
}

interface SpotlightState {
  open: boolean
  origin: HTMLElement | null
  /** Set when Spotlight is the voice preview: the transcript to review. */
  voice?: { text: string; id: number }
}

interface DesktopScreenProps {
  sink: ReturnType<typeof createSpeechSink>
  dockSummon: number
  summonDock: () => void
  dressing: RosterDressing
}

function DesktopScreen({ sink, dockSummon, summonDock, dressing }: DesktopScreenProps) {
  const { theme, setTheme, effectiveTintForPage, setMotion } = useTheme()
  const { state: desk, store: desktop } = useDesktop()
  const { state: agentState, store: agent } = useAgent()
  const reduced = useReducedMotion()
  const [spot, setSpot] = useState<SpotlightState>({ open: false, origin: null })
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [scratchpadOpen, setScratchpadOpen] = useState(false)
  const [locked, setLocked] = useState(false)
  const activeTint = effectiveTintForPage(desk.activePageId)

  useEffect(() => {
    if (activeTint === 'default') delete document.documentElement.dataset.tint
    else document.documentElement.dataset.tint = activeTint
  }, [activeTint])

  // The avatar feeds the dot field: its rest spot is where the OS's soul sits.
  const soul = useMemo<Soul>(() => {
    const at = anchorPoint(agentState.anchor, AVATAR_SIZE)
    return { x: at.x + AVATAR_SIZE / 2, y: at.y + AVATAR_SIZE / 2, status: agentState.status }
  }, [agentState.anchor, agentState.status])

  const openSpotlight = useCallback((origin?: HTMLElement | null) => {
    setSpot({ open: true, origin: origin ?? document.querySelector<HTMLElement>('[data-spotlight-origin]') })
  }, [])

  // Voice input: a final transcript opens Spotlight as its preview (Enter sends, Esc cancels).
  const previewId = useRef(0)
  const [voice] = useState(() =>
    createVoiceStore({
      submit: (text) => agent.ask(text, 'voice'),
      onTranscript: (text) =>
        setSpot({
          open: true,
          origin: document.querySelector<HTMLElement>('[data-mic-origin]'),
          voice: { text, id: ++previewId.current },
        }),
      onListeningChange: (listening) => (listening ? agent.listen() : agent.stopListening()),
      beforeListen: () => sink.stop(),
    }),
  )
  usePushToTalk(voice, !spot.open)

  const closeSpotlight = useCallback(() => {
    // Closing the voice preview without sending is Esc-to-cancel.
    if (voice.getState().phase === 'preview') voice.cancel()
    setSpot((s) => ({ ...s, open: false }))
  }, [voice])
  // #56: a dressed orb points at the roster. First click opens/focuses it;
  // later clicks toggle the documented fullscreen view, returning to its cell.
  const openRoster = useCallback(() => {
    const roster = desk.instances.find((i) => i.appId === 'agents')
    if (!roster) return desktop.open('agents')
    if (roster.mode === 'fullscreen') return desktop.exitFullscreen()
    return desktop.fullscreen('agents')
  }, [desk.instances, desktop])

  const toggleOverview = useCallback(() => setOverviewOpen((v) => !v), [])
  const toggleScratchpad = useCallback(() => setScratchpadOpen((v) => !v), [])
  const lockScreen = useCallback(() => {
    setOverviewOpen(false)
    setScratchpadOpen(false)
    setLocked(true)
  }, [])
  const toggleReducedMotion = useCallback(() => {
    setMotion(reduced ? 'full' : 'reduced')
    agent.say(reduced ? 'full motion restored.' : 'reduced motion enabled.')
  }, [reduced, setMotion, agent])

  useEffect(() => {
    return subscribeGestureAction((_gesture, action) => {
      if (action === 'next_desktop') agent.say(desktop.nextPage())
      else if (action === 'prev_desktop') agent.say(desktop.prevPage())
      else if (action === 'open_spotlight') openSpotlight()
      else if (action === 'tidy_desk') agent.say(desktop.tidy())
      else if (action === 'show_overview') toggleOverview()
    })
  }, [desktop, agent, openSpotlight, toggleOverview])

  // Desktop-wide keys. Mod+key chords are dispatched to the keybinding registry
  // (tiling, focus, workspaces, system); spotlight `/`, Escape-to-exit-fullscreen
  // and the ⌘K toggle are handled here. Layers that handle a key themselves
  // (Spotlight, the dock, the avatar picker) stop it before it reaches here.
  useEffect(() => {
    const kb = createKeybindings()
    const unsubscribe = subscribeKeybindings(() => kb.reload())
    const onKey = (e: KeyboardEvent) => {
      if (locked) return
      const mod = e.metaKey || e.ctrlKey
      const combo = kb.comboFromEvent(e)

      // Custom or default spotlight chord toggles spotlight even while open.
      if (combo && comboEqual(combo, kb.comboFor('spotlight'))) {
        e.preventDefault()
        setOverviewOpen(false)
        setScratchpadOpen(false)
        if (spot.open) closeSpotlight()
        else openSpotlight()
        return
      }

      // While spotlight is open, only Escape and Spotlight chord close it.
      if (spot.open) {
        if (e.key === 'Escape') {
          e.preventDefault()
          closeSpotlight()
        }
        return
      }

      const ctx: KeybindingContext = {
        desktop,
        say: (reply) => agent.say(reply),
        openSpotlight,
        closeSpotlight,
        summonDock,
        toggleOverview,
        toggleReducedMotion,
        toggleScratchpad,
        lockScreen,
        spotOpen: spot.open,
      }
      if (kb.dispatch(e, ctx)) return

      if (e.key === '/' && !mod && !isTyping(e.target) && !overviewOpen && !scratchpadOpen) {
        e.preventDefault()
        openSpotlight()
        return
      }
      if (e.key === 'Escape' && !overviewOpen && !scratchpadOpen && desk.instances.some((i) => i.mode === 'fullscreen' && !i.exiting)) {
        e.preventDefault()
        desktop.exitFullscreen()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      unsubscribe()
      window.removeEventListener('keydown', onKey)
    }
  }, [locked, spot.open, overviewOpen, scratchpadOpen, desk, desktop, agent, openSpotlight, closeSpotlight, summonDock, toggleOverview, toggleReducedMotion, toggleScratchpad, lockScreen])

  return (
    <VoiceProvider store={voice}>
      <div
        className="nx-desktop"
        data-reduced={reduced || undefined}
        data-focus={agentState.anchor === 'center' || undefined}
        data-avatar={agentState.anchor}
      >
        <DotField theme={theme} tint={activeTint} reduced={reduced} soul={soul} dressing={dressing} />
        <MenuBar
          onAsk={openSpotlight}
          onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          overviewOpen={overviewOpen}
          onToggleOverview={toggleOverview}
          onOpenScratchpad={toggleScratchpad}
          onLockScreen={lockScreen}
        />
        <main className="nx-stage" inert={spot.open || overviewOpen || scratchpadOpen || locked || undefined}>
          <WidgetGrid />
        </main>
        <FullscreenHost />
        <InstanceHost />
        <AgentAvatar onOpen={openSpotlight} onRoster={openRoster} dressing={dressing} />
        <Dock suppressed={spot.open || overviewOpen || scratchpadOpen || locked} summon={dockSummon} onApps={openSpotlight} />
        <OverviewModal open={overviewOpen} onClose={() => setOverviewOpen(false)} />
        <ScratchpadModal open={scratchpadOpen} onClose={() => setScratchpadOpen(false)} />
        <Spotlight
          open={spot.open}
          origin={spot.origin}
          onClose={closeSpotlight}
          voice={spot.voice}
          onVoiceSubmit={(text) => void voice.submit(text)}
        />
        <LockScreen locked={locked} onUnlock={() => setLocked(false)} />
      </div>
    </VoiceProvider>
  )
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
  )
}
