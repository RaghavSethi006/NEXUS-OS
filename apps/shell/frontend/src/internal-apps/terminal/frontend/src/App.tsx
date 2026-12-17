import { useContext, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import type { AppProps } from '@/apps/types'
import { isAppId, APP_IDS } from '@/apps/registry'
import { COLS, ROWS, gridDensity, sizeDims, subscribeGridDensity } from '@/wm/layout'
import { DesktopContext } from '@/wm/desktopStore'
import { useAgent } from '@/shell/agent/agentStore'
import { engineBaseUrl } from '@/shell/engineConfig'
import { emitDataChanged } from '@/shell/events/bus'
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
  '  help                  show this list',
  '  status                live engine, agent & grid status',
  '  apps                  list all registered apps',
  '  open <app>            open an app on the desk',
  '  close <app>           close an open app',
  '  tidy                  pack open widgets on grid',
  '  pages                 list virtual desktops',
  '  switch <n|name>       switch active virtual desktop',
  '  ls [dir]              list workspace files',
  '  cat <path>            read a workspace file',
  '  mkdir <dir>           create a workspace directory',
  '  rm <path>             delete a workspace file or folder',
  '  tools                 list registered tools & policies',
  '  memory [query]        search M2-M5 memory records',
  '  reminders             list due reminders',
  '  remind <title>        create a reminder for today',
  '  agenda                show upcoming calendar events',
  '  mail                  list inbox & recent messages',
  '  devices               list smart home devices',
  '  scene <focus|night|away> apply a device scene',
  '  proactive             run proactive engine scan',
  '  weather [city]        fetch weather report',
  '  events                show recent engine events',
  '  date | whoami         runtime date / local operator',
  '  clear                 clear console transcript',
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
    if (lower === 'pages') {
      if (!desktop) return push('err', 'x desktop store unavailable')
      const active = desktop.getState().activePageId
      const pages = desktop.getPages()
      push(
        'out',
        pages.map((p, i) => `${p.id === active ? '*' : ' '} ${i + 1}. ${p.name} (${p.id})`).join('\n'),
      )
      return
    }
    if (lower === 'switch') {
      if (!desktop) return push('err', 'x desktop store unavailable')
      if (!arg) return push('err', 'x usage: switch <pageNumber|name>')
      const num = Number(arg)
      if (Number.isInteger(num) && num >= 1) {
        push('out', desktop.goToPage(num))
        return
      }
      const match = desktop.getPages().find((p) => p.name.toLowerCase() === arg.toLowerCase() || p.id === arg)
      if (!match) return push('err', `x desktop "${arg}" not found`)
      push('out', desktop.switchPage(match.id))
      return
    }

    setBusy(true)
    try {
      const base = engineBaseUrl().replace(/\/$/, '')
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
      } else if (lower === 'mkdir') {
        if (!arg) return push('err', 'x usage: mkdir <dir>')
        const res = await fetch(`${base}/api/v1/files/mkdir`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: arg }),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        emitDataChanged('files')
        push('out', `created directory ${arg}`)
      } else if (lower === 'rm') {
        if (!arg) return push('err', 'x usage: rm <path>')
        const res = await fetch(`${base}/api/v1/files?path=${encodeURIComponent(arg)}`, { method: 'DELETE' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        emitDataChanged('files')
        push('out', `deleted ${arg}`)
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
      } else if (lower === 'reminders') {
        const res = await fetch(`${base}/api/v1/reminders`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { reminders: Array<{ title: string; due_at: string; completed: boolean }> }
        push('out', d.reminders.map((r) => `${r.completed ? '[x]' : '[ ]'} ${r.title} (${r.due_at})`).join('\n') || 'no reminders')
      } else if (lower === 'remind') {
        if (!arg) return push('err', 'x usage: remind <title>')
        const today = new Date().toISOString().slice(0, 10)
        const res = await fetch(`${base}/api/v1/reminders`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: arg, due_at: `${today}T09:00` }),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        emitDataChanged('calendar')
        emitDataChanged('notifications')
        push('out', `reminder added: ${arg}`)
      } else if (lower === 'agenda') {
        const res = await fetch(`${base}/api/v1/events`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { events: Array<{ title: string; date: string; start_time?: string }> }
        push('out', d.events.map((e) => `${e.date} ${e.start_time ?? ''}  ${e.title}`).join('\n') || 'no scheduled events')
      } else if (lower === 'mail') {
        const res = await fetch(`${base}/api/v1/mail?folder=all`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { messages: Array<{ folder: string; from: string; subject: string; read: boolean }> }
        push('out', d.messages.slice(0, 8).map((m) => `[${m.folder}]${m.read ? ' ' : '*'} ${m.from}: ${m.subject}`).join('\n') || 'mailbox empty')
      } else if (lower === 'devices') {
        const res = await fetch(`${base}/api/v1/devices`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { devices: Array<{ name: string; room: string; power: boolean; status_label: string }> }
        push('out', d.devices.map((dev) => `${dev.power ? 'ON ' : 'OFF'} ${dev.name.padEnd(20, ' ')} (${dev.room}) ${dev.status_label}`).join('\n') || 'no devices')
      } else if (lower === 'scene') {
        if (!arg || !['focus', 'night', 'away'].includes(arg.toLowerCase())) {
          return push('err', 'x usage: scene <focus|night|away>')
        }
        const res = await fetch(`${base}/api/v1/devices/scenes/${arg.toLowerCase()}`, { method: 'POST' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        emitDataChanged('devices')
        push('out', `applied device scene: ${arg.toLowerCase()}`)
      } else if (lower === 'proactive') {
        const res = await fetch(`${base}/api/v1/proactive/check`, { method: 'POST' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const d = (await res.json()) as { created?: Array<{ title: string }> }
        emitDataChanged('notifications')
        push('out', d.created?.length ? `created ${d.created.length} alert(s): ${d.created.map((c) => c.title).join(', ')}` : 'proactive scan clean — no new alerts')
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
