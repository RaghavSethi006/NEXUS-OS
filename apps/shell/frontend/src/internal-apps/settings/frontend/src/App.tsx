import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { invoke } from '@tauri-apps/api/core'
import {
  Input,
  Kbd,
  Radio,
  RadioGroup,
  SearchField,
  Select,
  SettingsRow,
  SettingsSection,
  SettingsTemplate,
  Switch,
  useDesktopCommands,
  useDesktopInstances,
  useDesktopPages,
  useDesktopTemplatesRules,
  type SelectOption,
} from '@/ui'
import { APP_IDS, getApp, type AppId } from '@/apps/registry'
import { useTheme, type MotionChoice, type ThemeChoice, type TintChoice } from '@/theme'
import { getShellPreferences, setLockPin, subscribeShellPreferences } from '@/shell/preferences'
import { useAgent } from '@/shell/agent/agentStore'
import {
  createEngineClient,
  EngineError,
  type EngineSettingsPatch,
  type EngineSettingsView,
} from '@/shell/agent/engineClient'
import { displayedEngineUrl, setEngineUrl } from '@/shell/engineConfig'
import {
  addSharedSpace,
  getSharedSpaces,
  grantSpaceAccess,
  removeSharedSpace,
  setSharedFolder,
  subscribeSharedSpaces,
  syncSpacesFromEngine,
} from '@/shell/sharedSpaces'
import { subscribeSyncStatus, syncStatus } from '@/wm/syncStatus'
import type { SyncStatus } from '@/wm/workspacePersistence'
import {
  GRID_DENSITIES,
  gridDensity,
  gridLabel,
  setGridDensity,
  sizeDims,
  subscribeGridDensity,
  type GridDensity,
} from '@/wm/layout'
import { defaultStorage, estimateUsage } from '@/storage'
import type { AppProps } from '@/apps/types'
import { useSpeechSink } from '@/shell/voice/speechSink'
import {
  createKeybindings,
  comboLabel,
  IS_MAC,
  MOD_LABEL,
  subscribeKeybindings,
  type KeybindingAction,
} from '@/keybindings'
import './settings.css'

// Settings: the switches the user can actually turn, and honest readouts for
// everything that is decided elsewhere. Appearance is local; AI Engine and Web
// Retrieval read and write the engine's real configuration through
// GET/PUT /api/v1/settings (values go missing with the engine, and the rows
// say so). Every row must be a real switch or an honest readout — never
// decoration.

const THEMES: Array<{ id: ThemeChoice; label: string }> = [
  { id: 'light', label: 'paper' },
  { id: 'dark', label: 'ink' },
  { id: 'system', label: 'system' },
]

const MOTIONS: Array<{ id: MotionChoice; label: string }> = [
  { id: 'system', label: 'system' },
  { id: 'reduced', label: 'reduced' },
  { id: 'full', label: 'full' },
]

const TINTS: SelectOption[] = [
  { value: 'default', label: 'quiet paper / ink' },
  { value: 'sage', label: 'muted sage' },
  { value: 'warm', label: 'warm sandstone' },
  { value: 'slate', label: 'cool slate' },
]

const PROVIDER_DEFAULTS: Record<string, { label: string; baseUrl: string; model: string }> = {
  none: { label: 'none (local NLU + deterministic)', baseUrl: '', model: 'local-nlu' },
  ollama: { label: 'ollama (local)', baseUrl: 'http://127.0.0.1:11434', model: 'llama3.1:8b' },
  lmstudio: { label: 'lm studio (local)', baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model' },
  llamacpp: { label: 'llama.cpp server (local)', baseUrl: 'http://127.0.0.1:8080/v1', model: 'local-model' },
  vllm: { label: 'vllm (local)', baseUrl: 'http://127.0.0.1:8001/v1', model: 'default' },
  openai: { label: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  anthropic: { label: 'anthropic (claude)', baseUrl: 'https://api.anthropic.com', model: 'claude-3-5-haiku-latest' },
  gemini: { label: 'google gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  openrouter: { label: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  groq: { label: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  deepseek: { label: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  mistral: { label: 'mistral', baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-small-latest' },
  together: { label: 'together ai', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
  xai: { label: 'xai (grok)', baseUrl: 'https://api.x.ai/v1', model: 'grok-3-mini' },
  custom: { label: 'custom openai-compatible', baseUrl: 'http://127.0.0.1:1234/v1', model: 'default' },
}

const PROVIDERS: SelectOption[] = Object.entries(PROVIDER_DEFAULTS).map(([value, spec]) => ({
  value,
  label: spec.label,
}))

const SEARCH_PROVIDERS: SelectOption[] = [
  { value: 'duckduckgo', label: 'duckduckgo' },
  { value: 'duckduckgo-google', label: 'duckduckgo → google fallback' },
  { value: 'google-duckduckgo', label: 'google → duckduckgo fallback' },
  { value: 'google', label: 'google live' },
]

const RETRIEVAL_MODES: SelectOption[] = [
  { value: 'live', label: 'live web' },
  { value: 'fixtures', label: 'mock (fixtures)' },
]

const LEGEND_ACTIONS: Array<[actionId: string, does: string]> = [
  ['spotlight', 'spotlight'],
  ['toggle-minimize', 'minimize focused'],
  ['toggle-fullscreen', 'fullscreen focused'],
  ['dock', 'summon the dock'],
]

const SYNC_TEXT: Record<SyncStatus, string> = {
  idle: 'local only',
  synced: 'synced',
  pending: 'saving…',
  offline: 'engine offline — saved locally',
}

const isChoice = (v: string): v is ThemeChoice => THEMES.some((t) => t.id === v)
const isMotion = (v: string): v is MotionChoice => MOTIONS.some((m) => m.id === v)
const isTint = (v: string): v is TintChoice => v === 'default' || v === 'sage' || v === 'warm' || v === 'slate'

function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

/** One engine-settings conversation: load once, apply patches, report errors. */
interface EngineSettingsState {
  view: EngineSettingsView | null
  offline: boolean
  put: (patch: EngineSettingsPatch) => Promise<string | null>
}

function useEngineSettings(enabled: boolean): EngineSettingsState {
  const [client] = useState(() => createEngineClient())
  const [view, setView] = useState<EngineSettingsView | null>(null)
  const [offline, setOffline] = useState(false)
  const { state } = useAgent()

  const refresh = useCallback(async () => {
    try {
      const next = await client.getSettings()
      setView(next)
      syncSpacesFromEngine(next.artifact_root, next.approved_roots)
      setOffline(false)
    } catch {
      setView(null)
      setOffline(true)
    }
  }, [client])
  useEffect(() => {
    if (enabled) void refresh()
  }, [enabled, refresh])
  // The one-shot GET went stale whenever the engine started after the widget:
  // re-read when the live session flips online.
  const online = state.online
  useEffect(() => {
    if (enabled && online) void refresh()
  }, [enabled, online, refresh])

  const put = useCallback(
    async (patch: EngineSettingsPatch) => {
      try {
        const next = await client.putSettings(patch)
        setView(next)
        syncSpacesFromEngine(next.artifact_root, next.approved_roots)
        setOffline(false)
        return null
      } catch (error) {
        if (error instanceof EngineError) return error.error.message
        setOffline(true)
        setView(null)
        return 'engine unreachable'
      }
    },
    [client],
  )

  return { view, offline, put }
}

/** A text field that commits on Enter or blur, and clears after saving a secret. */
function CommitInput(props: {
  label: string
  initial: string
  onCommit: (value: string) => Promise<unknown>
  secret?: boolean
  listId?: string
  className?: string
}) {
  const [draft, setDraft] = useState(props.initial)
  useEffect(() => setDraft(props.initial), [props.initial])
  const commit = async () => {
    if (draft === props.initial) return
    await props.onCommit(draft)
    if (props.secret) setDraft('')
  }
  return (
    <Input
      aria-label={props.label}
      type={props.secret ? 'password' : 'text'}
      list={props.listId}
      className={props.className}
      value={draft}
      placeholder={props.initial || 'not set'}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          void commit()
        }
      }}
    />
  )
}

export function SettingsApp({ size, mode }: AppProps) {
  const {
    choice,
    setTheme,
    motion,
    setMotion,
    tint,
    setTint,
    contrast,
    setContrast,
    transparency,
    setTransparency,
  } = useTheme()
  const shellPrefs = useSyncExternalStore(subscribeShellPreferences, getShellPreferences)
  const commands = useDesktopCommands()
  const { w, h } = sizeDims(size)
  // Fullscreen or any expanded footprint shows the full sections.
  const wide = w > 1 || h > 1 || mode === 'fullscreen'
  // Only the wide layout shows the engine sections, so only it talks to one.
  const engine = useEngineSettings(wide)
  const { sink, state: voiceState } = useSpeechSink()
  const [search, setSearch] = useState('')
  const [kb] = useState(() => createKeybindings())
  const [, setKbTick] = useState(0)
  useEffect(() => subscribeKeybindings(() => {
    kb.reload()
    setKbTick((t) => t + 1)
  }), [kb])
  const q = search.trim().toLowerCase()
  const matches = (keywords: string) => !q || keywords.toLowerCase().includes(q)

  const themes = (
    <RadioGroup label="theme" value={choice} onChange={(v) => isChoice(v) && setTheme(v)} className="w-settings-themes">
      {THEMES.map((t) => (
        <Radio key={t.id} value={t.id} label={t.label} />
      ))}
    </RadioGroup>
  )

  // 1x1: just the theme — the one switch that matters — plus a link to expand.
  if (!wide) {
    return (
      <SettingsTemplate className="w-settings-compact">
        <SettingsSection title="theme">
          {themes}
          <button
            type="button"
            className="chip w-settings-expand"
            onClick={() => commands.fullscreen('settings')}
          >
            all settings…
          </button>
        </SettingsSection>
      </SettingsTemplate>
    )
  }

  return (
    <SettingsTemplate>
      <div className="w-settings-search">
        <SearchField
          label="search settings"
          placeholder="filter settings (theme, contrast, rules, keys, engine…)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {matches('appearance theme paper ink dot tint reduced motion contrast transparency lock passkey pin') && (
        <SettingsSection title="appearance">
          <SettingsRow label="theme" hint="system follows your OS">
            {themes}
          </SettingsRow>
          <SettingsRow label="dot tint" hint="subtly shades the background canvas and dot field">
            <Select
              label="dot tint"
              value={tint}
              options={TINTS}
              onChange={(v) => isTint(v) && setTint(v)}
            />
          </SettingsRow>
          <SettingsRow label="reduced motion" hint="system follows your OS setting; reduced or full overrides it">
            <RadioGroup
              label="reduced motion"
              value={motion}
              onChange={(v) => isMotion(v) && setMotion(v)}
              className="w-settings-themes"
            >
              {MOTIONS.map((m) => (
                <Radio key={m.id} value={m.id} label={m.label} />
              ))}
            </RadioGroup>
          </SettingsRow>
          <SettingsRow label="high contrast" hint="sharpens ink, muted text, and borders">
            <Switch
              checked={contrast === 'high'}
              onChange={(on) => setContrast(on ? 'high' : 'normal')}
              label="high contrast"
            />
          </SettingsRow>
          <SettingsRow label="reduced transparency" hint="uses solid surfaces instead of backdrop blur">
            <Switch
              checked={transparency === 'reduced'}
              onChange={(on) => setTransparency(on ? 'reduced' : 'normal')}
              label="reduced transparency"
            />
          </SettingsRow>
          <SettingsRow label="lock passkey" hint="optional pin required to unlock desktop (leave blank for instant unlock)">
            <CommitInput
              label="lock screen passkey"
              className="w-settings-field"
              secret
              initial={shellPrefs.lockPin ? '••••' : ''}
              onCommit={(val) => {
                setLockPin(val)
                return Promise.resolve()
              }}
            />
          </SettingsRow>
        </SettingsSection>
      )}

      {matches('voice speak replies tts speech') && (
        <SettingsSection title="voice">
          <SettingsRow label="speak replies" hint="replies stay in the bubble when off">
            <Switch
              checked={!voiceState.muted}
              onChange={(on) => sink.setMuted(!on)}
              label="speak replies"
            />
          </SettingsRow>
        </SettingsSection>
      )}

      {matches('workspaces virtual desktops pages dot tint') && <WorkspacesSection />}
      {matches('templates layout presets focus research developer') && <TemplatesSection />}
      {matches('window rules per app default size float pin sticky page') && <WindowRulesSection />}
      {matches('ai engine model provider endpoint api key discover') && <EngineSection engine={engine} />}
      {matches('web retrieval search provider duckduckgo google api token') && <RetrievalSection engine={engine} />}
      {matches('desk storage grid density database shared folder spaces backup export import') && (
        <StorageSection engine={engine} />
      )}

      {matches('keys shortcuts spotlight minimize fullscreen dock') && (
        <SettingsSection title="keys">
          {LEGEND_ACTIONS.map(([actionId, does]) => (
            <SettingsRow key={actionId} label={does}>
              <Kbd>{comboLabel(kb.comboFor(actionId))}</Kbd>
            </SettingsRow>
          ))}
          <SettingsRow label="leave fullscreen">
            <Kbd>esc</Kbd>
          </SettingsRow>
        </SettingsSection>
      )}
      {matches('keyboard bindings rebind shortcuts workspace window tiling system') && <KeyboardSection />}
    </SettingsTemplate>
  )
}

/** Virtual desktops: create, rename, tint, switch, or remove workspace pages. */
function WorkspacesSection() {
  const { pages, createPage, switchPage, renamePage, removePage } = useDesktopPages()
  const { pageTints, setPageTint } = useTheme()
  const [newName, setNewName] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  const handleCreate = () => {
    const label = newName.trim() || `Desktop ${pages.length + 1}`
    setStatus(createPage(label))
    setNewName('')
  }

  return (
    <SettingsSection title="workspaces">
      <SettingsRow label="new desktop" hint="create an extra workspace page">
        <span className="w-settings-inline">
          <Input
            aria-label="new desktop name"
            className="w-settings-field"
            placeholder={`Desktop ${pages.length + 1}`}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                handleCreate()
              }
            }}
          />
          <button type="button" className="chip" onClick={handleCreate}>
            + add
          </button>
        </span>
      </SettingsRow>
      {pages.map((p, idx) => (
        <SettingsRow key={p.id} label={`desktop ${idx + 1}`} hint={`${p.windowCount} open`}>
          <span className="w-settings-inline">
            <Input
              aria-label={`rename desktop ${idx + 1}`}
              className="w-settings-field"
              defaultValue={p.name}
              onBlur={(e) => {
                const next = e.target.value.trim()
                if (next && next !== p.name) setStatus(renamePage(p.id, next))
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const next = (e.target as HTMLInputElement).value.trim()
                  if (next && next !== p.name) setStatus(renamePage(p.id, next))
                }
              }}
            />
            <Select
              label={`desktop ${idx + 1} tint`}
              value={pageTints[p.id] ?? 'inherit'}
              options={[{ value: 'inherit', label: 'global tint' }, ...TINTS]}
              onChange={(v) => setPageTint(p.id, v === 'inherit' ? null : (v as TintChoice))}
            />
            {p.active ? (
              <span className="w-settings-state" data-on>
                active
              </span>
            ) : (
              <button type="button" className="chip" onClick={() => setStatus(switchPage(p.id))}>
                switch
              </button>
            )}
            {pages.length > 1 && (
              <button
                type="button"
                className="chip"
                onClick={() => setStatus(removePage(p.id, p.windowCount > 0))}
              >
                close
              </button>
            )}
          </span>
        </SettingsRow>
      ))}
      {status && (
        <SettingsRow label="status">
          <span className="w-settings-state">{status}</span>
        </SettingsRow>
      )}
    </SettingsSection>
  )
}

/** Named layout templates: save current desk or apply Focus / Research / Developer / custom presets. */
function TemplatesSection() {
  const { templates, saveTemplate, applyTemplate, deleteTemplate } = useDesktopTemplatesRules()
  const [name, setName] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  const handleSave = () => {
    const clean = name.trim()
    if (!clean) return
    setStatus(saveTemplate(clean))
    setName('')
  }

  return (
    <SettingsSection title="layout templates">
      <SettingsRow label="save current" hint="snapshot active desktop widgets as a reusable preset">
        <span className="w-settings-inline">
          <Input
            aria-label="template name"
            className="w-settings-field"
            placeholder="Morning Workspace…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                handleSave()
              }
            }}
          />
          <button type="button" className="chip" onClick={handleSave}>
            save
          </button>
        </span>
      </SettingsRow>
      {templates.map((t) => (
        <SettingsRow key={t.id} label={t.name} hint={`${t.instances.length} widgets${t.builtin ? ' · built-in' : ''}`}>
          <span className="w-settings-inline">
            <button type="button" className="chip" onClick={() => setStatus(applyTemplate(t.id))}>
              apply
            </button>
            {!t.builtin && (
              <button type="button" className="chip" onClick={() => setStatus(deleteTemplate(t.id))}>
                delete
              </button>
            )}
          </span>
        </SettingsRow>
      ))}
      {status && (
        <SettingsRow label="template status">
          <span className="w-settings-state">{status}</span>
        </SettingsRow>
      )}
    </SettingsSection>
  )
}

/** Per-app window rules: default size, page placement, float, pin, or sticky across desktops. */
function WindowRulesSection() {
  const { rules, setRule } = useDesktopTemplatesRules()
  const [appId, setAppId] = useState<AppId>('notes')
  const [size, setSize] = useState<string>('')
  const [pageIndex, setPageIndex] = useState<string>('')
  const [floating, setFloating] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [sticky, setSticky] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    const existing = rules[appId]
    setSize(existing?.size ?? '')
    setPageIndex(existing?.pageIndex ? String(existing.pageIndex) : '')
    setFloating(Boolean(existing?.floating))
    setPinned(Boolean(existing?.pinned))
    setSticky(Boolean(existing?.sticky))
  }, [appId, rules])

  const appDef = getApp(appId)
  const appOptions: SelectOption[] = APP_IDS.map((id) => ({ value: id, label: getApp(id).label }))
  const sizeOptions: SelectOption[] = [
    { value: '', label: `default (${appDef.defaultSize})` },
    ...appDef.sizes.map((s) => ({ value: s, label: s })),
  ]

  const saveRule = () => {
    const pNum = Number(pageIndex)
    const reply = setRule(appId, {
      ...(size ? { size: size as typeof appDef.defaultSize } : {}),
      ...(pNum >= 1 && pNum <= 9 ? { pageIndex: pNum } : {}),
      ...(floating ? { floating: true } : {}),
      ...(pinned ? { pinned: true } : {}),
      ...(sticky ? { sticky: true } : {}),
    })
    setStatus(reply)
  }

  return (
    <SettingsSection title="window rules">
      <SettingsRow label="configure app" hint="applied automatically whenever this app launches">
        <div className="w-settings-rules-form">
          <Select label="rule app" value={appId} options={appOptions} onChange={(v) => setAppId(v as AppId)} />
          <Select label="rule size" value={size} options={sizeOptions} onChange={setSize} />
          <Select
            label="rule desktop"
            value={pageIndex}
            options={[
              { value: '', label: 'current desk' },
              ...[1, 2, 3, 4].map((n) => ({ value: String(n), label: `desktop ${n}` })),
            ]}
            onChange={setPageIndex}
          />
          <Switch checked={floating} onChange={setFloating} label="float" />
          <Switch checked={pinned} onChange={setPinned} label="pin" />
          <Switch checked={sticky} onChange={setSticky} label="sticky" />
          <button type="button" className="chip" onClick={saveRule}>
            save rule
          </button>
          {rules[appId] && (
            <button type="button" className="chip" onClick={() => setStatus(setRule(appId, null))}>
              clear
            </button>
          )}
        </div>
      </SettingsRow>
      {Object.entries(rules).map(([id, rule]) => {
        if (!rule) return null
        const summary = [
          rule.size && `size ${rule.size}`,
          rule.pageIndex && `desk ${rule.pageIndex}`,
          rule.floating && 'float',
          rule.pinned && 'pinned',
          rule.sticky && 'sticky',
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <SettingsRow key={id} label={getApp(id as AppId).label} hint={summary || 'custom'}>
            <button type="button" className="chip" onClick={() => setStatus(setRule(id as AppId, null))}>
              remove
            </button>
          </SettingsRow>
        )
      })}
      {status && (
        <SettingsRow label="rule status">
          <span className="w-settings-state">{status}</span>
        </SettingsRow>
      )}
    </SettingsSection>
  )
}

/** AI Engine: live connection status plus OpenCode-style model-agnostic config. */
function EngineSection({ engine }: { engine: EngineSettingsState }) {
  const { state } = useAgent()
  const [client] = useState(() => createEngineClient())
  const [error, setError] = useState<string | null>(null)
  const [discovered, setDiscovered] = useState<string[]>([])
  const [discovering, setDiscovering] = useState(false)
  const view = engine.view
  const put = async (patch: EngineSettingsPatch) => setError(await engine.put(patch))

  const switchProvider = async (nextProvider: string) => {
    const spec = PROVIDER_DEFAULTS[nextProvider]
    const patch: EngineSettingsPatch = { model_provider: nextProvider }
    if (spec && nextProvider !== 'none') {
      if (spec.baseUrl) patch.model_base_url = spec.baseUrl
      if (spec.model) patch.model_name = spec.model
    }
    setDiscovered([])
    await put(patch)
  }

  const discover = async () => {
    if (!view || view.model_provider === 'none') return
    setDiscovering(true)
    try {
      const models = await client.discoverModels(view.model_provider, view.model_base_url)
      setDiscovered(models)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'could not discover models')
    } finally {
      setDiscovering(false)
    }
  }

  return (
    <SettingsSection title="ai engine">
      <SettingsRow
        label="connection"
        hint={state.online ? 'the engine session is live' : 'no engine session — typed requests run locally'}
      >
        <span className="w-settings-state" data-on={state.online || undefined}>
          {state.online ? 'connected' : 'offline'}
        </span>
      </SettingsRow>
      <SettingsRow label="endpoint" hint="applies on reload">
        <CommitInput
          label="engine endpoint url"
          className="w-settings-field"
          initial={displayedEngineUrl()}
          onCommit={(url) => {
            setEngineUrl(url)
            return Promise.resolve()
          }}
        />
      </SettingsRow>
      {view ? (
        <>
          <SettingsRow
            label="provider"
            hint={
              view.model_provider === 'none'
                ? 'local NLU decision model handles commands offline'
                : view.model_available
                  ? 'hybrid: local NLU fast-path + model reasoning'
                  : 'provider set but unavailable — runs fall back to local NLU'
            }
          >
            <Select
              label="model provider"
              value={view.model_provider}
              options={PROVIDERS}
              onChange={(v) => void switchProvider(v)}
            />
          </SettingsRow>
          <SettingsRow label="model" hint={discovered.length ? `${discovered.length} models discovered` : 'any local or hosted model id'}>
            <span className="w-settings-inline">
              <CommitInput
                label="model name"
                className="w-settings-field"
                listId="nx-discovered-models"
                initial={view.model_name}
                onCommit={(name) => put({ model_name: name })}
              />
              {view.model_provider !== 'none' && (
                <button type="button" className="chip" disabled={discovering} onClick={() => void discover()}>
                  {discovering ? 'checking…' : 'discover'}
                </button>
              )}
              {discovered.length > 0 && (
                <datalist id="nx-discovered-models">
                  {discovered.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              )}
            </span>
          </SettingsRow>
          <SettingsRow label="model url">
            <CommitInput label="model base url" className="w-settings-field" initial={view.model_base_url} onCommit={(url) => put({ model_base_url: url })} />
          </SettingsRow>
          <SettingsRow label="api key" hint={view.has_model_api_key ? 'saved' : 'hosted providers need one; local servers optional'}>
            <CommitInput label="model api key" className="w-settings-field" secret initial="" onCommit={(key) => put({ model_api_key: key })} />
          </SettingsRow>
          {view.notice && (
            <SettingsRow label="status" hint={view.notice}>
              <span className="w-settings-state">{view.model_available ? 'ready' : 'fallback'}</span>
            </SettingsRow>
          )}
        </>
      ) : (
        <SettingsRow label="engine" hint="start the engine to inspect its settings">
          —
        </SettingsRow>
      )}
      {error && (
        <SettingsRow label="error" hint={error}>
          —
        </SettingsRow>
      )}
    </SettingsSection>
  )
}

/** Web Retrieval: which provider answers searches, and the bearer that guards them. */
function RetrievalSection({ engine }: { engine: EngineSettingsState }) {
  const [error, setError] = useState<string | null>(null)
  const view = engine.view
  const put = async (patch: EngineSettingsPatch): Promise<string | null> => {
    const err = await engine.put(patch)
    setError(err)
    return err
  }

  return (
    <SettingsSection title="web retrieval">
      {view ? (
        <>
          <SettingsRow label="source" hint="mock serves bundled fixtures; live queries the real web">
            <Select
              label="retrieval source"
              value={view.retrieval_mode}
              options={RETRIEVAL_MODES}
              onChange={(v) => void put({ retrieval_mode: v as EngineSettingsPatch['retrieval_mode'] })}
            />
          </SettingsRow>
          <SettingsRow label="search provider" hint={view.google_live_enabled ? 'google live is enabled' : 'google live is disabled pending authorized access'}>
            <Select
              label="search provider"
              value={view.search_provider}
              options={SEARCH_PROVIDERS}
              onChange={(v) => void put({ search_provider: v as EngineSettingsPatch['search_provider'] })}
            />
          </SettingsRow>
          <SettingsRow label="api token" hint={view.has_retrieval_token ? 'saved — guards the web endpoints' : 'unset — the web http api stays disabled'}>
            <CommitInput
              label="retrieval api token"
              className="w-settings-field"
              secret
              initial=""
              onCommit={async (token) => {
                const err = await put({ retrieval_api_token: token })
                if (!err && isTauri()) await invoke('set_retrieval_token', { token })
                return err
              }}
            />
          </SettingsRow>
        </>
      ) : (
        <SettingsRow
          label="retrieval"
          hint={engine.offline ? 'engine offline — start it to change retrieval settings' : 'loading…'}
        >
          —
        </SettingsRow>
      )}
      {error && (
        <SettingsRow label="error" hint={error}>
          —
        </SettingsRow>
      )}
    </SettingsSection>
  )
}

/** The native folder picker (desktop only); null elsewhere. */
async function pickFolder(title = 'Choose the shared Nexus folder'): Promise<string | null> {
  if (!isTauri()) return null
  const { open } = await import('@tauri-apps/plugin-dialog')
  const picked = await open({ directory: true, multiple: false, title })
  return typeof picked === 'string' ? picked : null
}

/** Desk & Storage: what is open, what the shell stored, and how syncing stands. */
function StorageSection({ engine }: { engine: EngineSettingsState }) {
  const instances = useDesktopInstances()
  const { exportWorkspace, importWorkspace } = useDesktopPages()
  const fileRef = useRef<HTMLInputElement>(null)
  const [backupNotice, setBackupNotice] = useState<string | null>(null)
  const status = useSyncExternalStore(subscribeSyncStatus, syncStatus)
  const density = useSyncExternalStore(subscribeGridDensity, gridDensity)
  const localSpaces = useSyncExternalStore(subscribeSharedSpaces, getSharedSpaces)
  const [usage, setUsage] = useState<number | null>(null)
  const [storage] = useState(defaultStorage)
  const [folderDraft, setFolderDraft] = useState('')
  const [spaceDraft, setSpaceDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [spaceBusy, setSpaceBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const view = engine.view
  const primaryFolder = view?.artifact_root ?? localSpaces.sharedFolder ?? '~/.nexus/artifacts'
  const extraSpaces = localSpaces.spaces

  const handleExport = () => {
    const json = exportWorkspace()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nexus-workspace-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setBackupNotice('exported layout json.')
  }

  const handleImport = async (file: File | undefined) => {
    if (!file) return
    const text = await file.text()
    setBackupNotice(importWorkspace(text))
  }

  useEffect(() => {
    let alive = true
    estimateUsage(storage)
      .then((n) => alive && setUsage(n))
      .catch(() => alive && setUsage(null))
    return () => {
      alive = false
    }
  }, [storage])

  // Follow the engine when the artifact root changes from somewhere else.
  useEffect(() => setFolderDraft(''), [view?.artifact_root])

  const applyPrimaryFolder = async (next: string) => {
    const clean = next.trim()
    if (!clean) return
    if (view && clean === view.artifact_root) {
      setFolderDraft('')
      return
    }
    await grantSpaceAccess(clean)
    setSharedFolder(clean)
    if (view) setError(await engine.put({ artifact_root: clean }))
    else setError(null)
    setFolderDraft('')
  }

  const chooseFolder = async () => {
    await applyPrimaryFolder(folderDraft)
  }

  const browse = async () => {
    setBusy(true)
    try {
      const picked = await pickFolder('Choose the shared Nexus folder')
      if (!picked) return
      await applyPrimaryFolder(picked)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const addSpace = async (path: string) => {
    const clean = path.trim()
    if (!clean) return
    await grantSpaceAccess(clean)
    const updated = addSharedSpace(clean)
    setSpaceDraft('')
    if (view) {
      const roots = updated.sharedFolder ? [updated.sharedFolder, ...updated.spaces] : updated.spaces
      setError(await engine.put({ approved_roots: roots }))
    } else {
      setError(null)
    }
  }

  const browseSpace = async () => {
    setSpaceBusy(true)
    try {
      const picked = await pickFolder('Add a shared space folder')
      if (!picked) return
      await addSpace(picked)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSpaceBusy(false)
    }
  }

  const removeSpace = async (path: string) => {
    const updated = removeSharedSpace(path)
    if (view) {
      const roots = updated.sharedFolder ? [updated.sharedFolder, ...updated.spaces] : updated.spaces
      setError(await engine.put({ approved_roots: roots }))
    } else {
      setError(null)
    }
  }

  return (
    <SettingsSection title="desk & storage">
      <SettingsRow label="widgets open">{instances.length}</SettingsRow>
      <SettingsRow label="grid" hint="roomy = bigger widgets; dense = more, smaller widgets. Repacks on change.">
        <span className="w-settings-inline">
          <Select
            label="grid density"
            value={density}
            options={GRID_DENSITIES.map((g) => ({ value: g.id, label: g.label }))}
            onChange={(v) => setGridDensity(v as GridDensity)}
          />
          <span className="w-settings-state">{gridLabel()}</span>
        </span>
      </SettingsRow>
      <SettingsRow label="app storage" hint="keys and values the shell's apps saved">
        {usage === null ? '—' : bytes(usage)}
      </SettingsRow>
      <SettingsRow label="database" hint="the desk's layout, mirrored to the engine's sqlite">
        <span className="w-settings-state" data-on={status === 'synced' || undefined}>
          {SYNC_TEXT[status]}
        </span>
      </SettingsRow>
      <SettingsRow
        label="shared folder"
        hint="primary dedicated workspace; opens as ⬡ in the files widget"
      >
        <span className="w-settings-inline">
          <input
            aria-label="artifact root path"
            type="text"
            className="nx-input w-settings-field"
            placeholder={primaryFolder}
            value={folderDraft}
            onChange={(e) => setFolderDraft(e.target.value)}
            onBlur={() => void chooseFolder()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void chooseFolder()
              }
            }}
          />
          {isTauri() && (
            <button type="button" className="chip" disabled={busy} onClick={() => void browse()}>
              {busy ? 'choosing…' : 'choose folder…'}
            </button>
          )}
        </span>
      </SettingsRow>
      <SettingsRow
        label="shared spaces"
        hint="extra dedicated folders accessible in files and by the agent"
      >
        <div className="w-settings-spaces">
          <span className="w-settings-inline">
            <input
              aria-label="add shared space path"
              type="text"
              className="nx-input w-settings-field"
              placeholder="path to a shared space…"
              value={spaceDraft}
              onChange={(e) => setSpaceDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void addSpace(spaceDraft)
                }
              }}
            />
            <button type="button" className="chip" onClick={() => void addSpace(spaceDraft)}>
              add
            </button>
            {isTauri() && (
              <button type="button" className="chip" disabled={spaceBusy} onClick={() => void browseSpace()}>
                {spaceBusy ? 'choosing…' : 'add folder…'}
              </button>
            )}
          </span>
          {extraSpaces.length > 0 && (
            <ul className="w-settings-space-list" aria-label="configured shared spaces">
              {extraSpaces.map((space) => (
                <li key={space} className="w-settings-space-item">
                  <span className="w-settings-space-path" title={space}>{space}</span>
                  <button
                    type="button"
                    className="w-settings-space-remove"
                    aria-label={`remove space ${space}`}
                    onClick={() => void removeSpace(space)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingsRow>
      <SettingsRow label="backup & restore" hint="export or import your pages and widget layout as json">
        <span className="w-settings-inline">
          <button type="button" className="chip" onClick={handleExport}>
            export json
          </button>
          <button type="button" className="chip" onClick={() => fileRef.current?.click()}>
            import json
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="import workspace json"
            onChange={(e) => {
              void handleImport(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {backupNotice && <span className="w-settings-state">{backupNotice}</span>}
        </span>
      </SettingsRow>
      {error && (
        <SettingsRow label="error" hint={error}>
          —
        </SettingsRow>
      )}
    </SettingsSection>
  )
}

/** Keyboard bindings editor: every tiling/focus/workspace/system action, user-rebindable. */
function KeyboardSection() {
  const [kb] = useState(() => createKeybindings())
  const [, setTick] = useState(0)
  const [capturing, setCapturing] = useState<string | null>(null)
  const [error, setError] = useState<{ actionId: string; message: string } | null>(null)

  useEffect(
    () =>
      subscribeKeybindings(() => {
        kb.reload()
        setTick((t) => t + 1)
      }),
    [kb],
  )

  const startCapture = (id: string) => {
    setError(null)
    setCapturing(id)
  }

  useEffect(() => {
    if (!capturing) return undefined
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setCapturing(null)
        return
      }
      const combo = kb.comboFromEvent(e)
      if (!combo) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const conflict = kb.bind(capturing, combo)
      setError(conflict ? { actionId: capturing, message: conflict } : null)
      setCapturing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [capturing, kb])

  const byCategory = Object.values(kb.actions).reduce<Record<string, KeybindingAction[]>>(
    (acc, a) => {
      ;(acc[a.category] ??= []).push(a)
      return acc
    },
    {},
  )

  const categoryLabels: Record<string, string> = {
    workspace: 'Workspaces (multi-desktop)',
    window: 'Window focus',
    tiling: 'Tiling & layout',
    system: 'System',
  }

  const resetAction = (id: string) => {
    kb.reset(id)
    setError(null)
  }

  const overrideCount = Object.keys(kb.overrides).length

  return (
    <SettingsSection title="keyboard bindings">
      <div className="w-settings-inline">
        <p className="w-settings-hint">
          Click a chord to capture a new one. {`${MOD_LABEL} `}is{' '}
          {IS_MAC ? '⌘ (Command)' : 'Ctrl'} on this machine. Conflicts are rejected and changes save
          automatically.
        </p>
        {overrideCount > 0 && (
          <button
            type="button"
            className="chip"
            onClick={() => {
              kb.resetAll()
              setError(null)
            }}
          >
            reset all ({overrideCount})
          </button>
        )}
      </div>
      {Object.entries(byCategory).map(([category, actions]) => (
        <SettingsSection key={category} title={categoryLabels[category] ?? category}>
          {actions.sort((a, b) => a.label.localeCompare(b.label)).map((action) => {
            const current = kb.comboFor(action.id)
            const isDefault = JSON.stringify(current) === JSON.stringify(action.default)
            const isCapturing = capturing === action.id
            return (
              <SettingsRow
                key={action.id}
                label={action.label}
                hint={action.description}
                className="w-settings-keyrow"
              >
                <div className="w-settings-key-controls">
                  {isCapturing ? (
                    <>
                      <span className="w-settings-capture">Press a key… (Esc to cancel)</span>
                      <button
                        type="button"
                        className="w-settings-reset-key"
                        onClick={() => setCapturing(null)}
                      >
                        cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="nx-press w-settings-change-key"
                      onClick={() => startCapture(action.id)}
                      aria-label={`change binding for ${action.label}`}
                    >
                      <Kbd>{comboLabel(current)}</Kbd>
                    </button>
                  )}
                  {!isDefault && (
                    <button
                      type="button"
                      className="nx-press w-settings-reset-key"
                      onClick={() => resetAction(action.id)}
                      aria-label={`reset ${action.label} to default`}
                    >
                      reset
                    </button>
                  )}
                  {error?.actionId === action.id && (
                    <span className="w-settings-key-error" role="alert">
                      {error.message}
                    </span>
                  )}
                </div>
              </SettingsRow>
            )
          })}
        </SettingsSection>
      ))}
    </SettingsSection>
  )
}
