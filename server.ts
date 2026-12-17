import http from 'node:http'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import express, { type Request, type Response } from 'express'
import { WebSocketServer, WebSocket } from 'ws'
import { EngineStore, type MemoryTier } from './server/store'
import { browsePage, getWeatherReport, searchWeb } from './server/retrieval'
import { planWithConfiguredModel, type PlannedIntent } from './server/nlu'
import { exportDocument, type ExportFormat } from './server/docExport'

const PORT = Number(process.env.PORT || 3000)
const HOST = '0.0.0.0'
const IS_PROD = process.env.NODE_ENV === 'production'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const WORKSPACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
const MAX_LAYOUT_BYTES = 256 * 1024

interface RunRecord {
  run_id: string
  session_id: string
  source: 'voice' | 'text' | 'ui'
  text: string
  status: 'received' | 'running' | 'awaiting_input' | 'paused' | 'completed' | 'failed' | 'cancelled'
  agent_state: 'idle' | 'listening' | 'thinking' | 'acting' | 'waiting' | 'speaking' | 'error'
  route: string | null
  request_ids: string[]
  response: { speech: string; widgets: Array<Record<string, unknown>> } | null
  interrupt: { kind: 'confirm' | 'clarify'; message: string; options: string[] } | null
  pending_plan?: PlannedIntent
  pending_tool?: string
  errors: Array<{ code: string; message: string; details: Record<string, unknown> }>
  created_at: string
  updated_at: string
}

interface AgentIdentityRecord {
  agent_id: string
  role: string
  label: string
  status: 'idle' | 'running' | 'waiting' | 'paused' | 'done' | 'error'
  since: string
  owner_run_id: string
  session_id: string
  last_activity: string
  updated_at: string
}

const PROVIDER_CATALOG = [
  {
    id: 'none',
    label: 'none (local NLU + deterministic)',
    protocol: 'none',
    kind: 'none',
    default_base_url: '',
    default_model: 'local-nlu',
    requires_api_key: false,
    suggested_models: [],
  },
  {
    id: 'ollama',
    label: 'ollama (local)',
    protocol: 'ollama',
    kind: 'local',
    default_base_url: 'http://127.0.0.1:11434',
    default_model: 'llama3.1:8b',
    requires_api_key: false,
    suggested_models: ['llama3.1:8b', 'qwen2.5-coder:7b', 'qwen2.5:7b', 'mistral:7b'],
  },
  {
    id: 'lmstudio',
    label: 'lm studio (local)',
    protocol: 'openai',
    kind: 'local',
    default_base_url: 'http://127.0.0.1:1234/v1',
    default_model: 'local-model',
    requires_api_key: false,
    suggested_models: [],
  },
  {
    id: 'llamacpp',
    label: 'llama.cpp server (local)',
    protocol: 'openai',
    kind: 'local',
    default_base_url: 'http://127.0.0.1:8080/v1',
    default_model: 'local-model',
    requires_api_key: false,
    suggested_models: [],
  },
  {
    id: 'vllm',
    label: 'vllm (local)',
    protocol: 'openai',
    kind: 'local',
    default_base_url: 'http://127.0.0.1:8001/v1',
    default_model: 'default',
    requires_api_key: false,
    suggested_models: [],
  },
  {
    id: 'openai',
    label: 'openai',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'https://api.openai.com/v1',
    default_model: 'gpt-4o-mini',
    requires_api_key: true,
    suggested_models: ['gpt-4o-mini', 'gpt-4o', 'o4-mini'],
  },
  {
    id: 'anthropic',
    label: 'anthropic (claude)',
    protocol: 'anthropic',
    kind: 'cloud',
    default_base_url: 'https://api.anthropic.com',
    default_model: 'claude-3-5-haiku-latest',
    requires_api_key: true,
    suggested_models: ['claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest'],
  },
  {
    id: 'gemini',
    label: 'google gemini',
    protocol: 'gemini',
    kind: 'cloud',
    default_base_url: 'https://generativelanguage.googleapis.com',
    default_model: 'gemini-4-hydrogen',
    requires_api_key: true,
    suggested_models: ['gemini-4-hydrogen', 'gemini-2.5-flash'],
  },
  {
    id: 'openrouter',
    label: 'openrouter',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'https://openrouter.ai/api/v1',
    default_model: 'openai/gpt-4o-mini',
    requires_api_key: true,
    suggested_models: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet', 'google/gemini-2.5-flash'],
  },
  {
    id: 'groq',
    label: 'groq',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'https://api.groq.com/openai/v1',
    default_model: 'llama-3.3-70b-versatile',
    requires_api_key: true,
    suggested_models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  },
  {
    id: 'deepseek',
    label: 'deepseek',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'https://api.deepseek.com/v1',
    default_model: 'deepseek-chat',
    requires_api_key: true,
    suggested_models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'mistral',
    label: 'mistral',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'https://api.mistral.ai/v1',
    default_model: 'mistral-small-latest',
    requires_api_key: true,
    suggested_models: ['mistral-small-latest', 'mistral-large-latest'],
  },
  {
    id: 'together',
    label: 'together ai',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'https://api.together.xyz/v1',
    default_model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    requires_api_key: true,
    suggested_models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
  },
  {
    id: 'xai',
    label: 'xai (grok)',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'https://api.x.ai/v1',
    default_model: 'grok-3-mini',
    requires_api_key: true,
    suggested_models: ['grok-3-mini', 'grok-3'],
  },
  {
    id: 'custom',
    label: 'custom openai-compatible',
    protocol: 'openai',
    kind: 'cloud',
    default_base_url: 'http://127.0.0.1:1234/v1',
    default_model: 'default',
    requires_api_key: false,
    suggested_models: [],
  },
]

function apiError(res: Response, status: number, code: string, message: string, details: Record<string, unknown> = {}) {
  return res.status(status).json({ error: { code, message, details } })
}

// Track CPU usage between diagnostic samples
let prevCpuSample = os.cpus().map((c) => ({ ...c.times }))
function sampleCpuUsagePercent(): number {
  const curr = os.cpus()
  let idleDiff = 0
  let totalDiff = 0
  curr.forEach((cpu, idx) => {
    const prev = prevCpuSample[idx] ?? cpu.times
    const pTotal = prev.user + prev.nice + prev.sys + prev.idle + prev.irq
    const cTotal = cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq
    idleDiff += Math.max(0, cpu.times.idle - prev.idle)
    totalDiff += Math.max(0, cTotal - pTotal)
  })
  prevCpuSample = curr.map((c) => ({ ...c.times }))
  if (totalDiff <= 0) {
    const load1 = os.loadavg()[0] || 0
    return Math.min(100, Math.round((load1 / Math.max(1, curr.length)) * 100))
  }
  return Math.max(0, Math.min(100, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)))
}

function resolveSafeFilePath(root: string, relPath: string): string {
  const base = path.resolve(root)
  const cleanRel = relPath.replace(/^\/+/, '').trim()
  const target = path.resolve(base, cleanRel)
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error('Path escapes approved workspace root')
  }
  return target
}

function mimeForFile(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  switch (ext) {
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.gif':
      return 'image/gif'
    case '.webp':
      return 'image/webp'
    case '.svg':
      return 'image/svg+xml'
    case '.mp4':
      return 'video/mp4'
    case '.webm':
      return 'video/webm'
    case '.mov':
      return 'video/quicktime'
    case '.wav':
      return 'audio/wav'
    case '.mp3':
      return 'audio/mpeg'
    case '.ogg':
      return 'audio/ogg'
    case '.m4a':
      return 'audio/mp4'
    case '.pdf':
      return 'application/pdf'
    case '.json':
      return 'application/json; charset=utf-8'
    case '.md':
      return 'text/markdown; charset=utf-8'
    case '.csv':
      return 'text/csv; charset=utf-8'
    case '.xml':
      return 'application/xml; charset=utf-8'
    case '.txt':
    case '.ts':
    case '.tsx':
    case '.js':
    case '.css':
    case '.html':
      return 'text/plain; charset=utf-8'
    default:
      return 'application/octet-stream'
  }
}

function listTree(root: string, currentRel = ''): Array<{ name: string; path: string; kind: 'dir' | 'file'; size: number; modified_at: string }> {
  const dirPath = resolveSafeFilePath(root, currentRel)
  if (!fs.existsSync(dirPath)) return []
  const entries = fs.readdirSync(dirPath, { withFileTypes: true })
  const items: Array<{ name: string; path: string; kind: 'dir' | 'file'; size: number; modified_at: string }> = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const rel = currentRel ? `${currentRel}/${entry.name}` : entry.name
    const full = path.join(dirPath, entry.name)
    const stat = fs.statSync(full)
    items.push({
      name: entry.name,
      path: rel,
      kind: entry.isDirectory() ? 'dir' : 'file',
      size: stat.size,
      modified_at: stat.mtime.toISOString(),
    })
  }
  return items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1))
}

async function startServer() {
  const store = new EngineStore()
  const app = express()
  app.use(express.json({ limit: '1mb' }))

  const server = http.createServer(app)
  const wss = new WebSocketServer({ noServer: true })

  // Session state
  const sessionSockets = new Map<string, Set<WebSocket>>()
  const sessionWmState = new Map<string, Record<string, unknown>>()
  const pendingUiAcks = new Map<string, { resolve: (ack: Record<string, unknown>) => void; timer: NodeJS.Timeout }>()
  const runs = new Map<string, RunRecord>()
  const roster = new Map<string, AgentIdentityRecord>()

  const publish = (sessionId: string, type: string, data: unknown, runId: string | null = null) => {
    const sockets = sessionSockets.get(sessionId)
    if (!sockets || sockets.size === 0) return
    const payload = JSON.stringify({
      type,
      session_id: sessionId,
      run_id: runId,
      ts: new Date().toISOString(),
      data,
    })
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload)
      }
    }
  }

  const upsertAgent = (record: AgentIdentityRecord) => {
    roster.set(record.agent_id, record)
    publish(record.session_id, 'agent.updated', {
      agent_id: record.agent_id,
      role: record.role,
      label: record.label,
      status: record.status,
      since: record.since,
      owner_run_id: record.owner_run_id,
      last_activity: record.last_activity,
      updated_at: record.updated_at,
    }, record.owner_run_id)
  }

  const dispatchUiCommand = (
    sessionId: string,
    runId: string,
    action: string,
    appId: string | null,
    data: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> => {
    const sockets = sessionSockets.get(sessionId)
    if (!sockets || sockets.size === 0) {
      return Promise.resolve({ ok: false, error: 'no desktop session connected' })
    }
    const commandId = `cmd_${crypto.randomUUID().slice(0, 8)}`
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingUiAcks.delete(commandId)
        resolve({ ok: false, error: 'ui.command timed out' })
      }, 4500)
      pendingUiAcks.set(commandId, { resolve, timer })
      publish(sessionId, 'ui.command', { command_id: commandId, action, app_id: appId, data }, runId)
    })
  }

  const completeRun = (run: RunRecord, speech: string, widgets: Array<Record<string, unknown>> = []) => {
    run.status = 'completed'
    run.agent_state = 'idle'
    run.interrupt = null
    run.response = { speech, widgets }
    run.updated_at = new Date().toISOString()

    const supId = `supervisor:${run.run_id}`
    const sup = roster.get(supId)
    if (sup) {
      upsertAgent({ ...sup, status: 'done', last_activity: speech.slice(0, 180) || 'completed', updated_at: run.updated_at })
    }
    for (const agent of roster.values()) {
      if (agent.owner_run_id === run.run_id && agent.role !== 'supervisor' && !['done', 'error'].includes(agent.status)) {
        upsertAgent({ ...agent, status: 'done', last_activity: 'completed', updated_at: run.updated_at })
      }
    }

    publish(run.session_id, 'run.response', run.response, run.run_id)
    if (speech) publish(run.session_id, 'agent.state', { state: 'speaking' }, run.run_id)
    publish(run.session_id, 'agent.state', { state: 'idle' }, run.run_id)
    publish(run.session_id, 'run.completed', { status: 'ok' }, run.run_id)
  }

  const failRun = (run: RunRecord, code: string, message: string) => {
    run.status = 'failed'
    run.agent_state = 'error'
    run.interrupt = null
    const err = { code, message, details: {} }
    run.errors.push(err)
    run.updated_at = new Date().toISOString()
    const sup = roster.get(`supervisor:${run.run_id}`)
    if (sup) {
      upsertAgent({ ...sup, status: 'error', last_activity: message.slice(0, 180), updated_at: run.updated_at })
    }
    publish(run.session_id, 'run.error', { error: err }, run.run_id)
    publish(run.session_id, 'agent.state', { state: 'error' }, run.run_id)
    publish(run.session_id, 'run.completed', { status: 'failed' }, run.run_id)
  }

  const executePlan = async (run: RunRecord, plan: PlannedIntent, bypassApproval = false) => {
    const now = new Date().toISOString()
    const supId = `supervisor:${run.run_id}`

    const maybeRequireApproval = (toolId: string, prompt: string): boolean => {
      if (bypassApproval) return false
      const tool = store.getState().tools.find((t) => t.tool_id === toolId)
      if (!tool) return false
      const policy = store.effectiveToolPolicy(tool)
      if (policy !== 'approval_required') return false
      run.status = 'awaiting_input'
      run.agent_state = 'waiting'
      run.pending_plan = plan
      run.pending_tool = toolId
      run.interrupt = { kind: 'confirm', message: prompt, options: ['yes', 'no'] }
      run.updated_at = new Date().toISOString()
      const sup = roster.get(supId)
      if (sup) upsertAgent({ ...sup, status: 'waiting', last_activity: prompt, updated_at: run.updated_at })
      publish(run.session_id, 'agent.state', { state: 'waiting' }, run.run_id)
      publish(run.session_id, 'run.interrupt', run.interrupt, run.run_id)
      return true
    }

    if (plan.intent === 'open_app' || plan.intent === 'close_app' || plan.intent === 'fullscreen_app' || plan.intent === 'minimize_app' || plan.intent === 'restore_app') {
      const actionMap: Record<string, string> = {
        open_app: 'open_app',
        close_app: 'close_app',
        fullscreen_app: 'fullscreen',
        minimize_app: 'minimize',
        restore_app: 'restore',
      }
      const action = actionMap[plan.intent]
      const toolId =
        plan.intent === 'close_app'
          ? 'close_application'
          : plan.intent === 'fullscreen_app'
            ? 'fullscreen_application'
            : 'open_application'
      const tool = store.getState().tools.find((t) => t.tool_id === toolId)
      if (tool && tool.require_approval && maybeRequireApproval(toolId, `Allow desktop ${action} on ${plan.app_id}?`)) {
        return
      }
      store.touchTool(toolId)
      publish(run.session_id, 'agent.state', { state: 'acting' }, run.run_id)
      const ack = await dispatchUiCommand(run.session_id, run.run_id, action, plan.app_id)
      if (ack.ok) {
        completeRun(run, `${action.replace('_', ' ')} ${plan.app_id}.`)
      } else {
        completeRun(run, String(ack.error || `Could not ${action} ${plan.app_id}.`))
      }
      return
    }

    if (plan.intent === 'tidy_desk') {
      store.touchTool('tidy_desktop')
      publish(run.session_id, 'agent.state', { state: 'acting' }, run.run_id)
      await dispatchUiCommand(run.session_id, run.run_id, 'tidy', null)
      completeRun(run, 'Tidied desktop grid.')
      return
    }

    if (plan.intent === 'open_all_apps') {
      store.touchTool('tidy_desktop')
      publish(run.session_id, 'agent.state', { state: 'acting' }, run.run_id)
      await dispatchUiCommand(run.session_id, run.run_id, 'open_all_apps', null)
      completeRun(run, 'Opened all 27 apps across Desktops 1, 2, and 3 (Main, Workspace, Agents & Lab).')
      return
    }

    if (
      plan.intent === 'toggle_floating' ||
      plan.intent === 'toggle_pin' ||
      plan.intent === 'grow_app' ||
      plan.intent === 'shrink_app' ||
      plan.intent === 'center_app' ||
      plan.intent === 'reset_size_app'
    ) {
      const uiMap: Record<string, string> = {
        toggle_floating: 'toggle_floating',
        toggle_pin: 'toggle_pin',
        grow_app: 'grow',
        shrink_app: 'shrink',
        center_app: 'center',
        reset_size_app: 'reset_size',
      }
      store.touchTool('tidy_desktop')
      publish(run.session_id, 'agent.state', { state: 'acting' }, run.run_id)
      const ack = await dispatchUiCommand(run.session_id, run.run_id, uiMap[plan.intent], plan.app_id ?? null)
      completeRun(run, String(ack.error || `${uiMap[plan.intent].replace('_', ' ')} applied.`))
      return
    }

    if (
      plan.intent === 'show_desktop' ||
      plan.intent === 'hide_desktop' ||
      plan.intent === 'undo_desk' ||
      plan.intent === 'redo_desk' ||
      plan.intent === 'close_all_apps'
    ) {
      const uiMap: Record<string, string> = {
        show_desktop: 'show_desktop',
        hide_desktop: 'hide_desktop',
        undo_desk: 'undo',
        redo_desk: 'redo',
        close_all_apps: 'close_all',
      }
      store.touchTool('tidy_desktop')
      publish(run.session_id, 'agent.state', { state: 'acting' }, run.run_id)
      await dispatchUiCommand(run.session_id, run.run_id, uiMap[plan.intent], null)
      completeRun(run, `Executed ${uiMap[plan.intent].replace('_', ' ')}.`)
      return
    }

    if (
      plan.intent === 'switch_workspace' ||
      plan.intent === 'new_workspace' ||
      plan.intent === 'next_workspace' ||
      plan.intent === 'prev_workspace' ||
      plan.intent === 'apply_template' ||
      plan.intent === 'set_theme' ||
      plan.intent === 'media_control' ||
      plan.intent === 'timer_start'
    ) {
      publish(run.session_id, 'agent.state', { state: 'acting' }, run.run_id)
      if (plan.intent === 'media_control') {
        store.touchTool('media_control')
        await dispatchUiCommand(run.session_id, run.run_id, 'media_control', 'music', {
          media_action: plan.action,
          ...(plan.track ? { track: plan.track } : {}),
        })
        completeRun(run, `Ambient music: ${plan.action}${plan.track ? ` (${plan.track})` : ''}.`)
        return
      }
      if (plan.intent === 'timer_start') {
        await dispatchUiCommand(run.session_id, run.run_id, 'timer_start', 'timer', {
          minutes: plan.minutes,
          ...(plan.label ? { label: plan.label } : {}),
        })
        completeRun(run, `Started ${plan.minutes}-minute timer${plan.label ? ` (${plan.label})` : ''}.`)
        return
      }
      if (plan.intent === 'set_theme') {
        await dispatchUiCommand(run.session_id, run.run_id, 'set_theme', null, { theme: plan.theme })
        completeRun(run, `Theme switched to ${plan.theme}.`)
        return
      }
      if (plan.intent === 'apply_template') {
        await dispatchUiCommand(run.session_id, run.run_id, 'apply_template', null, { template: plan.template })
        completeRun(run, `Applied ${plan.template} workspace layout.`)
        return
      }
      if (plan.intent === 'switch_workspace') {
        await dispatchUiCommand(run.session_id, run.run_id, 'switch_workspace', null, { page: plan.page })
        completeRun(run, `Switched to workspace ${plan.page}.`)
        return
      }
      if (plan.intent === 'new_workspace') {
        await dispatchUiCommand(run.session_id, run.run_id, 'new_workspace', null, { ...(plan.name ? { name: plan.name } : {}) })
        completeRun(run, `Created desktop${plan.name ? ` "${plan.name}"` : ''}.`)
        return
      }
      await dispatchUiCommand(run.session_id, run.run_id, plan.intent, null)
      completeRun(run, plan.intent === 'next_workspace' ? 'Moved to next desktop.' : 'Moved to previous desktop.')
      return
    }

    if (plan.intent === 'device_scene') {
      const devices = store.applyDeviceScene(plan.scene)
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'devices')
      completeRun(run, `Applied ${plan.scene} scene across ${devices.length} device(s).`)
      return
    }

    if (plan.intent === 'calendar_create') {
      if (maybeRequireApproval('calendar_schedule', `Schedule "${plan.title}" on ${plan.date}?`)) return
      store.touchTool('calendar_schedule')
      const event = store.addCalendarEvent({
        title: plan.title,
        date: plan.date,
        start_time: plan.start_time,
      })
      store.addNotification({
        title: 'Event scheduled',
        body: `${event.title} (${event.date} ${event.start_time})`,
        source: 'calendar',
        level: 'info',
      })
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'calendar')
      completeRun(run, `Scheduled "${event.title}" on ${event.date} at ${event.start_time}.`)
      return
    }

    if (plan.intent === 'mail_send') {
      const msg = store.sendMail({
        to: plan.to,
        subject: plan.subject,
        body: plan.body || `Sent from Nexus assistant regarding ${plan.subject}.`,
      })
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'mail')
      completeRun(run, `Sent mail "${msg.subject}" to ${msg.to}.`)
      return
    }

    if (plan.intent === 'proactive_scan') {
      const result = store.runProactiveScan()
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'notifications')
      completeRun(run, `Proactive scan complete (${result.created.length} new notice(s)).`)
      return
    }

    if (plan.intent === 'screen_inspect') {
      store.touchTool('screen_inspect')
      const wm = sessionWmState.get(run.session_id)
      const instances = Array.isArray(wm?.instances) ? (wm.instances as Array<Record<string, unknown>>) : []
      const activePage = typeof wm?.activePageId === 'string' ? wm.activePageId : 'desktop-1'
      if (instances.length === 0) {
        completeRun(run, `Desktop page ${activePage} has no open widgets reported yet.`)
      } else {
        const list = instances
          .map((i) => `${String(i.appId || 'app')} (${String(i.size || '?')} ${String(i.mode || 'widget')})`)
          .join(', ')
        completeRun(run, `Active desktop ${activePage} has ${instances.length} open widget(s): ${list}.`)
      }
      return
    }

    if (plan.intent === 'system_diagnostics') {
      store.touchTool('system_diagnostics')
      const cpu = sampleCpuUsagePercent()
      const totalMemGb = (os.totalmem() / 1024 ** 3).toFixed(1)
      const freeMemGb = (os.freemem() / 1024 ** 3).toFixed(1)
      const usedPct = Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100)
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'monitor')
      completeRun(
        run,
        `System healthy (${os.platform()} ${os.arch()}): CPU ${cpu}%, memory ${usedPct}% used (${freeMemGb} GB free of ${totalMemGb} GB).`,
      )
      return
    }

    if (plan.intent === 'weather_report') {
      store.touchTool('weather_report')
      const city =
        plan.location ||
        store.getState().identity_fields.find((f) => f.field_key === 'default_location')?.value ||
        'San Francisco'
      const wx = await getWeatherReport(city)
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'weather')
      completeRun(
        run,
        `${wx.resolved_name}: ${wx.temperature_c}°C, ${wx.condition}, humidity ${wx.humidity}%, wind ${wx.wind_kph} km/h.`,
      )
      return
    }

    if (plan.intent === 'reminder_create') {
      if (maybeRequireApproval('reminder_create', `Create reminder "${plan.title}"?`)) return
      store.touchTool('reminder_create')
      const dueAt = plan.due_at || `${new Date().toISOString().slice(0, 10)}T17:00`
      const reminder = store.addReminder({ title: plan.title, due_at: dueAt })
      store.addNotification({
        title: 'Reminder scheduled',
        body: `${reminder.title} (due ${reminder.due_at})`,
        source: 'reminder',
        level: 'info',
      })
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'calendar')
      completeRun(run, `Scheduled reminder: "${reminder.title}".`)
      return
    }

    if (plan.intent === 'memory_save') {
      if (maybeRequireApproval('memory_save', `Save memory "${plan.title}" to durable M3 store?`)) return
      store.touchTool('memory_save')
      const mem = store.createMemory({
        title: plan.title,
        content: plan.content,
        tier: 'M3',
        kind: 'fact',
        provenance_refs: [`run:${run.run_id}`],
      })
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'memory')
      completeRun(run, `Saved memory "${mem.title}" in M3.`)
      return
    }

    if (plan.intent === 'memory_lookup') {
      store.touchTool('memory_lookup')
      const matches = store.searchMemories(plan.query, 'ALL', 5)
      await dispatchUiCommand(run.session_id, run.run_id, 'open_app', 'memory')
      if (matches.length === 0) {
        completeRun(run, `No stored memories matched "${plan.query}".`)
      } else {
        completeRun(
          run,
          `Found ${matches.length} memory record(s): ${matches.map((m) => `${m.title} (${m.tier})`).join('; ')}.`,
        )
      }
      return
    }

    if (plan.intent === 'web_search') {
      if (maybeRequireApproval('search_web', `Search the public web for "${plan.query}"?`)) return
      store.touchTool('search_web')
      const workerId = `worker:discovery:${run.run_id.slice(0, 8)}`
      upsertAgent({
        agent_id: workerId,
        role: 'discovery',
        label: `Search "${plan.query}"`,
        status: 'running',
        since: now,
        owner_run_id: run.run_id,
        session_id: run.session_id,
        last_activity: `Searching web for ${plan.query}`,
        updated_at: now,
      })
      const resp = await searchWeb(plan.query, {
        limit: 8,
        mode: store.getState().settings.retrieval_mode,
      })
      upsertAgent({
        agent_id: workerId,
        role: 'discovery',
        label: `Search "${plan.query}"`,
        status: 'done',
        since: now,
        owner_run_id: run.run_id,
        session_id: run.session_id,
        last_activity: `Found ${resp.results.length} results`,
        updated_at: new Date().toISOString(),
      })
      const speech =
        resp.results.length > 0
          ? `Found ${resp.results.length} results for "${plan.query}".`
          : `No web results returned for "${plan.query}".`
      completeRun(run, speech, [
        {
          kind: 'search',
          query: resp.query,
          cursor: resp.page.next_cursor ?? null,
          notice: resp.warnings.map((w) => w.message).join(' '),
          results: resp.results.map((r) => ({
            title: r.title,
            url: r.url,
            snippet: r.snippet ?? '',
            source: r.source_name,
          })),
        },
      ])
      return
    }

    if (plan.intent === 'fetch_page') {
      if (maybeRequireApproval('fetch_page', `Fetch webpage ${plan.url}?`)) return
      store.touchTool('fetch_page')
      const fetched = await browsePage(plan.url)
      completeRun(run, `Loaded article "${fetched.article.title}".`, [
        {
          kind: 'article',
          title: fetched.article.title,
          blocks: fetched.article.text
            .split(/\n+/)
            .filter(Boolean)
            .slice(0, 40)
            .map((t) => ({ kind: 'paragraph', text: t })),
          evidenceRefs: [fetched.article.original_url, fetched.article.final_url],
        },
      ])
      return
    }

    // Chat / general response
    completeRun(run, plan.reply)
  }

  // --- API v1 Routes ---
  const v1 = express.Router()

  v1.get('/health', (_req, res) => {
    const s = store.getState().settings
    res.json({
      status: 'ok',
      service: 'nexus-engine-node',
      api_version: 'v1',
      model_provider: s.model_provider,
      model_name: s.model_name,
    })
  })

  // Agent Runs
  v1.post('/agent/runs', async (req: Request, res: Response) => {
    const { session_id, text, source = 'text' } = req.body ?? {}
    if (typeof session_id !== 'string' || !UUID_RE.test(session_id)) {
      return apiError(res, 400, 'INVALID_INPUT', 'session_id must be a UUID')
    }
    if (typeof text !== 'string' || !text.trim()) {
      return apiError(res, 400, 'INVALID_INPUT', 'text must be a non-empty string')
    }
    const runId = crypto.randomUUID()
    const now = new Date().toISOString()
    const run: RunRecord = {
      run_id: runId,
      session_id,
      source: source === 'voice' || source === 'ui' ? source : 'text',
      text: text.trim(),
      status: 'running',
      agent_state: 'thinking',
      route: null,
      request_ids: [runId],
      response: null,
      interrupt: null,
      errors: [],
      created_at: now,
      updated_at: now,
    }
    runs.set(runId, run)
    upsertAgent({
      agent_id: `supervisor:${runId}`,
      role: 'supervisor',
      label: 'supervisor',
      status: 'running',
      since: now,
      owner_run_id: runId,
      session_id,
      last_activity: text.trim().slice(0, 120),
      updated_at: now,
    })

    // Return 202 immediately and process async so WebSocket events stream cleanly
    res.status(202).json({ run_id: run.run_id, session_id: run.session_id, status: run.status })

    void (async () => {
      try {
        publish(session_id, 'agent.state', { state: 'thinking' }, runId)
        store.touchTool('memory_lookup')
        const memories = store.searchMemories(text, 'ALL', 4)
        const liaisonId = `memory:${runId.slice(0, 8)}`
        upsertAgent({
          agent_id: liaisonId,
          role: 'memory',
          label: 'memory liaison',
          status: 'done',
          since: now,
          owner_run_id: runId,
          session_id,
          last_activity: `Retrieved ${memories.length} scoped context item(s)`,
          updated_at: new Date().toISOString(),
        })
        const summary = memories.map((m) => `[${m.tier}] ${m.title}: ${m.content}`).join(' | ')
        const { plan, providerUsed } = await planWithConfiguredModel(text, store, summary)
        run.route = `${plan.intent}:${providerUsed}`
        await executePlan(run, plan)
      } catch (err) {
        failRun(run, 'ENGINE_FAILURE', err instanceof Error ? err.message : String(err))
      }
    })()
  })

  v1.get('/agent/runs/:run_id', (req, res) => {
    const run = runs.get(String(req.params.run_id))
    if (!run) return apiError(res, 404, 'NOT_FOUND', `run ${req.params.run_id} does not exist`)
    const { pending_plan: _p, pending_tool: _t, text: _tx, ...view } = run
    res.json(view)
  })

  v1.post('/agent/runs/:run_id/resume', async (req, res) => {
    const run = runs.get(String(req.params.run_id))
    if (!run) return apiError(res, 404, 'NOT_FOUND', `run ${req.params.run_id} does not exist`)
    if (run.status === 'paused') {
      run.status = 'running'
      run.updated_at = new Date().toISOString()
      const sup = roster.get(`supervisor:${run.run_id}`)
      if (sup) upsertAgent({ ...sup, status: 'running', last_activity: 'resumed', updated_at: run.updated_at })
      const { pending_plan: _p, pending_tool: _t, text: _tx, ...view } = run
      res.status(202).json(view)
      if (run.pending_plan) void executePlan(run, run.pending_plan, true)
      return
    }
    if (run.status !== 'awaiting_input' || !run.interrupt) {
      return apiError(res, 409, 'CONFLICT', `run ${run.run_id} is ${run.status}, nothing to resume`)
    }
    const answer = req.body?.resume
    const interruptKind = run.interrupt.kind
    const isDeclineToken =
      answer === false ||
      (typeof answer === 'string' &&
        ['no', 'n', 'cancel', 'decline', 'reject', 'false', 'stop'].includes(answer.trim().toLowerCase()))
    const approved =
      interruptKind === 'clarify'
        ? !isDeclineToken && (answer === true || (typeof answer === 'string' && answer.trim().length > 0))
        : answer === true ||
          (typeof answer === 'string' &&
            ['yes', 'y', 'approve', 'approved', 'confirm', 'ok', 'true'].includes(answer.trim().toLowerCase()))

    const plan = run.pending_plan
    run.interrupt = null
    run.pending_plan = undefined
    run.pending_tool = undefined

    if (!approved) {
      run.status = 'cancelled'
      run.agent_state = 'idle'
      run.updated_at = new Date().toISOString()
      const sup = roster.get(`supervisor:${run.run_id}`)
      if (sup) upsertAgent({ ...sup, status: 'done', last_activity: 'declined by user', updated_at: run.updated_at })
      publish(run.session_id, 'run.response', { speech: 'Action declined.', widgets: [] }, run.run_id)
      publish(run.session_id, 'agent.state', { state: 'idle' }, run.run_id)
      publish(run.session_id, 'run.completed', { status: 'cancelled' }, run.run_id)
      const { pending_plan: _p, pending_tool: _t, text: _tx, ...view } = run
      return res.status(202).json(view)
    }

    run.status = 'running'
    run.agent_state = 'acting'
    run.updated_at = new Date().toISOString()
    const { pending_plan: _p, pending_tool: _t, text: _tx, ...view } = run
    res.status(202).json(view)

    void (async () => {
      try {
        if (interruptKind === 'clarify' && typeof answer === 'string' && answer.trim()) {
          const memories = store.searchMemories(answer.trim(), 'ALL', 4)
          const summary = memories.map((m) => `[${m.tier}] ${m.title}: ${m.content}`).join(' | ')
          const { plan: nextPlan } = await planWithConfiguredModel(answer.trim(), store, summary)
          await executePlan(run, nextPlan, true)
        } else if (plan) {
          await executePlan(run, plan, true)
        } else if (typeof answer === 'string' && answer.trim()) {
          const { plan: nextPlan } = await planWithConfiguredModel(answer.trim(), store, '')
          await executePlan(run, nextPlan, true)
        } else {
          completeRun(run, 'Confirmed.')
        }
      } catch (err) {
        failRun(run, 'ENGINE_FAILURE', err instanceof Error ? err.message : String(err))
      }
    })()
  })

  v1.post('/agent/runs/:run_id/cancel', (req, res) => {
    const run = runs.get(String(req.params.run_id))
    if (!run) return apiError(res, 404, 'NOT_FOUND', `run ${req.params.run_id} does not exist`)
    if (['completed', 'failed', 'cancelled'].includes(run.status)) {
      return apiError(res, 409, 'CONFLICT', `run ${run.run_id} is already ${run.status}`)
    }
    run.status = 'cancelled'
    run.agent_state = 'idle'
    run.interrupt = null
    run.updated_at = new Date().toISOString()
    const sup = roster.get(`supervisor:${run.run_id}`)
    if (sup) upsertAgent({ ...sup, status: 'done', last_activity: 'cancelled', updated_at: run.updated_at })
    for (const worker of roster.values()) {
      if (worker.owner_run_id === run.run_id && worker.role !== 'supervisor' && !['done', 'error'].includes(worker.status)) {
        upsertAgent({ ...worker, status: 'done', last_activity: 'cancelled', updated_at: run.updated_at })
      }
    }
    publish(run.session_id, 'agent.state', { state: 'idle' }, run.run_id)
    publish(run.session_id, 'run.completed', { status: 'cancelled' }, run.run_id)
    const { pending_plan: _p, pending_tool: _t, text: _tx, ...view } = run
    res.json(view)
  })

  // Agents Roster
  v1.get('/agents', (req, res) => {
    const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id : null
    if (sessionId !== null && !UUID_RE.test(sessionId)) {
      return apiError(res, 400, 'INVALID_INPUT', 'session_id must be a UUID')
    }
    const list = Array.from(roster.values())
      .filter((a) => !sessionId || a.session_id === sessionId)
      .map(({ session_id: _s, ...rest }) => rest)
    res.json({ agents: list })
  })

  v1.post('/agents/:agent_id/:verb', (req, res) => {
    const agentId = decodeURIComponent(String(req.params.agent_id))
    const verb = String(req.params.verb)
    const agent = roster.get(agentId)
    if (!agent) return apiError(res, 404, 'NOT_FOUND', `agent ${agentId} is not on the roster`)
    const run = runs.get(agent.owner_run_id)
    if (!run) return apiError(res, 404, 'NOT_FOUND', `owner run ${agent.owner_run_id} not found`)

    const nowTs = new Date().toISOString()
    if (verb === 'pause' && agent.status === 'running') {
      if (agent.role === 'supervisor') run.status = 'paused'
      upsertAgent({ ...agent, status: 'paused', last_activity: 'paused by user', updated_at: nowTs })
    } else if (verb === 'resume' && agent.status === 'paused') {
      run.status = 'running'
      upsertAgent({ ...agent, status: 'running', last_activity: 'resumed by user', updated_at: nowTs })
      if (agent.role === 'supervisor' && run.pending_plan) {
        const pending = run.pending_plan
        run.pending_plan = undefined
        void executePlan(run, pending, true)
      }
    } else if (verb === 'run_now' && agent.status === 'idle') {
      run.status = 'running'
      upsertAgent({ ...agent, status: 'running', last_activity: 'started by user', updated_at: nowTs })
      const memories = store.searchMemories(run.text, 'ALL', 4)
      const summary = memories.map((m) => `[${m.tier}] ${m.title}: ${m.content}`).join(' | ')
      void planWithConfiguredModel(run.text, store, summary).then(({ plan }) => executePlan(run, plan, true))
    } else if (verb === 'cancel' && ['running', 'waiting', 'paused', 'idle'].includes(agent.status)) {
      if (agent.role === 'supervisor') {
        run.status = 'cancelled'
        upsertAgent({ ...agent, status: 'done', last_activity: 'cancelled', updated_at: nowTs })
        for (const worker of roster.values()) {
          if (worker.owner_run_id === run.run_id && worker.role !== 'supervisor' && !['done', 'error'].includes(worker.status)) {
            upsertAgent({ ...worker, status: 'done', last_activity: 'cancelled', updated_at: nowTs })
          }
        }
        publish(run.session_id, 'agent.state', { state: 'idle' }, run.run_id)
        publish(run.session_id, 'run.completed', { status: 'cancelled' }, run.run_id)
      } else {
        upsertAgent({ ...agent, status: 'done', last_activity: 'cancelled by user', updated_at: nowTs })
      }
    } else if (verb === 'retry' && agent.status === 'error') {
      run.status = 'running'
      upsertAgent({ ...agent, status: 'running', last_activity: 'retrying', updated_at: nowTs })
      const memories = store.searchMemories(run.text, 'ALL', 4)
      const summary = memories.map((m) => `[${m.tier}] ${m.title}: ${m.content}`).join(' | ')
      void planWithConfiguredModel(run.text, store, summary).then(({ plan }) => executePlan(run, plan, true))
    } else {
      return apiError(res, 409, 'CONFLICT', `cannot ${verb} agent ${agentId} while ${agent.status}`)
    }
    const { pending_plan: _p, pending_tool: _t, text: _tx, ...view } = run
    res.status(202).json({ agent_id: agentId, verb, run: view })
  })

  // Tools
  v1.get('/tools', (_req, res) => {
    res.json({ tools: store.listTools() })
  })

  v1.patch('/tools/:tool_id', (req, res) => {
    const toolId = decodeURIComponent(String(req.params.tool_id))
    const requireApproval = Boolean(req.body?.require_approval)
    const updated = store.setToolRequireApproval(toolId, requireApproval)
    if (!updated) return apiError(res, 404, 'TOOL_UNAVAILABLE', `tool ${toolId} is not registered`)
    res.json({ tool: updated })
  })

  // Settings & Providers
  v1.get('/settings', (_req, res) => {
    res.json({ settings: store.settingsView() })
  })

  v1.put('/settings', (req, res) => {
    try {
      const view = store.updateSettings(req.body ?? {})
      res.json({ settings: view })
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Invalid settings')
    }
  })

  v1.get('/providers', (_req, res) => {
    res.json({ providers: PROVIDER_CATALOG })
  })

  v1.get('/providers/models', async (req, res) => {
    const provider = String(req.query.provider || store.getState().settings.model_provider || 'none').toLowerCase()
    const baseUrl = String(req.query.base_url || '')
    const spec = PROVIDER_CATALOG.find((p) => p.id === provider)
    if (!spec || spec.protocol === 'none') return res.json({ provider, models: [] })
    const target = (baseUrl || spec.default_base_url).replace(/\/$/, '')
    if (spec.protocol === 'ollama') {
      try {
        const r = await fetch(`${target}/api/tags`, { signal: AbortSignal.timeout(2500) })
        if (r.ok) {
          const data = (await r.json()) as { models?: Array<{ name?: string }> }
          const names = (data.models ?? []).map((m) => m.name).filter((n): n is string => Boolean(n))
          if (names.length > 0) return res.json({ provider, models: names })
        }
      } catch {
        // fallback to suggested models
      }
    } else if (spec.protocol === 'openai') {
      try {
        const storedKey = store.getState().settings.model_api_key?.trim()
        const headers: Record<string, string> = {}
        if (storedKey) headers.authorization = `Bearer ${storedKey}`
        const r = await fetch(`${target}/models`, { headers, signal: AbortSignal.timeout(2500) })
        if (r.ok) {
          const data = (await r.json()) as { data?: Array<{ id?: string }> }
          const names = (data.data ?? []).map((m) => m.id).filter((n): n is string => Boolean(n)).slice(0, 40)
          if (names.length > 0) return res.json({ provider, models: names })
        }
      } catch {
        // fallback to suggested models
      }
    }
    res.json({ provider, models: spec.suggested_models })
  })

  // Workspaces
  v1.put('/workspaces/:workspace_id', (req, res) => {
    const id = String(req.params.workspace_id)
    if (!WORKSPACE_ID_RE.test(id)) {
      return apiError(res, 400, 'INVALID_INPUT', 'workspace_id must be 1-64 chars of [A-Za-z0-9_.:-]')
    }
    const { name = 'Default', layout } = req.body ?? {}
    if (!layout || typeof layout !== 'object' || typeof layout.version !== 'number' || typeof layout.savedAt !== 'string' || typeof layout.session !== 'object') {
      return apiError(res, 400, 'INVALID_INPUT', 'layout must include version, savedAt, and session')
    }
    const size = Buffer.byteLength(JSON.stringify(layout), 'utf8')
    if (size > MAX_LAYOUT_BYTES) {
      return apiError(res, 413, 'PAYLOAD_TOO_LARGE', `layout exceeds ${MAX_LAYOUT_BYTES} bytes`)
    }
    store.saveWorkspace(id, String(name), layout)
    res.json({ saved: true, workspace_id: id, saved_at: layout.savedAt })
  })

  v1.get('/workspaces/:workspace_id', (req, res) => {
    const id = String(req.params.workspace_id)
    if (!WORKSPACE_ID_RE.test(id)) {
      return apiError(res, 400, 'INVALID_INPUT', 'workspace_id must be 1-64 chars of [A-Za-z0-9_.:-]')
    }
    const row = store.getWorkspace(id)
    if (!row) return apiError(res, 404, 'NOT_FOUND', `workspace ${id} does not exist`)
    res.json({ workspace_id: row.id, name: row.name, layout: row.layout, created_at: row.created_at })
  })

  // Web Retrieval
  v1.post('/web/search', async (req, res) => {
    const query = String(req.body?.query || '').trim()
    if (!query) return apiError(res, 400, 'INVALID_INPUT', 'query is required')
    const limit = typeof req.body?.limit === 'number' ? req.body.limit : 10
    const cursor = typeof req.body?.cursor === 'string' ? req.body.cursor : null
    store.touchTool('search_web')
    const result = await searchWeb(query, {
      limit,
      cursor,
      mode: store.getState().settings.retrieval_mode,
    })
    res.json(result)
  })

  v1.post('/web/browse', async (req, res) => {
    const url = String(req.body?.url || '').trim()
    if (!url) return apiError(res, 400, 'INVALID_INPUT', 'url is required')
    try {
      store.touchTool('fetch_page')
      const result = await browsePage(url)
      res.json(result)
    } catch (err) {
      return apiError(res, 400, 'FETCH_FAILED', err instanceof Error ? err.message : 'Failed to browse URL')
    }
  })

  // System Diagnostics (for System Monitor & Terminal)
  v1.get('/system/diagnostics', (_req, res) => {
    const totalMem = os.totalmem()
    const freeMem = os.freemem()
    const usedMem = Math.max(0, totalMem - freeMem)
    const cpu = sampleCpuUsagePercent()
    const loadAvg = os.loadavg()
    res.json({
      cpu,
      mem: Math.round((usedMem / totalMem) * 100),
      memUsedBytes: usedMem,
      memTotalBytes: totalMem,
      cores: os.cpus().length,
      platform: os.platform(),
      arch: os.arch(),
      hostname: os.hostname(),
      uptimeSeconds: Math.round(os.uptime()),
      loadAvg: loadAvg.map((n) => Number(n.toFixed(2))),
      nodeVersion: process.version,
      generated_at: new Date().toISOString(),
    })
  })

  // Workspace Files API (backed by .nexus-data/artifacts)
  v1.get('/files', (req, res) => {
    const root = store.getState().settings.artifact_root
    const dir = typeof req.query.dir === 'string' ? req.query.dir : ''
    try {
      store.touchTool('file_search')
      res.json({ root, dir, entries: listTree(root, dir) })
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Invalid path')
    }
  })

  v1.get('/files/content', (req, res) => {
    const root = store.getState().settings.artifact_root
    const rel = String(req.query.path || '')
    if (!rel) return apiError(res, 400, 'INVALID_INPUT', 'path query param required')
    try {
      store.touchTool('document_read')
      const target = resolveSafeFilePath(root, rel)
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return apiError(res, 404, 'NOT_FOUND', `file ${rel} not found`)
      }
      const stat = fs.statSync(target)
      const content = fs.readFileSync(target, 'utf8')
      res.json({ path: rel, name: path.basename(target), content, size: stat.size, modified_at: stat.mtime.toISOString() })
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Unable to read file')
    }
  })

  v1.get('/files/raw', (req, res) => {
    const root = store.getState().settings.artifact_root
    const rel = String(req.query.path || '')
    if (!rel) return apiError(res, 400, 'INVALID_INPUT', 'path query param required')
    try {
      store.touchTool('document_read')
      const target = resolveSafeFilePath(root, rel)
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return apiError(res, 404, 'NOT_FOUND', `file ${rel} not found`)
      }
      res.setHeader('Content-Type', mimeForFile(target))
      res.setHeader('Cache-Control', 'no-store')
      res.sendFile(target)
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Unable to stream file')
    }
  })

  v1.put('/files/content', (req, res) => {
    const root = store.getState().settings.artifact_root
    const rel = String(req.body?.path || '').trim()
    const content = typeof req.body?.content === 'string' ? req.body.content : ''
    if (!rel) return apiError(res, 400, 'INVALID_INPUT', 'path is required')
    try {
      store.touchTool('file_control')
      const target = resolveSafeFilePath(root, rel)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, content, 'utf8')
      const stat = fs.statSync(target)
      res.json({ path: rel, name: path.basename(target), size: stat.size, modified_at: stat.mtime.toISOString() })
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Unable to write file')
    }
  })

  v1.post('/files/mkdir', (req, res) => {
    const root = store.getState().settings.artifact_root
    const rel = String(req.body?.path || '').trim()
    if (!rel) return apiError(res, 400, 'INVALID_INPUT', 'path is required')
    try {
      store.touchTool('file_control')
      const target = resolveSafeFilePath(root, rel)
      fs.mkdirSync(target, { recursive: true })
      res.json({ created: true, path: rel })
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Unable to create folder')
    }
  })

  v1.patch('/files/rename', (req, res) => {
    const root = store.getState().settings.artifact_root
    const fromRel = String(req.body?.from || '').trim()
    const toRel = String(req.body?.to || '').trim()
    if (!fromRel || !toRel) {
      return apiError(res, 400, 'INVALID_INPUT', 'from and to are required')
    }
    try {
      store.touchTool('file_control')
      const fromTarget = resolveSafeFilePath(root, fromRel)
      const toTarget = resolveSafeFilePath(root, toRel)
      if (!fs.existsSync(fromTarget)) {
        return apiError(res, 404, 'NOT_FOUND', `path ${fromRel} not found`)
      }
      if (fromTarget !== toTarget && fs.existsSync(toTarget)) {
        return apiError(res, 409, 'CONFLICT', `destination ${toRel} already exists`)
      }
      fs.mkdirSync(path.dirname(toTarget), { recursive: true })
      fs.renameSync(fromTarget, toTarget)
      res.json({ renamed: true, from: fromRel, to: toRel, name: path.basename(toTarget) })
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Unable to rename path')
    }
  })

  v1.delete('/files', (req, res) => {
    const root = store.getState().settings.artifact_root
    const rel = String(req.query.path || '').trim()
    if (!rel) return apiError(res, 400, 'INVALID_INPUT', 'path query param required')
    try {
      store.touchTool('file_control')
      const target = resolveSafeFilePath(root, rel)
      if (!fs.existsSync(target)) return apiError(res, 404, 'NOT_FOUND', `file ${rel} not found`)
      fs.rmSync(target, { recursive: true, force: true })
      res.json({ deleted: true, path: rel })
    } catch (err) {
      return apiError(res, 400, 'INVALID_INPUT', err instanceof Error ? err.message : 'Unable to delete path')
    }
  })

  const serializeMemory = <T extends { memory_id: string; status: string }>(m: T) => ({
    ...m,
    id: m.memory_id,
    forgotten: m.status === 'forgotten',
  })

  const serializeProposal = <T extends { proposal_id: string }>(p: T) => ({
    ...p,
    id: p.proposal_id,
  })

  const serializeMemoryEvent = <T extends { event_id: string; action: string; detail: string; ts: string }>(ev: T) => ({
    ...ev,
    id: ev.event_id,
    kind: ev.action,
    summary: ev.detail,
    created_at: ev.ts,
  })

  // Memory Manager API (#93–#101)
  v1.get('/memory/stats', (_req, res) => {
    res.json({ stats: store.memoryStats() })
  })

  v1.get('/memory/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : ''
    const tier = typeof req.query.tier === 'string' ? req.query.tier : 'ALL'
    const limit = Number(req.query.limit || 50)
    store.touchTool('memory_lookup')
    res.json({ items: store.searchMemories(q, tier, limit).map(serializeMemory) })
  })

  v1.get('/memory/proposals', (_req, res) => {
    res.json({ proposals: store.getState().memory_proposals.map(serializeProposal) })
  })

  v1.post('/memory/proposals', (req, res) => {
    const { title, content, tier, kind, sensitivity } = req.body ?? {}
    if (!title || !content) return apiError(res, 400, 'INVALID_INPUT', 'title and content are required')
    const proposal = store.proposeMemory({ title, content, tier, kind, sensitivity })
    res.status(201).json({ proposal: serializeProposal(proposal) })
  })

  v1.post('/memory/proposals/:id/approve', (req, res) => {
    const result = store.reviewProposal(String(req.params.id), true)
    if (!result) return apiError(res, 404, 'NOT_FOUND', 'proposal not found')
    res.json({
      proposal: serializeProposal(result.proposal),
      ...(result.memory ? { memory: serializeMemory(result.memory) } : {}),
    })
  })

  v1.post('/memory/proposals/:id/reject', (req, res) => {
    const result = store.reviewProposal(String(req.params.id), false)
    if (!result) return apiError(res, 404, 'NOT_FOUND', 'proposal not found')
    res.json({ proposal: serializeProposal(result.proposal) })
  })

  v1.get('/memory/identity', (_req, res) => {
    res.json({ fields: store.getState().identity_fields })
  })

  v1.patch('/memory/identity', (req, res) => {
    const { field_key, value, sensitivity } = req.body ?? {}
    if (typeof field_key !== 'string' || !field_key.trim() || typeof value !== 'string') {
      return apiError(res, 400, 'INVALID_INPUT', 'field_key and value are required')
    }
    const field = store.patchIdentity(field_key.trim(), value.trim(), sensitivity === 'sensitive' ? 'sensitive' : 'normal')
    res.json({ field })
  })

  v1.get('/memory/health', (_req, res) => {
    const s = store.memoryStats()
    res.json({
      healthy: true,
      index_mode: s.index_mode,
      active_records: s.total,
      pending_proposals: s.pending_proposals,
      repair_queue_size: 0,
      last_rebuild_at: s.last_rebuild_at,
      recent_events: store.getState().memory_events.slice(0, 20).map(serializeMemoryEvent),
    })
  })

  v1.post('/memory/rebuild-index', (_req, res) => {
    res.json(store.rebuildMemoryIndex())
  })

  v1.get('/memory/export', (_req, res) => {
    res.json({
      exported_at: new Date().toISOString(),
      memories: store.getState().memories.map(serializeMemory),
      identity_fields: store.getState().identity_fields,
      proposals: store.getState().memory_proposals.map(serializeProposal),
    })
  })

  v1.post('/memory/import', (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : []
    const created = items
      .filter((i: any) => typeof i?.title === 'string' && typeof i?.content === 'string')
      .map((i: any) =>
        store.proposeMemory({
          title: i.title,
          content: i.content,
          tier: (['M2', 'M3', 'M4', 'M5'].includes(i.tier) ? i.tier : 'M3') as MemoryTier,
          provenance_refs: ['import:json'],
          reason: 'imported via memory/import',
        }),
      )
    res.status(201).json({ imported_proposals: created.length, proposals: created.map(serializeProposal) })
  })

  v1.post('/memory', (req, res) => {
    const { title, content, tier, kind, pinned, sensitivity } = req.body ?? {}
    if (typeof title !== 'string' || !title.trim() || typeof content !== 'string' || !content.trim()) {
      return apiError(res, 400, 'INVALID_INPUT', 'title and content are required')
    }
    store.touchTool('memory_save')
    const item = store.createMemory({ title, content, tier, kind, pinned, sensitivity })
    res.status(201).json({ item: serializeMemory(item) })
  })

  v1.get('/memory/:memory_id', (req, res) => {
    const item = store.getMemory(String(req.params.memory_id))
    if (!item) return apiError(res, 404, 'NOT_FOUND', 'memory not found')
    res.json({ item: serializeMemory(item) })
  })

  v1.patch('/memory/:memory_id', (req, res) => {
    const item = store.patchMemory(String(req.params.memory_id), req.body ?? {})
    if (!item) return apiError(res, 404, 'NOT_FOUND', 'memory not found')
    res.json({ item: serializeMemory(item) })
  })

  v1.post('/memory/:memory_id/forget', (req, res) => {
    const item = store.forgetMemory(String(req.params.memory_id))
    if (!item) return apiError(res, 404, 'NOT_FOUND', 'memory not found')
    res.json({ item: serializeMemory(item) })
  })

  // Weather (#63)
  v1.get('/weather', async (req, res) => {
    const fallbackCity =
      store.getState().identity_fields.find((f) => f.field_key === 'default_location')?.value || 'San Francisco'
    const location = typeof req.query.location === 'string' && req.query.location.trim() ? req.query.location.trim() : fallbackCity
    store.touchTool('weather_report')
    const report = await getWeatherReport(location)
    res.json({ weather: report })
  })

  // Reminders & Calendar Events (#64)
  v1.get('/reminders', (_req, res) => {
    res.json({ reminders: store.getState().reminders })
  })

  v1.post('/reminders', (req, res) => {
    const { title, due_at, priority, notes } = req.body ?? {}
    if (typeof title !== 'string' || !title.trim()) {
      return apiError(res, 400, 'INVALID_INPUT', 'title is required')
    }
    store.touchTool('reminder_create')
    const reminder = store.addReminder({
      title,
      due_at: typeof due_at === 'string' && due_at ? due_at : `${new Date().toISOString().slice(0, 10)}T17:00`,
      priority,
      notes,
    })
    res.status(201).json({ reminder })
  })

  v1.patch('/reminders/:id', (req, res) => {
    const item = store.getState().reminders.find((r) => r.id === req.params.id)
    if (!item) return apiError(res, 404, 'NOT_FOUND', 'reminder not found')
    if (typeof req.body?.completed === 'boolean') item.completed = req.body.completed
    if (typeof req.body?.title === 'string' && req.body.title.trim()) item.title = req.body.title.trim()
    if (typeof req.body?.due_at === 'string') item.due_at = req.body.due_at
    if (typeof req.body?.notes === 'string') item.notes = req.body.notes
    store.save()
    res.json({ reminder: item })
  })

  v1.delete('/reminders/:id', (req, res) => {
    const list = store.getState().reminders
    const idx = list.findIndex((r) => r.id === req.params.id)
    if (idx === -1) return apiError(res, 404, 'NOT_FOUND', 'reminder not found')
    list.splice(idx, 1)
    store.save()
    res.json({ deleted: true })
  })

  v1.get('/events', (_req, res) => {
    res.json({ events: store.getState().calendar_events })
  })

  v1.post('/events', (req, res) => {
    const { title, date, start_time, end_time, location, description } = req.body ?? {}
    if (typeof title !== 'string' || !title.trim() || typeof date !== 'string' || !date.trim()) {
      return apiError(res, 400, 'INVALID_INPUT', 'title and date are required')
    }
    store.touchTool('calendar_schedule')
    const event = store.addCalendarEvent({ title, date, start_time, end_time, location, description })
    res.status(201).json({ event })
  })

  v1.delete('/events/:id', (req, res) => {
    const list = store.getState().calendar_events
    const idx = list.findIndex((e) => e.id === req.params.id)
    if (idx === -1) return apiError(res, 404, 'NOT_FOUND', 'event not found')
    list.splice(idx, 1)
    store.save()
    res.json({ deleted: true })
  })

  // Notifications (#73)
  v1.get('/notifications', (_req, res) => {
    const items = store.getState().notifications
    res.json({ notifications: items, unread: items.filter((n) => !n.read).length })
  })

  v1.post('/notifications', (req, res) => {
    const { title, body, source = 'system', level = 'info' } = req.body ?? {}
    if (typeof title !== 'string' || !title.trim()) return apiError(res, 400, 'INVALID_INPUT', 'title is required')
    const notification = store.addNotification({ title: title.trim(), body: String(body || ''), source, level })
    res.status(201).json({ notification })
  })

  v1.post('/notifications/read-all', (_req, res) => {
    store.markAllNotificationsRead()
    res.json({ ok: true })
  })

  v1.patch('/notifications/:id', (req, res) => {
    const updated = store.markNotificationRead(String(req.params.id), req.body?.read !== false)
    if (!updated) return apiError(res, 404, 'NOT_FOUND', 'notification not found')
    res.json({ notification: updated })
  })

  v1.delete('/notifications', (_req, res) => {
    store.clearNotifications()
    res.json({ cleared: true })
  })

  // Voice TTS endpoint (returns 204 when server-side Piper binary is absent so SpeechSink degrades cleanly without console errors)
  v1.post('/voice/tts', (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
    if (!text) {
      return apiError(res, 400, 'INVALID_INPUT', 'text must be a non-empty string')
    }
    res.setHeader('X-Nexus-TTS', 'unavailable')
    res.status(204).end()
  })

  // Proactive Engine (#75)
  v1.get('/proactive', (_req, res) => {
    res.json({ proactive: store.getState().proactive })
  })

  v1.post('/proactive/scan', (_req, res) => {
    const result = store.runProactiveScan()
    res.json({ ...result, proactive: store.getState().proactive })
  })

  v1.post('/proactive/toggle', (req, res) => {
    const enabled = Boolean(req.body?.enabled)
    res.json({ proactive: store.setProactiveEnabled(enabled) })
  })

  // Devices & Companion Pairing (#69, #70)
  v1.get('/devices', (_req, res) => {
    res.json({ devices: store.getState().devices, pairings: store.getState().pairings })
  })

  v1.patch('/devices/:id', (req, res) => {
    const updated = store.updateDevice(String(req.params.id), {
      ...(typeof req.body?.power === 'boolean' ? { power: req.body.power } : {}),
      ...(typeof req.body?.level === 'number' ? { level: req.body.level } : {}),
    })
    if (!updated) return apiError(res, 404, 'NOT_FOUND', 'device not found')
    res.json({ device: updated })
  })

  v1.post('/devices/scenes/:scene', (req, res) => {
    const scene = String(req.params.scene)
    if (scene !== 'focus' && scene !== 'night' && scene !== 'away') {
      return apiError(res, 400, 'INVALID_INPUT', 'scene must be focus, night, or away')
    }
    const devices = store.applyDeviceScene(scene)
    res.json({ scene, devices })
  })

  v1.post('/devices/pair', (req, res) => {
    const name = typeof req.body?.device_name === 'string' ? req.body.device_name : 'Companion Phone'
    const platform =
      req.body?.platform === 'ios' || req.body?.platform === 'desktop' ? req.body.platform : 'android'
    const pairing = store.createPairing(name, platform)
    res.status(201).json({ pairing })
  })

  v1.post('/devices/pair/confirm', (req, res) => {
    const code = String(req.body?.code || '').trim()
    const pairing = store.confirmPairing(code)
    if (!pairing) return apiError(res, 404, 'NOT_FOUND', 'pairing code not found')
    res.json({ pairing, devices: store.getState().devices })
  })

  // Mail / Workspace Mailbox (#71)
  v1.get('/mail', (req, res) => {
    const folder = typeof req.query.folder === 'string' ? req.query.folder : 'all'
    const all = store.getState().mail
    const messages = folder === 'all' ? all : all.filter((m) => m.folder === folder)
    const unread = all.filter((m) => m.folder === 'inbox' && !m.read).length
    res.json({ messages, unread })
  })

  v1.post('/mail/send', (req, res) => {
    const { to, subject, body } = req.body ?? {}
    if (typeof to !== 'string' || !to.trim() || typeof subject !== 'string' || !subject.trim()) {
      return apiError(res, 400, 'INVALID_INPUT', 'to and subject are required')
    }
    const message = store.sendMail({ to, subject, body: typeof body === 'string' ? body : '' })
    res.status(201).json({ message })
  })

  v1.patch('/mail/:id', (req, res) => {
    const updated = store.patchMail(String(req.params.id), {
      ...(typeof req.body?.read === 'boolean' ? { read: req.body.read } : {}),
      ...(req.body?.folder ? { folder: req.body.folder } : {}),
    })
    if (!updated) return apiError(res, 404, 'NOT_FOUND', 'message not found')
    res.json({ message: updated })
  })

  v1.delete('/mail/:id', (req, res) => {
    const ok = store.deleteMail(String(req.params.id))
    if (!ok) return apiError(res, 404, 'NOT_FOUND', 'message not found')
    res.json({ deleted: true })
  })

  // Document Export (#72 — real binary PDF, DOCX, XLSX, PPTX, MD)
  v1.post('/documents/export', (req, res) => {
    const formatRaw = String(req.body?.format || 'pdf').toLowerCase()
    const format: ExportFormat = ['pdf', 'docx', 'xlsx', 'pptx', 'md'].includes(formatRaw)
      ? (formatRaw as ExportFormat)
      : 'pdf'
    const title = String(req.body?.title || 'Nexus Document').trim() || 'Nexus Document'
    const body = typeof req.body?.body === 'string' ? req.body.body : undefined
    const rows = Array.isArray(req.body?.rows) ? (req.body.rows as string[][]) : undefined
    const slides = Array.isArray(req.body?.slides)
      ? (req.body.slides as Array<{ heading: string; bullets: string[] }>)
      : undefined
    const saveToFiles = Boolean(req.body?.save_to_files)

    store.touchTool('document_create')
    const { buffer, mime, extension } = exportDocument({ format, title, body, rows, slides })
    const safeStem = title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'document'
    const filename = `${safeStem}.${extension}`

    if (saveToFiles) {
      const root = store.getState().settings.artifact_root
      const target = resolveSafeFilePath(root, filename)
      fs.writeFileSync(target, buffer)
      return res.json({
        saved: true,
        filename,
        mime,
        bytes: buffer.length,
        base64: buffer.toString('base64'),
      })
    }

    res.setHeader('Content-Type', mime)
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(buffer)
  })

  app.use('/api/v1', v1)

  // Background proactive monitor interval (#75)
  const proactiveTimer = setInterval(() => {
    if (store.getState().proactive.enabled) {
      store.runProactiveScan()
    }
  }, 60_000)
  proactiveTimer.unref()

  // WebSocket handling strictly on /api/v1/ws
  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || '127.0.0.1'}`)
    if (reqUrl.pathname !== '/api/v1/ws') {
      socket.destroy()
      return
    }
    const sessionId = reqUrl.searchParams.get('session_id') || ''
    if (!UUID_RE.test(sessionId)) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
      socket.destroy()
      return
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, sessionId)
    })
  })

  wss.on('connection', (ws: WebSocket, sessionId: string) => {
    let set = sessionSockets.get(sessionId)
    if (!set) {
      set = new Set()
      sessionSockets.set(sessionId, set)
    }
    set.add(ws)

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; session_id?: string; run_id?: string | null; data?: Record<string, unknown> }
        if (msg.session_id !== sessionId) return
        if (msg.type === 'wm.state' && msg.data) {
          sessionWmState.set(sessionId, msg.data)
        } else if (msg.type === 'ui.command.ack' && msg.data?.command_id) {
          const id = String(msg.data.command_id)
          const pending = pendingUiAcks.get(id)
          if (pending) {
            clearTimeout(pending.timer)
            pendingUiAcks.delete(id)
            if (msg.data.wm_state && typeof msg.data.wm_state === 'object') {
              sessionWmState.set(sessionId, msg.data.wm_state as Record<string, unknown>)
            }
            pending.resolve(msg.data)
          }
        }
      } catch {
        // ignore malformed frames
      }
    })

    ws.on('close', () => {
      const s = sessionSockets.get(sessionId)
      if (s) {
        s.delete(ws)
        if (s.size === 0) sessionSockets.delete(sessionId)
      }
    })
  })

  // Product website mounting (/website -> ./website/index.html)
  const websiteRoot = path.resolve(process.cwd(), 'website')
  app.use('/website', (req, res, next) => {
    if (req.originalUrl === '/website' || req.originalUrl.startsWith('/website?')) {
      const suffix = req.originalUrl.slice('/website'.length)
      res.redirect(301, `/website/${suffix}`)
      return
    }
    next()
  })
  app.use('/website', express.static(websiteRoot))

  // Frontend mounting (Vite middleware in dev, dist static in prod)
  const frontendRoot = path.resolve(process.cwd(), 'apps/shell/frontend')
  if (!IS_PROD) {
    const frontendRequire = createRequire(path.join(frontendRoot, 'package.json'))
    const viteEntry = frontendRequire.resolve('vite')
    const { createServer: createViteServer } = (await import(pathToFileURL(viteEntry).href)) as {
      createServer: (opts: Record<string, unknown>) => Promise<{ middlewares: express.RequestHandler }>
    }
    const vite = await createViteServer({
      configFile: path.join(frontendRoot, 'vite.config.ts'),
      root: frontendRoot,
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distDir = path.join(frontendRoot, 'dist')
    app.use(express.static(distDir))
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }

  server.listen(PORT, HOST, () => {
    console.log(`Nexus OS full-stack runtime listening on http://${HOST}:${PORT}`)
  })
}

void startServer()
