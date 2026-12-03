import crypto from 'node:crypto'

export interface SearchWarning {
  code: string
  message: string
  kind?: 'web' | 'image' | 'video' | null
  retryable?: boolean
}

export interface WebSearchResult {
  id: string
  title: string
  url: string
  source_name: string
  kind: 'web'
  snippet?: string
  published_at?: string | null
}

export interface SearchWebToolResponse {
  request_id: string
  query: string
  warnings: SearchWarning[]
  duration_ms: number
  results: WebSearchResult[]
  page: {
    next_cursor?: string | null
    has_more?: boolean
  }
}

export interface FetchPageToolResponse {
  request_id: string
  article: {
    id: string
    title: string
    url: string
    text: string
    source_name?: string | null
    author?: string | null
    published_at?: string | null
    language?: string | null
    original_url: string
    final_url: string
    truncated: boolean
  }
  warnings: SearchWarning[]
  duration_ms: number
}

export interface WeatherForecastDay {
  date: string
  temp_max_c: number
  temp_min_c: number
  condition: string
  precip_prob: number
}

export interface WeatherReport {
  location: string
  resolved_name: string
  temperature_c: number
  feels_like_c: number
  condition: string
  humidity: number
  wind_kph: number
  updated_at: string
  source: 'live' | 'fallback'
  notice?: string
  forecast: WeatherForecastDay[]
}

const FIXTURE_SEARCH_RESULTS: WebSearchResult[] = [
  {
    id: 'fix-1',
    title: 'MDN Web Docs — Web APIs & Browser Platform',
    url: 'https://developer.mozilla.org/en-US/docs/Web/API',
    source_name: 'developer.mozilla.org',
    kind: 'web',
    snippet: 'Reference documentation for Web APIs, AudioContext, MediaDevices, Storage, and DOM interfaces.',
  },
  {
    id: 'fix-2',
    title: 'React 19 Documentation',
    url: 'https://react.dev/reference/react',
    source_name: 'react.dev',
    kind: 'web',
    snippet: 'Hooks, components, transitions, and concurrent rendering primitives for interactive applications.',
  },
  {
    id: 'fix-3',
    title: 'MediaPipe Hand Landmarker Guide',
    url: 'https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker',
    source_name: 'ai.google.dev',
    kind: 'web',
    snippet: 'Detect hand landmarks and gestures in real time using MediaPipe Tasks Vision in the browser.',
  },
  {
    id: 'fix-4',
    title: 'Open-Meteo Free Weather API',
    url: 'https://open-meteo.com/en/docs',
    source_name: 'open-meteo.com',
    kind: 'web',
    snippet: 'Open-source weather forecast API with geocoding and 7-day daily forecasts.',
  },
]

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, ' '))
}

function isSafePublicUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, reason: 'Invalid URL format.' }
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, reason: 'Only http and https URLs are permitted.' }
  }
  const host = parsed.hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { ok: false, reason: 'Private, loopback, and link-local hosts are blocked.' }
  }
  return { ok: true, url: parsed }
}

function unwrapDdgRedirect(href: string): string {
  try {
    if (href.startsWith('//')) href = `https:${href}`
    if (href.includes('duckduckgo.com/l/?')) {
      const u = new URL(href, 'https://duckduckgo.com')
      const uddg = u.searchParams.get('uddg')
      if (uddg) return uddg
    }
    return href
  } catch {
    return href
  }
}

async function queryDuckDuckGoHtml(query: string, limit: number): Promise<WebSearchResult[]> {
  const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const res = await fetch(endpoint, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(9000),
  })
  if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`)
  const html = await res.text()
  const results: WebSearchResult[] = []

  // Parse DuckDuckGo HTML result blocks
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  const snippetRe = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi
  const snippets: string[] = []
  let sm: RegExpExecArray | null
  while ((sm = snippetRe.exec(html)) !== null) {
    snippets.push(stripTags(sm[1] || sm[2] || ''))
  }

  let match: RegExpExecArray | null
  let idx = 0
  while ((match = linkRe.exec(html)) !== null && results.length < limit) {
    const rawHref = unwrapDdgRedirect(decodeHtml(match[1]))
    const safe = isSafePublicUrl(rawHref)
    if (!safe.ok) {
      idx++
      continue
    }
    const title = stripTags(match[2])
    const snippet = snippets[idx] ?? ''
    idx++
    if (!title) continue
    results.push({
      id: `ddg-${idx}-${crypto.randomUUID().slice(0, 6)}`,
      title,
      url: safe.url.toString(),
      source_name: safe.url.hostname.replace(/^www\./, ''),
      kind: 'web',
      snippet,
    })
  }
  return results
}

async function queryWikipediaSearch(query: string, limit: number): Promise<WebSearchResult[]> {
  const endpoint = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&utf8=1`
  const res = await fetch(endpoint, { signal: AbortSignal.timeout(7000) })
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`)
  const data = (await res.json()) as {
    query?: { search?: Array<{ pageid: number; title: string; snippet: string; timestamp?: string }> }
  }
  return (data.query?.search ?? []).map((item) => ({
    id: `wiki-${item.pageid}`,
    title: item.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
    source_name: 'en.wikipedia.org',
    kind: 'web',
    snippet: stripTags(item.snippet),
    published_at: item.timestamp ?? null,
  }))
}

export async function searchWeb(
  query: string,
  options: { limit?: number; cursor?: string | null; mode?: 'live' | 'fixtures' } = {},
): Promise<SearchWebToolResponse> {
  const started = Date.now()
  const requestId = crypto.randomUUID()
  const limit = Math.max(1, Math.min(20, options.limit ?? 10))
  const warnings: SearchWarning[] = []

  if (options.mode === 'fixtures') {
    const lower = query.toLowerCase()
    const filtered = FIXTURE_SEARCH_RESULTS.filter(
      (r) => !lower || r.title.toLowerCase().includes(lower) || (r.snippet ?? '').toLowerCase().includes(lower),
    )
    const results = (filtered.length ? filtered : FIXTURE_SEARCH_RESULTS).slice(0, limit)
    return {
      request_id: requestId,
      query,
      warnings: [{ code: 'fixture_data', message: 'Retrieval mode is set to fixtures.' }],
      duration_ms: Date.now() - started,
      results,
      page: { has_more: false, next_cursor: null },
    }
  }

  let results: WebSearchResult[] = []
  try {
    results = await queryDuckDuckGoHtml(query, limit)
  } catch (err) {
    warnings.push({
      code: 'provider_failure',
      message: `DuckDuckGo HTML failed (${err instanceof Error ? err.message : 'unavailable'}); tried Wikipedia index.`,
      retryable: true,
    })
  }

  if (results.length === 0) {
    try {
      results = await queryWikipediaSearch(query, limit)
    } catch (err) {
      warnings.push({
        code: 'provider_failure',
        message: `Fallback web index failed (${err instanceof Error ? err.message : 'unavailable'}).`,
        retryable: true,
      })
    }
  }

  return {
    request_id: requestId,
    query,
    warnings,
    duration_ms: Date.now() - started,
    results,
    page: { has_more: false, next_cursor: null },
  }
}

function extractArticleFromHtml(html: string, originalUrl: string, finalUrl: string) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const title = titleMatch ? stripTags(titleMatch[1]) : new URL(finalUrl).hostname
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(?:p|h1|h2|h3|h4|li|blockquote|pre|tr|div|section|article)\b[^>]*>/gi, '\n')
  const rawLines = cleaned
    .replace(/<[^>]+>/g, ' ')
    .split('\n')
    .map((line) => decodeHtml(line))
    .filter((line) => line.length >= 25)
  const uniqueLines: string[] = []
  const seen = new Set<string>()
  for (const line of rawLines) {
    if (!seen.has(line)) {
      seen.add(line)
      uniqueLines.push(line)
    }
  }
  const fullText = uniqueLines.join('\n\n')
  const maxChars = 14000
  const truncated = fullText.length > maxChars
  return {
    id: crypto.randomUUID(),
    title: title || finalUrl,
    url: finalUrl,
    text: truncated ? `${fullText.slice(0, maxChars)}\n\n[Truncated]` : fullText || 'No readable article text extracted.',
    source_name: new URL(finalUrl).hostname.replace(/^www\./, ''),
    author: null,
    published_at: null,
    language: null,
    original_url: originalUrl,
    final_url: finalUrl,
    truncated,
  }
}

export async function browsePage(rawUrl: string): Promise<FetchPageToolResponse> {
  const started = Date.now()
  const requestId = crypto.randomUUID()
  const safe = isSafePublicUrl(rawUrl)
  if (safe.ok === false) {
    throw new Error(safe.reason)
  }
  const response = await fetch(safe.url.toString(), {
    headers: {
      'User-Agent': 'NexusOS/0.1 (+desktop-reader)',
      Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) {
    throw new Error(`Fetch failed with HTTP ${response.status}`)
  }
  const finalUrl = response.url || safe.url.toString()
  const finalSafe = isSafePublicUrl(finalUrl)
  if (finalSafe.ok === false) {
    throw new Error(`Redirect target blocked: ${finalSafe.reason}`)
  }
  const contentType = response.headers.get('content-type') || ''
  const raw = await response.text()
  const article = contentType.includes('text/plain')
    ? {
        id: crypto.randomUUID(),
        title: finalSafe.url.pathname.split('/').pop() || finalSafe.url.hostname,
        url: finalUrl,
        text: raw.slice(0, 14000),
        source_name: finalSafe.url.hostname.replace(/^www\./, ''),
        author: null,
        published_at: null,
        language: null,
        original_url: rawUrl,
        final_url: finalUrl,
        truncated: raw.length > 14000,
      }
    : extractArticleFromHtml(raw, rawUrl, finalUrl)

  return {
    request_id: requestId,
    article,
    warnings: [],
    duration_ms: Date.now() - started,
  }
}

const WMO_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Heavy showers',
  95: 'Thunderstorm',
}

export async function getWeatherReport(location = 'San Francisco'): Promise<WeatherReport> {
  const cleanLoc = location.trim() || 'San Francisco'
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanLoc)}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(6000) },
    )
    if (!geoRes.ok) throw new Error(`Geocoding HTTP ${geoRes.status}`)
    const geo = (await geoRes.json()) as {
      results?: Array<{ name: string; admin1?: string; country?: string; latitude: number; longitude: number }>
    }
    const hit = geo.results?.[0]
    if (!hit) throw new Error(`Location "${cleanLoc}" not found`)

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=5`,
      { signal: AbortSignal.timeout(6000) },
    )
    if (!wxRes.ok) throw new Error(`Weather API HTTP ${wxRes.status}`)
    const wx = (await wxRes.json()) as {
      current: {
        temperature_2m: number
        relative_humidity_2m: number
        apparent_temperature: number
        weather_code: number
        wind_speed_10m: number
        time: string
      }
      daily: {
        time: string[]
        weather_code: number[]
        temperature_2m_max: number[]
        temperature_2m_min: number[]
        precipitation_probability_max: number[]
      }
    }
    const labelParts = [hit.name, hit.admin1, hit.country].filter(Boolean)
    return {
      location: cleanLoc,
      resolved_name: labelParts.slice(0, 2).join(', '),
      temperature_c: Math.round(wx.current.temperature_2m),
      feels_like_c: Math.round(wx.current.apparent_temperature),
      condition: WMO_LABELS[wx.current.weather_code] ?? 'Clear',
      humidity: Math.round(wx.current.relative_humidity_2m),
      wind_kph: Math.round(wx.current.wind_speed_10m),
      updated_at: new Date().toISOString(),
      source: 'live',
      forecast: wx.daily.time.map((date, idx) => ({
        date,
        temp_max_c: Math.round(wx.daily.temperature_2m_max[idx] ?? 0),
        temp_min_c: Math.round(wx.daily.temperature_2m_min[idx] ?? 0),
        condition: WMO_LABELS[wx.daily.weather_code[idx] ?? 0] ?? 'Fair',
        precip_prob: Math.round(wx.daily.precipitation_probability_max[idx] ?? 0),
      })),
    }
  } catch (err) {
    const today = new Date()
    const forecast: WeatherForecastDay[] = Array.from({ length: 5 }, (_, i) => {
      const d = new Date(today.getTime() + i * 86_400_000)
      return {
        date: d.toISOString().slice(0, 10),
        temp_max_c: 20 + (i % 3),
        temp_min_c: 13 + (i % 2),
        condition: i % 2 === 0 ? 'Partly cloudy' : 'Mainly clear',
        precip_prob: 10,
      }
    })
    return {
      location: cleanLoc,
      resolved_name: cleanLoc,
      temperature_c: 19,
      feels_like_c: 18,
      condition: 'Offline snapshot',
      humidity: 58,
      wind_kph: 14,
      updated_at: new Date().toISOString(),
      source: 'fallback',
      notice: err instanceof Error ? err.message : 'Weather service unreachable',
      forecast,
    }
  }
}
