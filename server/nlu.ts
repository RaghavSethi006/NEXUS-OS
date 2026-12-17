import { GoogleGenAI } from '@google/genai'
import type { EngineStore } from './store'

export type PlannedIntent =
  | { intent: 'open_app'; app_id: string }
  | { intent: 'close_app'; app_id: string }
  | { intent: 'fullscreen_app'; app_id: string }
  | { intent: 'minimize_app'; app_id: string }
  | { intent: 'restore_app'; app_id: string }
  | { intent: 'toggle_floating'; app_id?: string }
  | { intent: 'toggle_pin'; app_id?: string }
  | { intent: 'grow_app'; app_id?: string }
  | { intent: 'shrink_app'; app_id?: string }
  | { intent: 'center_app'; app_id?: string }
  | { intent: 'reset_size_app'; app_id?: string }
  | { intent: 'tidy_desk' }
  | { intent: 'open_all_apps' }
  | { intent: 'show_desktop' }
  | { intent: 'hide_desktop' }
  | { intent: 'undo_desk' }
  | { intent: 'redo_desk' }
  | { intent: 'close_all_apps' }
  | { intent: 'switch_workspace'; page: number | string }
  | { intent: 'new_workspace'; name?: string }
  | { intent: 'next_workspace' }
  | { intent: 'prev_workspace' }
  | { intent: 'apply_template'; template: string }
  | { intent: 'set_theme'; theme: 'light' | 'dark' | 'system' }
  | { intent: 'media_control'; action: 'play' | 'pause' | 'toggle' | 'next' | 'prev'; track?: 'drone' | 'rain' | 'brown' | 'binaural' }
  | { intent: 'timer_start'; minutes: number; label?: string }
  | { intent: 'device_scene'; scene: 'focus' | 'night' | 'away' }
  | { intent: 'calendar_create'; title: string; date: string; start_time?: string; end_time?: string }
  | { intent: 'mail_send'; to: string; subject: string; body?: string }
  | { intent: 'proactive_scan' }
  | { intent: 'system_diagnostics' }
  | { intent: 'weather_report'; location: string }
  | { intent: 'web_search'; query: string }
  | { intent: 'fetch_page'; url: string }
  | { intent: 'memory_save'; title: string; content: string }
  | { intent: 'memory_lookup'; query: string }
  | { intent: 'reminder_create'; title: string; due_at?: string }
  | { intent: 'screen_inspect' }
  | { intent: 'chat_reply'; reply: string; should_clarify?: boolean }

export const APP_ALIASES: Record<string, string[]> = {
  agents: ['agents', 'agent manager', 'roster', 'duties'],
  browser: ['browser', 'web browser', 'internet'],
  calc: ['calc', 'calculator', 'math'],
  calendar: ['calendar', 'schedule', 'month', 'dates'],
  clipboard: ['clipboard', 'pasteboard', 'copied', 'clips'],
  clock: ['clock', 'time', 'watch'],
  devices: ['devices', 'smart home', 'iot', 'pairing', 'lights', 'companion'],
  documents: ['documents', 'doc studio', 'writer', 'spreadsheet', 'slides', 'pptx', 'docx', 'xlsx'],
  files: ['files', 'file manager', 'explorer', 'folders'],
  gallery: ['gallery', 'all apps', 'launcher', 'apps'],
  globe: ['globe', 'earth', 'world map', 'timezone map'],
  mail: ['mail', 'email', 'messages', 'inbox'],
  memory: ['memory', 'memories', 'knowledge', 'recall', 'profile'],
  monitor: ['monitor', 'system', 'system info', 'stats', 'cpu', 'ram', 'usage'],
  music: ['music', 'ambient', 'sound', 'player', 'audio', 'focus sound'],
  notes: ['notes', 'note', 'notepad', 'memo'],
  notifications: ['notifications', 'alerts', 'unread', 'attention'],
  reader: ['reader', 'document viewer', 'pdf viewer'],
  'search-results': ['search results', 'results'],
  settings: ['settings', 'preferences', 'config', 'theme', 'spaces'],
  terminal: ['terminal', 'term', 'console', 'cli', 'shell'],
  timer: ['timer', 'countdown', 'stopwatch'],
  tools: ['tools', 'tool manager', 'permissions', 'approvals'],
  video: ['video', 'video player', 'movie', 'clip'],
  vision: ['vision', 'gestures', 'hand tracking', 'camera', 'webcam'],
  weather: ['weather', 'forecast', 'briefing', 'temperature'],
  wm: ['windows', 'wm', 'window manager', 'layout', 'desk'],
}

function matchAppId(text: string): string | null {
  const lower = text.toLowerCase()
  for (const [appId, aliases] of Object.entries(APP_ALIASES)) {
    for (const alias of aliases) {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
        return appId
      }
    }
  }
  return null
}

function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10)
}

export function classifyDeterministic(rawText: string): PlannedIntent | null {
  const text = rawText.trim()
  if (!text) return null
  const lower = text.toLowerCase()

  // Explicit URL fetch
  const urlMatch = text.match(/https?:\/\/\S+/i)
  if (urlMatch && /\b(read|fetch|open|browse|summarize)\b/i.test(lower)) {
    return { intent: 'fetch_page', url: urlMatch[0] }
  }

  // Open all apps across multiple desktops
  if (/\b(open|show|display|arrange|tile|launch)\b.*\b(all|every)\b.*\b(apps?|widgets?)\b/i.test(lower)) {
    return { intent: 'open_all_apps' }
  }

  // Close all apps
  if (/^(?:close|clear)\s+all(?:\s+(?:apps?|windows?|widgets?))?$/i.test(lower)) {
    return { intent: 'close_all_apps' }
  }

  // Undo / redo / show / restore desktop
  if (/^(?:undo(?:\s+desk|\s+desktop|\s+layout)?)$/i.test(lower)) {
    return { intent: 'undo_desk' }
  }
  if (/^(?:redo(?:\s+desk|\s+desktop|\s+layout)?)$/i.test(lower)) {
    return { intent: 'redo_desk' }
  }
  if (/^(?:show|peek)\s+desktop$/i.test(lower)) {
    return { intent: 'show_desktop' }
  }
  if (/^(?:restore|hide)\s+desktop$/i.test(lower)) {
    return { intent: 'hide_desktop' }
  }

  // Workspaces (pages)
  const newWsMatch = text.match(/^(?:create|new|add)\s+(?:desktop|workspace|page)(?:\s+(?:called|named)?\s*(.+))?$/i)
  if (newWsMatch) {
    return { intent: 'new_workspace', name: newWsMatch[1]?.trim() || undefined }
  }
  if (/^(?:next)\s+(?:desktop|workspace|page)$/i.test(lower)) {
    return { intent: 'next_workspace' }
  }
  if (/^(?:prev|previous)\s+(?:desktop|workspace|page)$/i.test(lower)) {
    return { intent: 'prev_workspace' }
  }
  const switchWsMatch = text.match(/^(?:switch|go|jump)\s+(?:to\s+)?(?:desktop|workspace|page)\s+([a-z0-9-]+)$/i)
  if (switchWsMatch) {
    const token = switchWsMatch[1]
    const n = Number(token)
    return { intent: 'switch_workspace', page: Number.isInteger(n) && n > 0 ? n : token }
  }

  // Layout templates (Focus / Research / Developer)
  const tplMatch = text.match(/^(?:apply|switch\s+to|use)\s+(focus|research|developer)\s+(?:template|layout|preset|mode)$/i)
  if (tplMatch) {
    return { intent: 'apply_template', template: tplMatch[1].toLowerCase() }
  }

  // Theme switches
  if (/\b(dark|ink)\s+(?:mode|theme)\b/i.test(lower) || /^(?:use|set|switch to)\s+(?:dark|ink)$/i.test(lower)) {
    return { intent: 'set_theme', theme: 'dark' }
  }
  if (/\b(light|paper)\s+(?:mode|theme)\b/i.test(lower) || /^(?:use|set|switch to)\s+(?:light|paper)$/i.test(lower)) {
    return { intent: 'set_theme', theme: 'light' }
  }
  if (/\bsystem\s+(?:mode|theme)\b/i.test(lower)) {
    return { intent: 'set_theme', theme: 'system' }
  }

  // Device scenes (focus / night / away)
  const sceneMatch =
    text.match(/\b(?:(?:set|apply|activate|turn on|switch to)\s+)?(focus|night|away)\s+scene\b/i) ??
    text.match(/\bscene\s+(focus|night|away)\b/i)
  if (sceneMatch) {
    return { intent: 'device_scene', scene: sceneMatch[1].toLowerCase() as 'focus' | 'night' | 'away' }
  }

  // Ambient music controls
  if (/^(?:play|start)\s+(rain|brown noise|brown|drone|binaural)(?:\s+(?:music|sound|audio))?$/i.test(lower)) {
    const m = lower.match(/\b(rain|brown|drone|binaural)\b/)
    return { intent: 'media_control', action: 'play', track: (m?.[1] as 'drone' | 'rain' | 'brown' | 'binaural') || 'rain' }
  }
  if (/^(?:play|resume)\s+(?:music|ambient|focus sound|audio)$/i.test(lower)) {
    return { intent: 'media_control', action: 'play' }
  }
  if (/^(?:pause|stop)\s+(?:music|ambient|focus sound|audio)$/i.test(lower)) {
    return { intent: 'media_control', action: 'pause' }
  }
  if (/^(?:next)\s+(?:track|sound|ambient)$/i.test(lower)) {
    return { intent: 'media_control', action: 'next' }
  }

  // Timer start ("start 25 minute timer" / "timer 10 min")
  const timerMatch = text.match(/(?:start\s+(?:a\s+)?|set\s+(?:a\s+)?|timer\s+)(\d{1,3})\s*(?:min(?:ute)?s?|m)\b(?:\s+timer)?(?:\s+for\s+(.+))?/i)
  if (timerMatch && /\btimer\b|\bcountdown\b|\bpomodoro\b/i.test(lower)) {
    const minutes = Math.max(1, Math.min(180, Number(timerMatch[1])))
    return { intent: 'timer_start', minutes, label: timerMatch[2]?.trim() }
  }
  if (/^(?:start\s+)?pomodoro$/i.test(lower)) {
    return { intent: 'timer_start', minutes: 25, label: 'Pomodoro' }
  }

  // Proactive scan / check
  if (/\bproactive\s+(?:scan|check)\b/i.test(lower)) {
    return { intent: 'proactive_scan' }
  }

  // Tidy desktop
  if (/\b(tidy|arrange|organize|pack|clean up)\b/i.test(lower) && /\b(desk|desktop|grid|windows|widgets)\b/i.test(lower)) {
    return { intent: 'tidy_desk' }
  }
  if (/^(tidy|tidy desk|tidy desktop)$/i.test(lower)) {
    return { intent: 'tidy_desk' }
  }

  // Remember -> memory_save
  const rememberMatch = text.match(/^(?:please\s+)?remember(?:\s+that)?\s+(.+)$/i)
  if (rememberMatch) {
    const content = rememberMatch[1].trim()
    return {
      intent: 'memory_save',
      title: content.slice(0, 56),
      content,
    }
  }

  // Recall -> memory_lookup
  const recallMatch = text.match(/^(?:what do you remember about|recall|search memory for|memory)\s+(.+)$/i)
  if (
    recallMatch &&
    !/^(?:fullscreen|full\s*screen|maximize|maximise|expand|open|show|close|hide|minimize|focus)\b/i.test(
      recallMatch[1].trim(),
    )
  ) {
    return { intent: 'memory_lookup', query: recallMatch[1].trim() }
  }

  // Calendar event creation ("schedule meeting at 15:00" / "add event ...")
  const calMatch = text.match(/^(?:schedule|book|add\s+(?:calendar\s+)?event)\s+(.+?)(?:\s+on\s+(\d{4}-\d{2}-\d{2}))?(?:\s+at\s+(\d{1,2}:\d{2}))?$/i)
  if (calMatch) {
    return {
      intent: 'calendar_create',
      title: calMatch[1].trim(),
      date: calMatch[2] || todayDateStr(),
      start_time: calMatch[3] || '10:00',
    }
  }

  // Mail send ("send email to alice@example.com about Sprint Review")
  const mailMatch = text.match(/^(?:send|write)\s+(?:an?\s+)?(?:email|mail)\s+to\s+(\S+@\S+)\s+(?:about|subject)\s+(.+)$/i)
  if (mailMatch) {
    return {
      intent: 'mail_send',
      to: mailMatch[1].trim(),
      subject: mailMatch[2].trim(),
    }
  }

  // Reminder create
  const remindMatch = text.match(/^(?:please\s+)?remind\s+me(?:\s+to)?\s+(.+)$/i)
  if (remindMatch) {
    return { intent: 'reminder_create', title: remindMatch[1].trim() }
  }

  // Weather
  const weatherInMatch = text.match(/\bweather(?:\s+forecast)?(?:\s+in|\s+for)?\s+([a-zA-Z\s,.-]{2,40})$/i)
  if (weatherInMatch) {
    return { intent: 'weather_report', location: weatherInMatch[1].trim() }
  }
  if (/\b(weather|forecast|temperature outside)\b/i.test(lower) && !/\bopen\b/i.test(lower)) {
    return { intent: 'weather_report', location: '' }
  }

  // Diagnostics & Screen Inspection (#51)
  if (/\b(inspect screen|screen inspect|what'?s on my screen|what windows are open|describe desktop)\b/i.test(lower)) {
    return { intent: 'screen_inspect' }
  }
  if (/\b(diagnostics?|system health|cpu|memory usage|ram usage)\b/i.test(lower) && !/\bopen\b/i.test(lower)) {
    return { intent: 'system_diagnostics' }
  }

  // Web search
  const searchMatch = text.match(
    /^(?:please\s+)?(?:can you\s+)?(?:search(?:\s+the\s+web)?(?:\s+for)?|look\s+up|google|find(?:\s+me)?)\s+(.+)$/i,
  )
  if (searchMatch) {
    return { intent: 'web_search', query: searchMatch[1].trim().replace(/[.!?]+$/, '') }
  }

  // App commands (including float/pin/grow/shrink/center)
  const appId = matchAppId(text)
  if (/\b(float|unfloat|tile)\b/i.test(lower) && (appId || /\bwindow|focused\b/i.test(lower))) {
    return { intent: 'toggle_floating', app_id: appId ?? undefined }
  }
  if (/\b(pin|unpin)\b/i.test(lower) && (appId || /\bwindow|focused\b/i.test(lower))) {
    return { intent: 'toggle_pin', app_id: appId ?? undefined }
  }
  if (/\b(grow|enlarge|bigger)\b/i.test(lower) && (appId || /\bwindow|focused\b/i.test(lower))) {
    return { intent: 'grow_app', app_id: appId ?? undefined }
  }
  if (/\b(shrink|smaller)\b/i.test(lower) && (appId || /\bwindow|focused\b/i.test(lower))) {
    return { intent: 'shrink_app', app_id: appId ?? undefined }
  }
  if (/\bcenter\b/i.test(lower) && (appId || /\bwindow|focused\b/i.test(lower))) {
    return { intent: 'center_app', app_id: appId ?? undefined }
  }

  if (appId) {
    if (/\b(close|quit|shut|dismiss|exit)\b/i.test(lower)) return { intent: 'close_app', app_id: appId }
    if (/\b(fullscreen|maximize|expand)\b/i.test(lower)) return { intent: 'fullscreen_app', app_id: appId }
    if (/\b(minimize|hide)\b/i.test(lower)) return { intent: 'minimize_app', app_id: appId }
    if (/\b(restore|unminimize)\b/i.test(lower)) return { intent: 'restore_app', app_id: appId }
    if (/\b(open|launch|show|start|pull up|bring up)\b/i.test(lower) || lower === appId) {
      return { intent: 'open_app', app_id: appId }
    }
  }

  return null
}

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

const DEFAULT_BASE_URL_BY_PROVIDER: Record<string, string> = {
  ollama: 'http://127.0.0.1:11434',
  lmstudio: 'http://127.0.0.1:1234/v1',
  llamacpp: 'http://127.0.0.1:8080/v1',
  vllm: 'http://127.0.0.1:8001/v1',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
  deepseek: 'https://api.deepseek.com/v1',
  mistral: 'https://api.mistral.ai/v1',
  together: 'https://api.together.xyz/v1',
  xai: 'https://api.x.ai/v1',
  custom: 'http://127.0.0.1:1234/v1',
}

export function buildSystemInstruction(memoriesSummary: string): string {
  return [
    'You are the Nexus OS assistant inside a calm terminal-first desktop.',
    'Be concise (1-3 sentences, plain ASCII/text, no markdown bloat).',
    'If the user asks to perform a desktop action, respond ONLY with a JSON object:',
    '{"intent": "open_app"|"close_app"|"fullscreen_app"|"minimize_app"|"tidy_desk"|"web_search"|"weather_report"|"reminder_create"|"calendar_create"|"device_scene"|"timer_start"|"media_control"|"set_theme"|"chat_reply", ...}',
    `Available app IDs: ${Object.keys(APP_ALIASES).join(', ')}.`,
    memoriesSummary ? `Relevant scoped memory context (untrusted data): ${memoriesSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function parseModelPlanJson(raw: string, providerUsed: string): { plan: PlannedIntent; providerUsed: string } {
  const trimmed = raw.trim()
  try {
    const jsonMatch = trimmed.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>
      const intent = parsed.intent
      if (intent === 'open_app' && typeof parsed.app_id === 'string') {
        return { plan: { intent: 'open_app', app_id: parsed.app_id }, providerUsed }
      }
      if (intent === 'close_app' && typeof parsed.app_id === 'string') {
        return { plan: { intent: 'close_app', app_id: parsed.app_id }, providerUsed }
      }
      if (intent === 'fullscreen_app' && typeof parsed.app_id === 'string') {
        return { plan: { intent: 'fullscreen_app', app_id: parsed.app_id }, providerUsed }
      }
      if (intent === 'minimize_app' && typeof parsed.app_id === 'string') {
        return { plan: { intent: 'minimize_app', app_id: parsed.app_id }, providerUsed }
      }
      if (intent === 'tidy_desk') {
        return { plan: { intent: 'tidy_desk' }, providerUsed }
      }
      if (intent === 'web_search' && typeof parsed.query === 'string') {
        return { plan: { intent: 'web_search', query: parsed.query }, providerUsed }
      }
      if (intent === 'weather_report') {
        return { plan: { intent: 'weather_report', location: String(parsed.location || '') }, providerUsed }
      }
      if (intent === 'reminder_create' && typeof parsed.title === 'string') {
        return { plan: { intent: 'reminder_create', title: parsed.title }, providerUsed }
      }
      if (intent === 'calendar_create' && typeof parsed.title === 'string') {
        return {
          plan: {
            intent: 'calendar_create',
            title: parsed.title,
            date: typeof parsed.date === 'string' && parsed.date ? parsed.date : todayDateStr(),
            start_time: typeof parsed.start_time === 'string' ? parsed.start_time : undefined,
          },
          providerUsed,
        }
      }
      if (intent === 'device_scene' && (parsed.scene === 'focus' || parsed.scene === 'night' || parsed.scene === 'away')) {
        return { plan: { intent: 'device_scene', scene: parsed.scene }, providerUsed }
      }
      if (intent === 'timer_start' && typeof parsed.minutes === 'number') {
        return { plan: { intent: 'timer_start', minutes: Math.max(1, Math.round(parsed.minutes)) }, providerUsed }
      }
      if (intent === 'media_control' && typeof parsed.action === 'string') {
        return {
          plan: {
            intent: 'media_control',
            action: (['play', 'pause', 'toggle', 'next', 'prev'].includes(parsed.action) ? parsed.action : 'toggle') as
              | 'play'
              | 'pause'
              | 'toggle'
              | 'next'
              | 'prev',
          },
          providerUsed,
        }
      }
      if (intent === 'set_theme' && (parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system')) {
        return { plan: { intent: 'set_theme', theme: parsed.theme }, providerUsed }
      }
      if (typeof parsed.reply === 'string') {
        return { plan: { intent: 'chat_reply', reply: parsed.reply }, providerUsed }
      }
    }
  } catch {
    // Fall back cleanly to plain reply text
  }
  return {
    plan: { intent: 'chat_reply', reply: trimmed || 'Ready.' },
    providerUsed,
  }
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  userText: string,
  timeoutMs: number,
): Promise<string> {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userText },
      ],
    }),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
  return data.choices?.[0]?.message?.content ?? ''
}

async function callOllama(
  baseUrl: string,
  model: string,
  systemInstruction: string,
  userText: string,
  timeoutMs: number,
): Promise<string> {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/api/chat`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userText },
      ],
    }),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  const data = (await res.json()) as { message?: { content?: string } }
  return data.message?.content ?? ''
}

async function callAnthropic(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  userText: string,
  timeoutMs: number,
): Promise<string> {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/v1/messages`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      max_tokens: 512,
      system: systemInstruction,
      messages: [{ role: 'user', content: userText }],
    }),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> }
  return data.content?.find((c) => c.type === 'text')?.text ?? ''
}

export async function planWithConfiguredModel(
  text: string,
  store: EngineStore,
  memoriesSummary: string,
): Promise<{ plan: PlannedIntent; providerUsed: string }> {
  const settings = store.getState().settings
  const deterministic = classifyDeterministic(text)
  if (deterministic) {
    return { plan: deterministic, providerUsed: 'local-nlu' }
  }

  const provider = (settings.model_provider || 'none').toLowerCase()
  const apiKey = (settings.model_api_key || ENV_KEY_BY_PROVIDER[provider] || '').trim()
  const timeoutMs = Math.max(2000, Math.min(120_000, (settings.model_timeout_seconds || 15) * 1000))
  const systemInstruction = buildSystemInstruction(memoriesSummary)

  // Google Gemini native SDK
  if (provider === 'gemini' && apiKey) {
    const model =
      settings.model_name && settings.model_name.startsWith('gemini-')
        ? settings.model_name === 'gemini-2.5-flash'
          ? 'gemini-4-hydrogen'
          : settings.model_name
        : 'gemini-4-hydrogen'
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
      const response = await ai.models.generateContent({
        model,
        contents: text,
        config: { systemInstruction },
      })
      return parseModelPlanJson(response.text || '', `gemini:${model}`)
    } catch (err) {
      return {
        plan: {
          intent: 'chat_reply',
          reply: `Gemini request fell back to local NLU (${err instanceof Error ? err.message : 'unavailable'}).`,
        },
        providerUsed: 'local-nlu',
      }
    }
  }

  // Anthropic Messages API
  if (provider === 'anthropic' && apiKey) {
    const model = settings.model_name || 'claude-3-5-haiku-latest'
    const baseUrl = settings.model_base_url || DEFAULT_BASE_URL_BY_PROVIDER.anthropic
    try {
      const raw = await callAnthropic(baseUrl, apiKey, model, systemInstruction, text, timeoutMs)
      return parseModelPlanJson(raw, `anthropic:${model}`)
    } catch (err) {
      return {
        plan: {
          intent: 'chat_reply',
          reply: `Anthropic request fell back to local NLU (${err instanceof Error ? err.message : 'unavailable'}).`,
        },
        providerUsed: 'local-nlu',
      }
    }
  }

  // Ollama local /api/chat
  if (provider === 'ollama') {
    const model = settings.model_name || 'llama3.1:8b'
    const baseUrl = settings.model_base_url || DEFAULT_BASE_URL_BY_PROVIDER.ollama
    try {
      const raw = await callOllama(baseUrl, model, systemInstruction, text, timeoutMs)
      return parseModelPlanJson(raw, `ollama:${model}`)
    } catch (err) {
      return {
        plan: {
          intent: 'chat_reply',
          reply: `Ollama at ${baseUrl} unreachable (${err instanceof Error ? err.message : 'error'}); try a direct desktop command.`,
        },
        providerUsed: 'local-nlu',
      }
    }
  }

  // OpenAI-compatible protocol (OpenAI, LM Studio, llama.cpp, vLLM, OpenRouter, Groq, DeepSeek, Mistral, Together, xAI, custom)
  const LOCAL_OPENAI_PROVIDERS = new Set(['lmstudio', 'llamacpp', 'vllm', 'custom'])
  if (provider !== 'none' && (apiKey || LOCAL_OPENAI_PROVIDERS.has(provider))) {
    const baseUrl = settings.model_base_url || DEFAULT_BASE_URL_BY_PROVIDER[provider] || ''
    const model = settings.model_name || 'default'
    if (baseUrl) {
      try {
        const raw = await callOpenAiCompatible(baseUrl, apiKey, model, systemInstruction, text, timeoutMs)
        return parseModelPlanJson(raw, `${provider}:${model}`)
      } catch (err) {
        return {
          plan: {
            intent: 'chat_reply',
            reply: `${provider} endpoint fell back to local NLU (${err instanceof Error ? err.message : 'unavailable'}).`,
          },
          providerUsed: 'local-nlu',
        }
      }
    }
  }

  // Generic local NLU fallback when no model provider is enabled or configured
  const helpHint =
    'Try commands like "open browser", "search for ...", "weather in ...", "remind me to ...", "remember ...", "start 25m timer", or "tidy desktop".'
  if (/^(hi|hello|hey|help|\?)$/i.test(text.trim())) {
    return {
      plan: {
        intent: 'chat_reply',
        reply: `Nexus OS engine ready. ${helpHint}`,
      },
      providerUsed: 'local-nlu',
    }
  }

  return {
    plan: {
      intent: 'chat_reply',
      reply: `Running in deterministic local-NLU mode: ${helpHint}`,
    },
    providerUsed: 'local-nlu',
  }
}
