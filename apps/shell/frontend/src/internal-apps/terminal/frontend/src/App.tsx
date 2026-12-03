import { useContext, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import type { AppProps } from '@/apps/types'
import { isAppId, APP_IDS } from '@/apps/registry'
import { COLS, ROWS, gridDensity, sizeDims, subscribeGridDensity } from '@/wm/layout'
import { DesktopContext } from '@/wm/desktopStore'
import { useAgent } from '@/shell/agent/agentStore'
import { engineBaseUrl } from '@/shell/engineConfig'
import './terminal.css'

const PROMPT = 'nexus$'

interface StatusLine {
  label: string
  value: string
}

interface TermLine {
  id: string
  kind: 'cmd' | 'out' | 'err'
  text: string
}

const HELP_TEXT = [
  'available commands:',
  '  help              show this list',
  '  status            live engine, agent & grid status',
  '  apps              list all registered apps',
  '  open <app>        open an app on the desk',
  '  close <app>       close an open app',
  '  tidy              pack open widgets on grid',
  '  ls [dir]          list workspace files',
  '  cat <path>        read a workspace file',
  '  tools             list registered tools & policies',
  '  memory [query]    search M2-M5 memory records',
  '  weather [city]    fetch weather report',
  '  events            show recent engine events',
  '  date | whoami     runtime date / local operator',
  '  clear             clear console transcript',
].join('\n')

export function TerminalApp({ size, mode }: AppProps) {
  const { state } = useAgent()
  const desktop = useContext(DesktopContext)
  useSyncExternalStore(subscribeGridDensity, gridDensity)

  const [lines, setLines] = useState<TermLine[]>([])
  const [history, setHistory] = useState<string[]>([])
  const [histIdx, setHistIdx] = useState(-1)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const full = mode === 'fullscreen'
  const status: StatusLine[] = [
    { label: 'engine', value: state.online ? 'online' : 'offline (local)' },
    { label: 'agent', value: state.status },
    { label: 'grid', value: `${COLS}x${ROWS}` },
    { label: 'session', value: 'connected' },
  ]
  const { h } = sizeDims(size)
  const statusLines: StatusLine[] = h === 1 && !full ? status.slice(0, 2) : status

  const push = (kind: TermLine['kind'], text: string) => {
    setLines((prev) => [...prev.slice(-120), { id: `${Date.now()}-${Math.random()}`, kind, text }])
  }

  const runCmd = async (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return
    push('cmd', `${PROMPT} ${trimmed}`)
    setHistory((prev) => [trimmed, ...prev.slice(0, 39)])
    setHistIdx(-1)

    const [cmd, ...rest] = trimmed.split(/\s+/)
    const arg = rest.join(' ')
    const lower = cmd.toLowerCase()

    if (lower === 'clear') {
      setLines([])
      return
    }
    if (lower === 'help' || lower === '?') {
      push('out', HELP_TEXT)
      return
    }
    if (lower === 'date') {
      push('out', new Date().toString())
      return
    }
    if (lower === 'whoami') {
      push('out', 'local@nexus-os')
      return
    }
    if (lower === 'apps') {
      push('out', APP_IDS.join('  '))
      return
    }
    if (lower === 'events') {
      if (state.eventLog.length === 0) {
        push('out', 'no engine events recorded yet.')
      } else {
        push('out', state.eventLog.slice(0, 12).map((e) => `${e.ts} [${e.type}] ${e.summary}`).join('\n'))
      }
      return
    }
    if (lower === 'tidy') {
      if (!desktop) {
        push('err', 'x desktop store unavailable')
        return
      }
      push('out', desktop.tidy())
      return
    }
    if (lower === 'open') {
      if (!arg) return push('err', 'x usage: open <app>')
      if (!isAppId(arg)) return push('err', `x unknown app: ${arg}`)
      if (!desktop) return push('err', 'x desktop store unavailable')
      push('out', desktop.open(arg))
      return
    }
    if (lower === 'close') {
      if (!arg) return push('err', 'x usage: close <app>')
      if (!isAppId(arg)) return push('err', `x unknown app: ${arg}`)
      if (!desktop) return push('err', 'x desktop store unavailable')
      push('out', desktop.close(arg))
      return
    }

    setBusy(true)
    try {
      const base = engineBaseUrl()
      if (lower === 'status') {
        const res = await fetch(`${base}/api/v1/system/diagnostics`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { cpu: number; mem: number; platform: string; arch: string; uptimeSeconds: number }
        push('out', `engine: ${state.online ? 'online' : 'offline'} | cpu: ${d.cpu}% | mem: ${d.mem}% | ${d.platform}/${d.arch} | up ${d.uptimeSeconds}s`)
      } else if (lower === 'ls') {
        const res = await fetch(`${base}/api/v1/files${arg ? `?dir=${encodeURIComponent(arg)}` : ''}`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { entries: Array<{ name: string; kind: string; size: number }> }
        push('out', d.entries.map((e) => (e.kind === 'dir' ? `${e.name}/` : `${e.name} (${e.size} B)`)).join('\n') || '(empty)')
      } else if (lower === 'cat') {
        if (!arg) return push('err', 'x usage: cat <path>')
        const res = await fetch(`${base}/api/v1/files/content?path=${encodeURIComponent(arg)}`)
        if (!res.ok) throw new Error(`file not found: ${arg}`)
        const d = (await res.json()) as { content: string }
        push('out', d.content.slice(0, 2000))
      } else if (lower === 'tools') {
        const res = await fetch(`${base}/api/v1/tools`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { tools: Array<{ tool_id: string; scope: string; policy: string }> }
        push('out', d.tools.map((t) => `${t.tool_id.padEnd(24, ' ')} ${t.scope.padEnd(8, ' ')} ${t.policy}`).join('\n'))
      } else if (lower === 'memory') {
        const res = await fetch(`${base}/api/v1/memory/search?q=${encodeURIComponent(arg)}&limit=8`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { items: Array<{ tier: string; title: string; pinned: boolean }> }
        push('out', d.items.map((m) => `[${m.tier}]${m.pinned ? '*' : ' '} ${m.title}`).join('\n') || 'no memory matches')
      } else if (lower === 'weather') {
        const res = await fetch(`${base}/api/v1/weather${arg ? `?location=${encodeURIComponent(arg)}` : ''}`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { weather: { resolved_name: string; temperature_c: number; condition: string; wind_kph: number } }
        const w = d.weather
        push('out', `${w.resolved_name}: ${w.temperature_c}°C, ${w.condition}, wind ${w.wind_kph} km/h`)
      } else {
        push('err', `x unknown command: ${cmd} (type 'help')`)
      }
    } catch (err) {
      push('err', `x ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const current = input
      setInput('')
      void runCmd(current)
    } else if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault()
      const next = Math.min(history.length - 1, histIdx + 1)
      setHistIdx(next)
      setInput(history[next] ?? '')
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (histIdx <= 0) {
        setHistIdx(-1)
        setInput('')
      } else {
        const next = histIdx - 1
        setHistIdx(next)
        setInput(history[next] ?? '')
      }
    }
  }

  return (
    <div className="w-term" aria-label="Terminal" data-view={full ? 'full' : undefined} onClick={() => inputRef.current?.focus()}>
      <pre className="w-mono w-term-out">
        {statusLines.map((line) => (
          <span key={line.label}>
            <span className="w-term-key">{line.label.padEnd(8, ' ')}</span>
            {line.value}
            {'\n'}
          </span>
        ))}
        {lines.map((line) => (
          <span key={line.id} className={line.kind === 'cmd' ? 'w-term-cmd' : line.kind === 'err' ? 'w-term-err' : 'w-term-reply'}>
            {line.text}
            {'\n'}
          </span>
        ))}
      </pre>
      <div className="w-term-input-row">
        <span className="w-term-prompt">{PROMPT}</span>
        <input
          ref={inputRef}
          type="text"
          className="w-term-input"
          aria-label="terminal command"
          placeholder={busy ? 'running…' : "type 'help'…"}
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
    </div>
  )
}
