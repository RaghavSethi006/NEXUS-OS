import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export type ToolScope = 'read' | 'mutate' | 'network'
export type ToolPolicy = 'auto_approve' | 'approval_required' | 'denied'
export type ToolRisk = 'read_only' | 'reversible_write' | 'sensitive' | 'destructive'

export interface StoredTool {
  tool_id: string
  version: string
  capability_group: string
  description: string
  risk: ToolRisk
  side_effect: boolean
  native: boolean
  availability: string
  scope: ToolScope
  base_policy: ToolPolicy
  policy_locked: boolean
  require_approval: boolean
  last_used_at: string | null
}

export interface EngineSettingsRecord {
  model_provider: string
  model_name: string
  model_base_url: string
  model_timeout_seconds: number
  model_api_key: string
  artifact_root: string
  approved_roots: string[]
  auto_approve_reversible_write: boolean
  auto_approve_network_tools: boolean
  approval_ttl_seconds: number
  retrieval_mode: 'live' | 'fixtures'
  search_provider: 'duckduckgo-google' | 'google-duckduckgo' | 'google' | 'duckduckgo'
  google_live_enabled: boolean
  retrieval_api_token: string
}

export interface WorkspaceRecord {
  id: string
  name: string
  layout: Record<string, unknown>
  created_at: string
  updated_at: string
}

export type MemoryTier = 'M2' | 'M3' | 'M4' | 'M5'
export type MemorySensitivity = 'normal' | 'sensitive'

export interface MemoryItem {
  memory_id: string
  tier: MemoryTier
  kind: 'episode' | 'fact' | 'preference' | 'procedure' | 'artifact'
  title: string
  content: string
  user_id: string
  workspace_id: string | null
  session_id: string | null
  provenance_refs: string[]
  confidence: number
  importance: number
  sensitivity: MemorySensitivity
  pinned: boolean
  revision: number
  valid_from: string
  valid_to: string | null
  superseded_by: string | null
  status: 'active' | 'forgotten' | 'superseded'
  content_hash: string
  created_at: string
  updated_at: string
}

export interface MemoryProposalRecord {
  proposal_id: string
  source_request_id: string | null
  tier: MemoryTier
  kind: MemoryItem['kind']
  title: string
  content: string
  operation: 'create' | 'update' | 'supersede'
  provenance_refs: string[]
  confidence: number
  sensitivity: MemorySensitivity
  status: 'pending' | 'approved' | 'rejected'
  reason: string
  created_at: string
  reviewed_at: string | null
}

export interface IdentityField {
  field_key: string
  value: string
  origin: 'user_explicit' | 'inferred'
  confidence: number
  sensitivity: MemorySensitivity
  evidence_refs: string[]
  approved_at: string | null
  updated_at: string
}

export interface MemoryEventRecord {
  event_id: string
  action: 'create' | 'update' | 'supersede' | 'forget' | 'review' | 'index' | 'repair'
  target_id: string
  detail: string
  ts: string
}

export interface ReminderItem {
  id: string
  title: string
  due_at: string
  priority: 'low' | 'normal' | 'high' | 'urgent'
  completed: boolean
  notes: string
  created_at: string
}

export interface CalendarEventItem {
  id: string
  title: string
  date: string // YYYY-MM-DD
  start_time: string // HH:MM
  end_time: string // HH:MM
  location: string
  description: string
  created_at: string
}

export interface NotificationItem {
  id: string
  title: string
  body: string
  source: 'agent' | 'system' | 'reminder' | 'memory' | 'tools' | 'proactive'
  level: 'info' | 'action' | 'error'
  read: boolean
  created_at: string
}

export interface ProactiveConfig {
  enabled: boolean
  interval_seconds: number
  last_run_at: string | null
  last_summary: string
}

export interface DeviceItem {
  id: string
  name: string
  kind: 'light' | 'thermostat' | 'plug' | 'companion'
  room: string
  power: boolean
  level?: number // brightness % or target °C
  status_label: string
  updated_at: string
}

export interface PairingRecord {
  code: string
  device_name: string
  platform: 'android' | 'ios' | 'desktop'
  status: 'pending' | 'paired'
  created_at: string
  expires_at: string
}

export interface MailMessage {
  id: string
  folder: 'inbox' | 'sent' | 'archive'
  from: string
  to: string
  subject: string
  body: string
  read: boolean
  created_at: string
}

export interface PersistedState {
  settings: EngineSettingsRecord
  tools: StoredTool[]
  workspaces: Record<string, WorkspaceRecord>
  memories: MemoryItem[]
  memory_proposals: MemoryProposalRecord[]
  identity_fields: IdentityField[]
  memory_events: MemoryEventRecord[]
  index_mode: 'fts' | 'like-fallback'
  last_index_rebuild_at: string
  reminders: ReminderItem[]
  calendar_events: CalendarEventItem[]
  notifications: NotificationItem[]
  proactive: ProactiveConfig
  devices: DeviceItem[]
  pairings: PairingRecord[]
  mail: MailMessage[]
}

export const DATA_DIR = path.resolve(process.cwd(), '.nexus-data')
export const DEFAULT_ARTIFACT_ROOT = path.join(DATA_DIR, 'artifacts')
const STATE_FILE = path.join(DATA_DIR, 'state.json')

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex')
}

function nowIso(): string {
  return new Date().toISOString()
}

function todayDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function defaultTools(): StoredTool[] {
  return [
    {
      tool_id: 'system_diagnostics',
      version: '1',
      capability_group: 'desktop.system',
      description: 'Return structured local health observations (platform, runtime, storage, engine).',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'read',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'file_search',
      version: '1',
      capability_group: 'desktop.files',
      description: 'Search approved roots for file-pattern matches and return metadata references.',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'read',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'memory_lookup',
      version: '1',
      capability_group: 'knowledge.memory',
      description: 'Retrieve ranked memory references for a scoped query.',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'read',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'memory_save',
      version: '1',
      capability_group: 'knowledge.memory',
      description: 'Persist a validated memory record reference created by the memory validator.',
      risk: 'reversible_write',
      side_effect: true,
      native: false,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'document_read',
      version: '1',
      capability_group: 'documents',
      description: 'Extract text/evidence references from a registered artifact.',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'read',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'document_create',
      version: '1',
      capability_group: 'documents',
      description: 'Create an artifact under an approved destination and return its reference.',
      risk: 'reversible_write',
      side_effect: true,
      native: false,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'search_web',
      version: '1',
      capability_group: 'network.web',
      description: 'Search public webpages for source URLs and excerpts.',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'network',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'fetch_page',
      version: '1',
      capability_group: 'network.web',
      description: 'Read bounded text from a public webpage.',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'network',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'open_application',
      version: '1',
      capability_group: 'desktop.system',
      description: 'Ask the desktop core to open a resolved application target.',
      risk: 'reversible_write',
      side_effect: true,
      native: true,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'close_application',
      version: '1',
      capability_group: 'desktop.system',
      description: 'Close an application on the desktop.',
      risk: 'reversible_write',
      side_effect: true,
      native: true,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'fullscreen_application',
      version: '1',
      capability_group: 'desktop.system',
      description: 'Show an application fullscreen.',
      risk: 'reversible_write',
      side_effect: true,
      native: true,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'tidy_desktop',
      version: '1',
      capability_group: 'desktop.system',
      description: 'Pack the open widgets on the desktop grid.',
      risk: 'reversible_write',
      side_effect: true,
      native: true,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'weather_report',
      version: '1',
      capability_group: 'desktop.info',
      description: 'Fetch current weather report and daily forecast for a location.',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'network',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'reminder_create',
      version: '1',
      capability_group: 'desktop.automations',
      description: 'Schedule a timed reminder with title, due timestamp, and priority.',
      risk: 'reversible_write',
      side_effect: true,
      native: false,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'calendar_schedule',
      version: '1',
      capability_group: 'desktop.automations',
      description: 'Schedule an event on the calendar with start and end times.',
      risk: 'reversible_write',
      side_effect: true,
      native: false,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'media_control',
      version: '1',
      capability_group: 'desktop.media',
      description: 'Control desktop ambient media playback (play, pause, next, prev, mute).',
      risk: 'reversible_write',
      side_effect: true,
      native: false,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'file_control',
      version: '1',
      capability_group: 'desktop.files',
      description: 'Read, write, append, or delete workspace files under approved roots.',
      risk: 'reversible_write',
      side_effect: true,
      native: false,
      availability: 'enabled',
      scope: 'mutate',
      base_policy: 'approval_required',
      policy_locked: true,
      require_approval: false,
      last_used_at: null,
    },
    {
      tool_id: 'screen_inspect',
      version: '1',
      capability_group: 'desktop.system',
      description: 'Inspect open widgets, active workspace page, and focus state on the Nexus grid.',
      risk: 'read_only',
      side_effect: false,
      native: false,
      availability: 'enabled',
      scope: 'read',
      base_policy: 'auto_approve',
      policy_locked: false,
      require_approval: false,
      last_used_at: null,
    },
  ]
}

function defaultState(): PersistedState {
  const ts = nowIso()
  const today = todayDate()
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim())
  const memories: MemoryItem[] = [
    {
      memory_id: 'mem-shell-design',
      tier: 'M3',
      kind: 'fact',
      title: 'Quiet Terminal visual grammar',
      content:
        'Nexus OS uses warm Paper (#F4F1EA) and Ink (#111413) surfaces with JetBrains Mono metrics, Inter reading prose, and a single teal accent.',
      user_id: 'local',
      workspace_id: null,
      session_id: null,
      provenance_refs: ['doc:apps/shell/frontend/DESIGN.md'],
      confidence: 0.98,
      importance: 0.9,
      sensitivity: 'normal',
      pinned: true,
      revision: 1,
      valid_from: ts,
      valid_to: null,
      superseded_by: null,
      status: 'active',
      content_hash: sha256('Quiet Terminal visual grammar'),
      created_at: ts,
      updated_at: ts,
    },
    {
      memory_id: 'mem-grid-shortcuts',
      tier: 'M4',
      kind: 'procedure',
      title: 'Desktop tiling & virtual workspaces',
      content:
        'Use Mod+K for Spotlight, Mod+1..9 to switch workspaces, Mod+Shift+1..9 to move the focused window, Mod+Arrow to navigate tiles, and Mod+Space to float/tile.',
      user_id: 'local',
      workspace_id: null,
      session_id: null,
      provenance_refs: ['doc:docs/keyboard-bindings.md'],
      confidence: 0.95,
      importance: 0.85,
      sensitivity: 'normal',
      pinned: true,
      revision: 1,
      valid_from: ts,
      valid_to: null,
      superseded_by: null,
      status: 'active',
      content_hash: sha256('Desktop tiling & virtual workspaces'),
      created_at: ts,
      updated_at: ts,
    },
    {
      memory_id: 'mem-retrieval-policy',
      tier: 'M3',
      kind: 'preference',
      title: 'Approval-gated network & file writes',
      content:
        'Mutating workspace writes and external actions can prompt for human confirmation through the C5 InterruptPanel before executing.',
      user_id: 'local',
      workspace_id: null,
      session_id: null,
      provenance_refs: ['system:policy'],
      confidence: 0.92,
      importance: 0.8,
      sensitivity: 'normal',
      pinned: false,
      revision: 1,
      valid_from: ts,
      valid_to: null,
      superseded_by: null,
      status: 'active',
      content_hash: sha256('Approval-gated network & file writes'),
      created_at: ts,
      updated_at: ts,
    },
  ]

  const memory_proposals: MemoryProposalRecord[] = [
    {
      proposal_id: 'prop-focus-mode',
      source_request_id: null,
      tier: 'M3',
      kind: 'preference',
      title: 'Prefer compact telemetry cards in main workspace',
      content:
        'User keeps clock, browser, notes, and system diagnostics visible on the primary desktop grid for quick glances.',
      operation: 'create',
      provenance_refs: ['session:initial-layout'],
      confidence: 0.78,
      sensitivity: 'normal',
      status: 'pending',
      reason: 'inferred layout habit awaiting review',
      created_at: ts,
      reviewed_at: null,
    },
  ]

  const identity_fields: IdentityField[] = [
    {
      field_key: 'display_name',
      value: 'Nexus Operator',
      origin: 'user_explicit',
      confidence: 1,
      sensitivity: 'normal',
      evidence_refs: ['settings:local'],
      approved_at: ts,
      updated_at: ts,
    },
    {
      field_key: 'default_location',
      value: 'San Francisco',
      origin: 'user_explicit',
      confidence: 0.95,
      sensitivity: 'normal',
      evidence_refs: ['weather:default'],
      approved_at: ts,
      updated_at: ts,
    },
    {
      field_key: 'timezone',
      value: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      origin: 'inferred',
      confidence: 0.9,
      sensitivity: 'normal',
      evidence_refs: ['runtime:intl'],
      approved_at: null,
      updated_at: ts,
    },
  ]

  return {
    settings: {
      model_provider: hasGemini ? 'gemini' : 'none',
      model_name: hasGemini ? 'gemini-4-hydrogen' : 'local-nlu',
      model_base_url: hasGemini ? 'https://generativelanguage.googleapis.com' : '',
      model_timeout_seconds: 30,
      model_api_key: '',
      artifact_root: DEFAULT_ARTIFACT_ROOT,
      approved_roots: [DEFAULT_ARTIFACT_ROOT],
      auto_approve_reversible_write: false,
      auto_approve_network_tools: false,
      approval_ttl_seconds: 120,
      retrieval_mode: (process.env.VITE_BROWSER_RETRIEVAL as 'live' | 'fixtures') || 'live',
      search_provider: 'duckduckgo-google',
      google_live_enabled: false,
      retrieval_api_token: process.env.NEXUS_API_TOKEN || '',
    },
    tools: defaultTools(),
    workspaces: {},
    memories,
    memory_proposals,
    identity_fields,
    memory_events: [
      {
        event_id: 'mev-boot',
        action: 'index',
        target_id: 'memory_index',
        detail: 'Initialized canonical memory store (3 seeded records, 1 pending proposal)',
        ts,
      },
    ],
    index_mode: 'fts',
    last_index_rebuild_at: ts,
    reminders: [
      {
        id: 'rem-review-memory',
        title: 'Review pending memory proposals',
        due_at: `${today}T17:00`,
        priority: 'normal',
        completed: false,
        notes: 'Open the Memory widget [m] to approve or reject inferred habits.',
        created_at: ts,
      },
      {
        id: 'rem-explore-workspaces',
        title: 'Organize apps across virtual desktops',
        due_at: `${today}T18:30`,
        priority: 'low',
        completed: false,
        notes: 'Try Mod+2 or Mod+Shift+Right to tile workspaces.',
        created_at: ts,
      },
    ],
    calendar_events: [
      {
        id: 'evt-daily-brief',
        title: 'Daily Briefing & Workspace Check-in',
        date: today,
        start_time: '09:30',
        end_time: '10:00',
        location: 'Nexus Desk',
        description: 'Review schedule, weather briefing, and active agent runs.',
        created_at: ts,
      },
    ],
    notifications: [
      {
        id: 'notif-engine-online',
        title: 'Nexus Engine Live',
        body: hasGemini
          ? 'Connected to local engine server with Gemini reasoning and live retrieval.'
          : 'Connected to local engine server (deterministic NLU mode active).',
        source: 'system',
        level: 'info',
        read: false,
        created_at: ts,
      },
    ],
    proactive: {
      enabled: true,
      interval_seconds: 60,
      last_run_at: ts,
      last_summary: 'Proactive watcher armed for due reminders and pending memory reviews.',
    },
    devices: [
      {
        id: 'dev-desk-lamp',
        name: 'Studio Desk Lamp',
        kind: 'light',
        room: 'Workspace',
        power: true,
        level: 72,
        status_label: 'Warm white · 72%',
        updated_at: ts,
      },
      {
        id: 'dev-thermostat',
        name: 'Office Thermostat',
        kind: 'thermostat',
        room: 'Workspace',
        power: true,
        level: 21,
        status_label: '21°C · Eco cool',
        updated_at: ts,
      },
      {
        id: 'dev-monitor-plug',
        name: 'Dock Power Strip',
        kind: 'plug',
        room: 'Bench',
        power: true,
        status_label: 'Online · 42W',
        updated_at: ts,
      },
      {
        id: 'dev-companion-phone',
        name: 'Nexus Connect Mobile',
        kind: 'companion',
        room: 'Bridge',
        power: false,
        status_label: 'Awaiting QR / PIN pair',
        updated_at: ts,
      },
    ],
    pairings: [],
    mail: [
      {
        id: 'mail-welcome',
        folder: 'inbox',
        from: 'nexus-runtime@local.workspace',
        to: 'operator@local.workspace',
        subject: 'Workspace Digest & Quick Reference',
        body: [
          'Welcome to your local Nexus OS workspace mailbox.',
          '',
          '- Press Mod+K or / to summon Spotlight.',
          '- Press Mod+\\ to drop the Scratchpad quick console.',
          '- Use Documents [d] to draft reports, sheets, or slides and export real PDF, DOCX, XLSX, or PPTX files.',
        ].join('\n'),
        read: false,
        created_at: ts,
      },
      {
        id: 'mail-proactive-brief',
        folder: 'inbox',
        from: 'proactive-engine@local.workspace',
        to: 'operator@local.workspace',
        subject: 'Daily Briefing: 1 scheduled event & 2 open reminders',
        body: 'Today includes "Daily Briefing & Workspace Check-in" (09:30–10:00) and 1 pending memory proposal awaiting review in Memory [m].',
        read: false,
        created_at: ts,
      },
    ],
  }
}

function seedArtifacts(root: string): void {
  fs.mkdirSync(root, { recursive: true })
  const files: Record<string, string> = {
    'welcome.md': [
      '# Nexus OS Workspace Artifacts',
      '',
      'This directory is your live workspace root (`' + root + '`).',
      'Files created by the Files widget, Notes export, or the AI agent are persisted on disk here.',
      '',
      '## Quick Commands',
      '- Press `Mod+K` (or `/`) to summon Spotlight and run commands.',
      '- Press `Mod+1..9` to switch virtual desktops.',
      '- Open `memory [m]` to inspect M2–M5 records and C8 proposals.',
    ].join('\n'),
    'architecture-notes.md': [
      '# Nexus OS Architecture Summary',
      '',
      '- **Shell**: React 19 grid window manager (`6x4` / `8x5` / `10x6`) with virtual desktops.',
      '- **Engine**: Express + WebSocket `/api/v1` runtime with approval-gated tool execution.',
      '- **Memory**: Scoped M2–M5 records with C8 validation proposals and identity profile.',
    ].join('\n'),
    'todo.txt': [
      '[ ] Inspect live telemetry in System Monitor',
      '[ ] Try live web search inside Browser or Spotlight',
      '[ ] Enable optional Vision hand gestures in [v] Vision widget',
    ].join('\n'),
  }
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name)
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, content, 'utf8')
    }
  }
}

export class EngineStore {
  private state: PersistedState

  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    this.state = this.load()
    seedArtifacts(this.state.settings.artifact_root)
    this.save()
  }

  private load(): PersistedState {
    const base = defaultState()
    if (!fs.existsSync(STATE_FILE)) return base
    try {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<PersistedState>
      const mergedTools = base.tools.map((def) => {
        const existing = parsed.tools?.find((t) => t.tool_id === def.tool_id)
        return existing ? { ...def, require_approval: Boolean(existing.require_approval), last_used_at: existing.last_used_at ?? def.last_used_at } : def
      })
      return {
        ...base,
        ...parsed,
        settings: { ...base.settings, ...(parsed.settings ?? {}) },
        tools: mergedTools,
        workspaces: parsed.workspaces ?? base.workspaces,
        memories: parsed.memories ?? base.memories,
        memory_proposals: parsed.memory_proposals ?? base.memory_proposals,
        identity_fields: parsed.identity_fields ?? base.identity_fields,
        memory_events: parsed.memory_events ?? base.memory_events,
        reminders: parsed.reminders ?? base.reminders,
        calendar_events: parsed.calendar_events ?? base.calendar_events,
        notifications: parsed.notifications ?? base.notifications,
        proactive: { ...base.proactive, ...(parsed.proactive ?? {}) },
        devices: parsed.devices ?? base.devices,
        pairings: parsed.pairings ?? base.pairings,
        mail: parsed.mail ?? base.mail,
      }
    } catch {
      return base
    }
  }

  save(): void {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = `${STATE_FILE}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8')
    fs.renameSync(tmp, STATE_FILE)
  }

  getState(): PersistedState {
    return this.state
  }

  // --- Settings & Tools ---

  effectiveToolPolicy(tool: StoredTool): ToolPolicy {
    if (tool.availability !== 'enabled') return 'denied'
    if (tool.require_approval) return 'approval_required'
    if (tool.scope === 'mutate' && this.state.settings.auto_approve_reversible_write && tool.risk === 'reversible_write') {
      return 'auto_approve'
    }
    if (tool.scope === 'network' && this.state.settings.auto_approve_network_tools) {
      return 'auto_approve'
    }
    return tool.base_policy
  }

  toolView(tool: StoredTool) {
    const policy = this.effectiveToolPolicy(tool)
    return {
      tool_id: tool.tool_id,
      version: tool.version,
      capability_group: tool.capability_group,
      description: tool.description,
      risk: tool.risk,
      side_effect: tool.side_effect,
      native: tool.native,
      availability: tool.availability,
      scope: tool.scope,
      policy,
      require_approval: tool.require_approval,
      policy_locked: tool.policy_locked,
      last_used_at: tool.last_used_at,
    }
  }

  listTools() {
    return this.state.tools.map((t) => this.toolView(t))
  }

  touchTool(toolId: string): void {
    const tool = this.state.tools.find((t) => t.tool_id === toolId)
    if (tool) {
      tool.last_used_at = nowIso()
      this.save()
    }
  }

  setToolRequireApproval(toolId: string, requireApproval: boolean) {
    const tool = this.state.tools.find((t) => t.tool_id === toolId)
    if (!tool) return null
    if (!tool.policy_locked) {
      tool.require_approval = requireApproval
      this.save()
    }
    return this.toolView(tool)
  }

  settingsView() {
    const s = this.state.settings
    const ENV_KEY_BY_PROVIDER: Record<string, string | undefined> = {
      gemini: process.env.GEMINI_API_KEY,
      openai: process.env.OPENAI_API_KEY,
      anthropic: process.env.ANTHROPIC_API_KEY,
      openrouter: process.env.OPENROUTER_API_KEY,
      groq: process.env.GROQ_API_KEY,
      deepseek: process.env.DEEPSEEK_API_KEY,
      mistral: process.env.MISTRAL_API_KEY,
      together: process.env.TOGETHER_API_KEY,
      xai: process.env.XAI_API_KEY,
    }
    const hasEnvKey = Boolean(ENV_KEY_BY_PROVIDER[s.model_provider]?.trim())
    const hasKey = Boolean(s.model_api_key?.trim()) || hasEnvKey
    const isLocalHostUrl = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/i.test(
      s.model_base_url || '',
    )
    const LOCAL_ONLY_PROVIDERS = new Set(['none', 'ollama', 'lmstudio', 'llamacpp', 'vllm'])
    const modelAvailable =
      LOCAL_ONLY_PROVIDERS.has(s.model_provider) ||
      (s.model_provider === 'custom' && (hasKey || isLocalHostUrl)) ||
      hasKey
    return {
      model_provider: s.model_provider,
      model_name: s.model_name,
      model_base_url: s.model_base_url,
      model_timeout_seconds: s.model_timeout_seconds,
      has_model_api_key: hasKey,
      model_available: modelAvailable,
      artifact_root: s.artifact_root,
      approved_roots: s.approved_roots,
      auto_approve_reversible_write: s.auto_approve_reversible_write,
      auto_approve_network_tools: s.auto_approve_network_tools,
      approval_ttl_seconds: s.approval_ttl_seconds,
      retrieval_mode: s.retrieval_mode,
      search_provider: s.search_provider,
      google_live_enabled: s.google_live_enabled,
      has_retrieval_token: Boolean(s.retrieval_api_token),
      ...(s.model_provider !== 'none' && !modelAvailable
        ? { notice: `${s.model_provider} needs an API key; runs fall back to local NLU until set` }
        : {}),
    }
  }

  updateSettings(patch: Partial<EngineSettingsRecord>) {
    const s = this.state.settings
    if (patch.model_provider !== undefined) s.model_provider = String(patch.model_provider).trim().toLowerCase()
    if (patch.model_name !== undefined && String(patch.model_name).trim()) s.model_name = String(patch.model_name).trim()
    if (patch.model_base_url !== undefined) s.model_base_url = String(patch.model_base_url).trim()
    if (patch.model_timeout_seconds !== undefined) s.model_timeout_seconds = Number(patch.model_timeout_seconds)
    if (patch.model_api_key !== undefined) s.model_api_key = String(patch.model_api_key)
    if (patch.retrieval_mode === 'live' || patch.retrieval_mode === 'fixtures') s.retrieval_mode = patch.retrieval_mode
    if (patch.search_provider !== undefined) s.search_provider = patch.search_provider
    if (patch.google_live_enabled !== undefined) s.google_live_enabled = Boolean(patch.google_live_enabled)
    if (patch.retrieval_api_token !== undefined) s.retrieval_api_token = String(patch.retrieval_api_token)
    if (patch.auto_approve_reversible_write !== undefined) {
      s.auto_approve_reversible_write = Boolean(patch.auto_approve_reversible_write)
    }
    if (patch.auto_approve_network_tools !== undefined) {
      s.auto_approve_network_tools = Boolean(patch.auto_approve_network_tools)
    }
    if (patch.approval_ttl_seconds !== undefined) {
      s.approval_ttl_seconds = Math.max(1, Math.min(86400, Number(patch.approval_ttl_seconds)))
    }
    if (patch.artifact_root !== undefined && String(patch.artifact_root).trim()) {
      const resolved = path.resolve(String(patch.artifact_root).trim())
      fs.mkdirSync(resolved, { recursive: true })
      s.artifact_root = resolved
      if (!s.approved_roots.includes(resolved)) {
        s.approved_roots = [resolved, ...s.approved_roots]
      }
    }
    if (Array.isArray(patch.approved_roots)) {
      const nextRoots: string[] = [s.artifact_root]
      for (const root of patch.approved_roots) {
        const resolved = path.resolve(String(root))
        if (!nextRoots.includes(resolved)) nextRoots.push(resolved)
      }
      s.approved_roots = nextRoots
    }
    this.save()
    return this.settingsView()
  }

  // --- Workspaces ---

  saveWorkspace(id: string, name: string, layout: Record<string, unknown>) {
    const ts = nowIso()
    const existing = this.state.workspaces[id]
    this.state.workspaces[id] = {
      id,
      name,
      layout,
      created_at: existing?.created_at ?? ts,
      updated_at: ts,
    }
    this.save()
    return this.state.workspaces[id]
  }

  getWorkspace(id: string): WorkspaceRecord | null {
    return this.state.workspaces[id] ?? null
  }

  // --- Notifications ---

  addNotification(input: Omit<NotificationItem, 'id' | 'read' | 'created_at'>): NotificationItem {
    const item: NotificationItem = {
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      ...input,
      read: false,
      created_at: nowIso(),
    }
    this.state.notifications.unshift(item)
    this.state.notifications = this.state.notifications.slice(0, 80)
    this.save()
    return item
  }

  markNotificationRead(id: string, read = true): NotificationItem | null {
    const item = this.state.notifications.find((n) => n.id === id)
    if (!item) return null
    item.read = read
    this.save()
    return item
  }

  markAllNotificationsRead(): void {
    for (const n of this.state.notifications) n.read = true
    this.save()
  }

  clearNotifications(): void {
    this.state.notifications = []
    this.save()
  }

  // --- Memory ---

  private pushMemoryEvent(action: MemoryEventRecord['action'], targetId: string, detail: string) {
    this.state.memory_events.unshift({
      event_id: `mev-${crypto.randomUUID().slice(0, 8)}`,
      action,
      target_id: targetId,
      detail,
      ts: nowIso(),
    })
    this.state.memory_events = this.state.memory_events.slice(0, 200)
  }

  memoryStats() {
    const active = this.state.memories.filter((m) => m.status === 'active')
    const byTier: Record<MemoryTier, number> = { M2: 0, M3: 0, M4: 0, M5: 0 }
    for (const m of active) byTier[m.tier] = (byTier[m.tier] || 0) + 1
    return {
      total: active.length,
      pinned: active.filter((m) => m.pinned).length,
      pending_proposals: this.state.memory_proposals.filter((p) => p.status === 'pending').length,
      identity_fields: this.state.identity_fields.length,
      by_tier: byTier,
      index_mode: this.state.index_mode,
      last_rebuild_at: this.state.last_index_rebuild_at,
    }
  }

  searchMemories(query = '', tier?: string, limit = 50) {
    const q = query.trim().toLowerCase()
    const terms = q.split(/\s+/).filter((t) => t.length >= 2)
    const items = this.state.memories
      .filter((m) => m.status === 'active')
      .filter((m) => (!tier || tier === 'ALL' ? true : m.tier === tier))
      .map((m) => {
        if (!q) return { item: m, score: m.pinned ? 1.5 : m.importance }
        const hay = `${m.title} ${m.content} ${m.kind} ${m.tier}`.toLowerCase()
        let hits = 0
        for (const t of terms) if (hay.includes(t)) hits += 1
        if (hay.includes(q)) hits += 2
        const relevance = terms.length > 0 ? hits / (terms.length + 2) : hits > 0 ? 1 : 0
        const score = 0.55 * relevance + 0.25 * m.importance + 0.1 * m.confidence + (m.pinned ? 0.15 : 0)
        return { item: m, score: relevance > 0 ? score : 0 }
      })
      .filter((entry) => (q ? entry.score > 0 : true))
      .sort((a, b) => Number(b.item.pinned) - Number(a.item.pinned) || b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.item)
    return items
  }

  getMemory(id: string): MemoryItem | null {
    return this.state.memories.find((m) => m.memory_id === id) ?? null
  }

  createMemory(input: {
    title: string
    content: string
    tier?: MemoryTier
    kind?: MemoryItem['kind']
    sensitivity?: MemorySensitivity
    pinned?: boolean
    provenance_refs?: string[]
    confidence?: number
    workspace_id?: string | null
    session_id?: string | null
  }): MemoryItem {
    const ts = nowIso()
    const item: MemoryItem = {
      memory_id: `mem-${crypto.randomUUID().slice(0, 8)}`,
      tier: input.tier ?? 'M3',
      kind: input.kind ?? 'fact',
      title: input.title.trim(),
      content: input.content.trim(),
      user_id: 'local',
      workspace_id: input.workspace_id ?? null,
      session_id: input.session_id ?? null,
      provenance_refs: input.provenance_refs?.length ? input.provenance_refs : ['user:explicit'],
      confidence: input.confidence ?? 0.95,
      importance: 0.8,
      sensitivity: input.sensitivity ?? 'normal',
      pinned: Boolean(input.pinned),
      revision: 1,
      valid_from: ts,
      valid_to: null,
      superseded_by: null,
      status: 'active',
      content_hash: sha256(input.content.trim()),
      created_at: ts,
      updated_at: ts,
    }
    this.state.memories.unshift(item)
    this.pushMemoryEvent('create', item.memory_id, `Created ${item.tier} ${item.kind}: ${item.title}`)
    this.save()
    return item
  }

  patchMemory(
    id: string,
    patch: Partial<Pick<MemoryItem, 'title' | 'content' | 'pinned' | 'sensitivity' | 'importance' | 'tier'>>,
  ): MemoryItem | null {
    const item = this.state.memories.find((m) => m.memory_id === id && m.status === 'active')
    if (!item) return null
    if (patch.title !== undefined) item.title = patch.title.trim()
    if (patch.content !== undefined) {
      item.content = patch.content.trim()
      item.content_hash = sha256(item.content)
      item.revision += 1
    }
    if (patch.pinned !== undefined) item.pinned = Boolean(patch.pinned)
    if (patch.sensitivity !== undefined) item.sensitivity = patch.sensitivity
    if (patch.importance !== undefined) item.importance = Math.max(0, Math.min(1, Number(patch.importance)))
    if (patch.tier !== undefined) item.tier = patch.tier
    item.updated_at = nowIso()
    this.pushMemoryEvent('update', item.memory_id, `Updated ${item.title} (rev ${item.revision})`)
    this.save()
    return item
  }

  forgetMemory(id: string): MemoryItem | null {
    const item = this.state.memories.find((m) => m.memory_id === id)
    if (!item) return null
    item.status = 'forgotten'
    item.valid_to = nowIso()
    item.updated_at = nowIso()
    this.pushMemoryEvent('forget', item.memory_id, `Forgot ${item.title}`)
    this.save()
    return item
  }

  proposeMemory(input: {
    title: string
    content: string
    tier?: MemoryTier
    kind?: MemoryItem['kind']
    provenance_refs?: string[]
    confidence?: number
    sensitivity?: MemorySensitivity
    source_request_id?: string | null
    reason?: string
  }): MemoryProposalRecord {
    const prop: MemoryProposalRecord = {
      proposal_id: `prop-${crypto.randomUUID().slice(0, 8)}`,
      source_request_id: input.source_request_id ?? null,
      tier: input.tier ?? 'M3',
      kind: input.kind ?? 'fact',
      title: input.title.trim(),
      content: input.content.trim(),
      operation: 'create',
      provenance_refs: input.provenance_refs?.length ? input.provenance_refs : ['agent:liaison'],
      confidence: input.confidence ?? 0.75,
      sensitivity: input.sensitivity ?? 'normal',
      status: 'pending',
      reason: input.reason ?? 'awaiting user review',
      created_at: nowIso(),
      reviewed_at: null,
    }
    this.state.memory_proposals.unshift(prop)
    this.pushMemoryEvent('review', prop.proposal_id, `Proposed ${prop.tier}: ${prop.title}`)
    this.save()
    return prop
  }

  reviewProposal(id: string, approve: boolean): { proposal: MemoryProposalRecord; memory?: MemoryItem } | null {
    const prop = this.state.memory_proposals.find((p) => p.proposal_id === id)
    if (!prop) return null
    prop.status = approve ? 'approved' : 'rejected'
    prop.reviewed_at = nowIso()
    let memory: MemoryItem | undefined
    if (approve) {
      memory = this.createMemory({
        title: prop.title,
        content: prop.content,
        tier: prop.tier,
        kind: prop.kind,
        provenance_refs: prop.provenance_refs,
        confidence: prop.confidence,
        sensitivity: prop.sensitivity,
      })
    } else {
      this.pushMemoryEvent('review', prop.proposal_id, `Rejected proposal: ${prop.title}`)
      this.save()
    }
    return { proposal: prop, memory }
  }

  patchIdentity(fieldKey: string, value: string, sensitivity: MemorySensitivity = 'normal'): IdentityField {
    const ts = nowIso()
    const existing = this.state.identity_fields.find((f) => f.field_key === fieldKey)
    if (existing) {
      existing.value = value
      existing.origin = 'user_explicit'
      existing.confidence = 1
      existing.sensitivity = sensitivity
      existing.approved_at = ts
      existing.updated_at = ts
      this.pushMemoryEvent('update', `identity:${fieldKey}`, `Updated identity field ${fieldKey}`)
      this.save()
      return existing
    }
    const created: IdentityField = {
      field_key: fieldKey,
      value,
      origin: 'user_explicit',
      confidence: 1,
      sensitivity,
      evidence_refs: ['user:explicit'],
      approved_at: ts,
      updated_at: ts,
    }
    this.state.identity_fields.push(created)
    this.pushMemoryEvent('create', `identity:${fieldKey}`, `Added identity field ${fieldKey}`)
    this.save()
    return created
  }

  rebuildMemoryIndex() {
    const before = this.state.memories.filter((m) => m.status === 'active').length
    this.state.index_mode = 'fts'
    this.state.last_index_rebuild_at = nowIso()
    this.pushMemoryEvent('rebuild' as MemoryEventRecord['action'], 'memory_index', `Rebuilt index over ${before} canonical records`)
    this.save()
    return {
      before_count: before,
      after_count: before,
      index_mode: this.state.index_mode,
      rebuilt_at: this.state.last_index_rebuild_at,
    }
  }

  // --- Reminders & Calendar ---

  addReminder(input: {
    title: string
    due_at: string
    priority?: ReminderItem['priority']
    notes?: string
  }): ReminderItem {
    const item: ReminderItem = {
      id: `rem-${crypto.randomUUID().slice(0, 8)}`,
      title: input.title.trim(),
      due_at: input.due_at,
      priority: input.priority ?? 'normal',
      completed: false,
      notes: input.notes?.trim() ?? '',
      created_at: nowIso(),
    }
    this.state.reminders.unshift(item)
    this.save()
    return item
  }

  addCalendarEvent(input: {
    title: string
    date: string
    start_time?: string
    end_time?: string
    location?: string
    description?: string
  }): CalendarEventItem {
    const item: CalendarEventItem = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      title: input.title.trim(),
      date: input.date,
      start_time: input.start_time ?? '09:00',
      end_time: input.end_time ?? '10:00',
      location: input.location?.trim() ?? '',
      description: input.description?.trim() ?? '',
      created_at: nowIso(),
    }
    this.state.calendar_events.push(item)
    this.save()
    return item
  }

  // --- Proactive Engine (#75) ---

  runProactiveScan(): { created: NotificationItem[]; summary: string; scanned_at: string } {
    const now = new Date()
    const nowMs = now.getTime()
    const created: NotificationItem[] = []

    const dueReminders = this.state.reminders.filter((r) => !r.completed && new Date(r.due_at).getTime() <= nowMs)
    for (const r of dueReminders) {
      const marker = `Reminder due: ${r.title}`
      const already = this.state.notifications.some((n) => n.title === marker && !n.read)
      if (!already) {
        created.push(
          this.addNotification({
            title: marker,
            body: r.notes || `Scheduled for ${r.due_at}`,
            source: 'proactive',
            level: r.priority === 'urgent' || r.priority === 'high' ? 'action' : 'info',
          }),
        )
      }
    }

    const pendingProps = this.state.memory_proposals.filter((p) => p.status === 'pending')
    if (pendingProps.length > 0) {
      const title = `${pendingProps.length} memory proposal${pendingProps.length === 1 ? '' : 's'} pending review`
      const already = this.state.notifications.some((n) => n.source === 'proactive' && n.title.includes('memory proposal'))
      if (!already) {
        created.push(
          this.addNotification({
            title,
            body: `Review "${pendingProps[0].title}" in Memory [m].`,
            source: 'proactive',
            level: 'info',
          }),
        )
      }
    }

    const scannedAt = now.toISOString()
    const summary =
      created.length > 0
        ? `Raised ${created.length} proactive alert(s) (${dueReminders.length} due reminders, ${pendingProps.length} pending proposals).`
        : `All clear (${dueReminders.length} due reminders, ${pendingProps.length} pending proposals).`

    this.state.proactive.last_run_at = scannedAt
    this.state.proactive.last_summary = summary
    this.save()
    return { created, summary, scanned_at: scannedAt }
  }

  setProactiveEnabled(enabled: boolean): ProactiveConfig {
    this.state.proactive.enabled = enabled
    this.save()
    return this.state.proactive
  }

  // --- Devices & Companion Pairing (#69, #70) ---

  updateDevice(id: string, patch: { power?: boolean; level?: number }): DeviceItem | null {
    const dev = this.state.devices.find((d) => d.id === id)
    if (!dev) return null
    if (typeof patch.power === 'boolean') dev.power = patch.power
    if (typeof patch.level === 'number') {
      dev.level = dev.kind === 'thermostat' ? Math.max(15, Math.min(28, patch.level)) : Math.max(0, Math.min(100, patch.level))
    }
    if (dev.kind === 'light') {
      dev.status_label = dev.power ? `Warm white · ${dev.level ?? 80}%` : 'Off'
    } else if (dev.kind === 'thermostat') {
      dev.status_label = dev.power ? `${dev.level ?? 21}°C · Active` : 'Standby'
    } else if (dev.kind === 'plug') {
      dev.status_label = dev.power ? 'Online · 42W' : 'Power cut'
    } else if (dev.kind === 'companion') {
      dev.status_label = dev.power ? 'Paired & listening' : 'Standby'
    }
    dev.updated_at = nowIso()
    this.save()
    return dev
  }

  applyDeviceScene(scene: 'focus' | 'night' | 'away'): DeviceItem[] {
    for (const dev of this.state.devices) {
      if (scene === 'focus') {
        if (dev.kind === 'light') this.updateDevice(dev.id, { power: true, level: 85 })
        if (dev.kind === 'thermostat') this.updateDevice(dev.id, { power: true, level: 20 })
        if (dev.kind === 'plug') this.updateDevice(dev.id, { power: true })
      } else if (scene === 'night') {
        if (dev.kind === 'light') this.updateDevice(dev.id, { power: true, level: 25 })
        if (dev.kind === 'thermostat') this.updateDevice(dev.id, { power: true, level: 18 })
      } else if (scene === 'away') {
        if (dev.kind === 'light' || dev.kind === 'plug') this.updateDevice(dev.id, { power: false })
        if (dev.kind === 'thermostat') this.updateDevice(dev.id, { power: true, level: 17 })
      }
    }
    return this.state.devices
  }

  createPairing(deviceName = 'Companion Phone', platform: PairingRecord['platform'] = 'android'): PairingRecord {
    const code = `${Math.floor(100 + Math.random() * 900)}-${Math.floor(100 + Math.random() * 900)}`
    const created = new Date()
    const expires = new Date(created.getTime() + 10 * 60_000)
    const rec: PairingRecord = {
      code,
      device_name: deviceName.trim() || 'Companion Phone',
      platform,
      status: 'pending',
      created_at: created.toISOString(),
      expires_at: expires.toISOString(),
    }
    this.state.pairings.unshift(rec)
    this.state.pairings = this.state.pairings.slice(0, 10)
    this.save()
    return rec
  }

  confirmPairing(code: string): PairingRecord | null {
    const rec = this.state.pairings.find((p) => p.code === code.trim())
    if (!rec) return null
    rec.status = 'paired'
    const companion = this.state.devices.find((d) => d.kind === 'companion')
    if (companion) {
      companion.power = true
      companion.name = rec.device_name
      companion.status_label = `Paired (${rec.platform})`
      companion.updated_at = nowIso()
    }
    this.save()
    return rec
  }

  // --- Mail (#71) ---

  sendMail(input: { to: string; subject: string; body: string }): MailMessage {
    const msg: MailMessage = {
      id: `mail-${crypto.randomUUID().slice(0, 8)}`,
      folder: 'sent',
      from: 'operator@local.workspace',
      to: input.to.trim(),
      subject: input.subject.trim(),
      body: input.body.trim(),
      read: true,
      created_at: nowIso(),
    }
    this.state.mail.unshift(msg)
    this.save()
    return msg
  }

  patchMail(id: string, patch: { read?: boolean; folder?: MailMessage['folder'] }): MailMessage | null {
    const msg = this.state.mail.find((m) => m.id === id)
    if (!msg) return null
    if (typeof patch.read === 'boolean') msg.read = patch.read
    if (patch.folder && ['inbox', 'sent', 'archive'].includes(patch.folder)) msg.folder = patch.folder
    this.save()
    return msg
  }

  deleteMail(id: string): boolean {
    const idx = this.state.mail.findIndex((m) => m.id === id)
    if (idx === -1) return false
    this.state.mail.splice(idx, 1)
    this.save()
    return true
  }
}
