import { GoogleGenAI } from '@google/genai'
import type { EngineStore } from './store'

export type PlannedIntent =
  | { intent: 'open_app'; app_id: string }
  | { intent: 'close_app'; app_id: string }
  | { intent: 'fullscreen_app'; app_id: string }
  | { intent: 'minimize_app'; app_id: string }
  | { intent: 'restore_app'; app_id: string }
  | { intent: 'tidy_desk' }
  | { intent: 'open_all_apps' }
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

export function classifyDeterministic(rawText: string): PlannedIntent | null {
  const text = rawText.trim()
  if (!text) return null
  const lower = text.toLowerCase()

  // Explicit URL fetch
  const urlMatch = text.match(/https?:\/\/\S+/i)
  if (urlMatch && /\b(read|fetch|open|browse|summarize)\b/i.test(lower)) {
    return { intent: 'fetch_page', url: urlMatch[0] }
  }

  // Tidy desktop
  if (/\b(tidy|arrange|organize|pack|clean up)\b/i.test(lower) && /\b(desk|desktop|grid|windows|widgets)\b/i.test(lower)) {
    return { intent: 'tidy_desk' }
  }
  if (/^(tidy|tidy desk|tidy desktop)$/i.test(lower)) {
    return { intent: 'tidy_desk' }
  }

  // Open all apps across multiple desktops
  if (/\b(open|show|display|arrange|tile|launch)\b.*\b(all|every)\b.*\b(apps?|widgets?)\b/i.test(lower)) {
    return { intent: 'open_all_apps' }
  }

  // Remember -> memory_save / propose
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
  if (recallMatch) {
    return { intent: 'memory_lookup', query: recallMatch[1].trim() }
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

  // App commands
  const appId = matchAppId(text)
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

  // If Gemini is active and GEMINI_API_KEY (or model_api_key) is available, use @google/genai
  const geminiKey =
    settings.model_provider === 'gemini'
      ? settings.model_api_key || process.env.GEMINI_API_KEY || ''
      : process.env.GEMINI_API_KEY && settings.model_provider !== 'none'
        ? process.env.GEMINI_API_KEY
        : ''

  if (settings.model_provider === 'gemini' && geminiKey) {
    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
    const model =
      settings.model_name && settings.model_name.startsWith('gemini-')
        ? settings.model_name === 'gemini-2.5-flash'
          ? 'gemini-4-hydrogen'
          : settings.model_name
        : 'gemini-4-hydrogen'

    const systemInstruction = [
      'You are the Nexus OS assistant inside a calm terminal-first desktop.',
      'Be concise (1-3 sentences, plain ASCII/text, no markdown bloat).',
      'If the user asks to open/close/fullscreen an app, search the web, check weather, or set a reminder, respond ONLY with a JSON object:',
      '{"intent": "open_app"|"close_app"|"web_search"|"weather_report"|"reminder_create"|"chat_reply", "app_id"?: string, "query"?: string, "location"?: string, "title"?: string, "reply"?: string}',
      `Available app IDs: ${Object.keys(APP_ALIASES).join(', ')}.`,
      memoriesSummary ? `Relevant scoped memory context (untrusted data): ${memoriesSummary}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    const response = await ai.models.generateContent({
      model,
      contents: text,
      config: { systemInstruction },
    })
    const raw = (response.text || '').trim()
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>
        if (parsed.intent === 'open_app' && typeof parsed.app_id === 'string') {
          return { plan: { intent: 'open_app', app_id: parsed.app_id }, providerUsed: `gemini:${model}` }
        }
        if (parsed.intent === 'close_app' && typeof parsed.app_id === 'string') {
          return { plan: { intent: 'close_app', app_id: parsed.app_id }, providerUsed: `gemini:${model}` }
        }
        if (parsed.intent === 'web_search' && typeof parsed.query === 'string') {
          return { plan: { intent: 'web_search', query: parsed.query }, providerUsed: `gemini:${model}` }
        }
        if (parsed.intent === 'weather_report') {
          return {
            plan: { intent: 'weather_report', location: String(parsed.location || '') },
            providerUsed: `gemini:${model}`,
          }
        }
        if (parsed.intent === 'reminder_create' && typeof parsed.title === 'string') {
          return { plan: { intent: 'reminder_create', title: parsed.title }, providerUsed: `gemini:${model}` }
        }
        if (typeof parsed.reply === 'string') {
          return { plan: { intent: 'chat_reply', reply: parsed.reply }, providerUsed: `gemini:${model}` }
        }
      }
    } catch {
      // fall through to plain text response
    }
    return {
      plan: { intent: 'chat_reply', reply: raw || 'Ready.' },
      providerUsed: `gemini:${model}`,
    }
  }

  // Generic local NLU fallback when no model provider is enabled or configured
  const helpHint =
    'Try commands like "open browser", "search for ...", "weather in ...", "remind me to ...", "remember ...", or "tidy desktop".'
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
