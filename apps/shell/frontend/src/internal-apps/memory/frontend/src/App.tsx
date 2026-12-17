import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge, Button, Input, SearchField, Select, Tabs, useDesktopCommands } from '@/ui'
import { engineBaseUrl } from '@/shell/engineConfig'
import { subscribeDataChanged } from '@/shell/events/bus'
import { sizeDims } from '@/wm/layout'
import type { AppProps } from '@/apps/types'
import './memory.css'

type MemoryTier = 'M2' | 'M3' | 'M4' | 'M5'

interface RawMemoryRecord {
  id?: string
  memory_id?: string
  title: string
  content: string
  tier: MemoryTier
  kind: string
  pinned: boolean
  sensitivity: 'normal' | 'sensitive'
  forgotten?: boolean
  status?: string
  updated_at: string
}

interface MemoryRecord {
  id: string
  title: string
  content: string
  tier: MemoryTier
  kind: string
  pinned: boolean
  sensitivity: 'normal' | 'sensitive'
  forgotten: boolean
  updated_at: string
}

interface RawMemoryProposal {
  id?: string
  proposal_id?: string
  title: string
  content: string
  tier: MemoryTier
  kind: string
  status: 'pending' | 'approved' | 'rejected'
  reason?: string
  created_at: string
}

interface MemoryProposal {
  id: string
  title: string
  content: string
  tier: MemoryTier
  kind: string
  status: 'pending' | 'approved' | 'rejected'
  reason?: string
  created_at: string
}

interface IdentityField {
  field_key: string
  value: string
  sensitivity: 'normal' | 'sensitive'
  updated_at: string
}

interface RawMemoryEvent {
  id?: string
  event_id?: string
  kind?: string
  action?: string
  summary?: string
  detail?: string
  created_at?: string
  ts?: string
}

interface MemoryHealth {
  healthy: boolean
  index_mode: string
  active_records: number
  pending_proposals: number
  repair_queue_size: number
  last_rebuild_at: string | null
  recent_events: Array<{ id: string; kind: string; summary: string; created_at: string }>
}

function normalizeRecord(raw: RawMemoryRecord): MemoryRecord {
  return {
    id: raw.id ?? raw.memory_id ?? '',
    title: raw.title,
    content: raw.content,
    tier: raw.tier,
    kind: raw.kind,
    pinned: Boolean(raw.pinned),
    sensitivity: raw.sensitivity ?? 'normal',
    forgotten: typeof raw.forgotten === 'boolean' ? raw.forgotten : raw.status === 'forgotten',
    updated_at: raw.updated_at,
  }
}

function normalizeProposal(raw: RawMemoryProposal): MemoryProposal {
  return {
    id: raw.id ?? raw.proposal_id ?? '',
    title: raw.title,
    content: raw.content,
    tier: raw.tier,
    kind: raw.kind,
    status: raw.status,
    reason: raw.reason,
    created_at: raw.created_at,
  }
}

function normalizeHealth(raw: {
  healthy: boolean
  index_mode: string
  active_records: number
  pending_proposals: number
  repair_queue_size: number
  last_rebuild_at: string | null
  recent_events?: RawMemoryEvent[]
}): MemoryHealth {
  return {
    healthy: raw.healthy,
    index_mode: raw.index_mode,
    active_records: raw.active_records,
    pending_proposals: raw.pending_proposals,
    repair_queue_size: raw.repair_queue_size,
    last_rebuild_at: raw.last_rebuild_at,
    recent_events: (raw.recent_events ?? []).map((ev, idx) => ({
      id: ev.id ?? ev.event_id ?? `ev-${idx}`,
      kind: ev.kind ?? ev.action ?? 'event',
      summary: ev.summary ?? ev.detail ?? '',
      created_at: ev.created_at ?? ev.ts ?? '',
    })),
  }
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string }; detail?: string; message?: string }
    const msg = data?.error?.message || data?.detail || data?.message
    if (msg) return msg
  } catch {
    /* non-json error */
  }
  return `${fallback} (HTTP ${res.status})`
}

const TIER_OPTIONS = [
  { value: 'ALL', label: 'all tiers' },
  { value: 'M2', label: 'M2 · working' },
  { value: 'M3', label: 'M3 · episodic' },
  { value: 'M4', label: 'M4 · semantic' },
  { value: 'M5', label: 'M5 · identity' },
]

const NEW_TIER_OPTIONS = TIER_OPTIONS.filter((t) => t.value !== 'ALL')

export function MemoryApp({ size, mode }: AppProps) {
  const commands = useDesktopCommands()
  const { w, h } = sizeDims(size)
  const tiny = w === 1 && h === 1 && mode !== 'fullscreen'

  const [tab, setTab] = useState<'browse' | 'proposals' | 'identity' | 'health'>('browse')
  const [query, setQuery] = useState('')
  const [tier, setTier] = useState('ALL')
  const [items, setItems] = useState<MemoryRecord[]>([])
  const [proposals, setProposals] = useState<MemoryProposal[]>([])
  const [identity, setIdentity] = useState<IdentityField[]>([])
  const [health, setHealth] = useState<MemoryHealth | null>(null)
  const [offline, setOffline] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)

  const [adding, setAdding] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newContent, setNewContent] = useState('')
  const [newTier, setNewTier] = useState<MemoryTier>('M3')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')

  const [newFieldKey, setNewFieldKey] = useState('')
  const [newFieldValue, setNewFieldValue] = useState('')
  const importRef = useRef<HTMLInputElement>(null)

  const baseUrl = engineBaseUrl().replace(/\/$/, '')

  const loadAll = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ q: query, tier, limit: '50' })
      const [sRes, pRes, iRes, hRes] = await Promise.all([
        fetch(`${baseUrl}/api/v1/memory/search?${qs}`),
        fetch(`${baseUrl}/api/v1/memory/proposals`),
        fetch(`${baseUrl}/api/v1/memory/identity`),
        fetch(`${baseUrl}/api/v1/memory/health`),
      ])
      if (!sRes.ok) throw new Error(`HTTP ${sRes.status}`)
      const sJson = (await sRes.json()) as { items?: RawMemoryRecord[] }
      const pJson = pRes.ok ? ((await pRes.json()) as { proposals?: RawMemoryProposal[] }) : { proposals: [] }
      const iJson = iRes.ok ? ((await iRes.json()) as { fields?: IdentityField[] }) : { fields: [] }
      const hJson = hRes.ok ? ((await hRes.json()) as Parameters<typeof normalizeHealth>[0]) : null
      setItems((sJson.items ?? []).map(normalizeRecord))
      setProposals((pJson.proposals ?? []).map(normalizeProposal))
      setIdentity(iJson.fields ?? [])
      setHealth(hJson ? normalizeHealth(hJson) : null)
      setOffline(false)
    } catch {
      setOffline(true)
    }
  }, [baseUrl, query, tier])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    return subscribeDataChanged('memory', () => {
      void loadAll()
    })
  }, [loadAll])

  const pendingProposals = proposals.filter((p) => p.status === 'pending')

  const createMemory = async () => {
    if (!newTitle.trim() || !newContent.trim()) return
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: newTitle.trim(), content: newContent.trim(), tier: newTier, kind: 'fact' }),
      })
      if (!res.ok) throw new Error(await readErrorMessage(res, 'failed to save memory'))
      setNewTitle('')
      setNewContent('')
      setAdding(false)
      setNotice({ text: 'memory saved.' })
      await loadAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'failed to save memory.', error: true })
    }
  }

  const togglePin = async (item: MemoryRecord) => {
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pinned: !item.pinned }),
      })
      if (!res.ok) throw new Error(await readErrorMessage(res, 'could not update pin'))
      setNotice({ text: item.pinned ? 'memory unpinned.' : 'memory pinned.' })
      await loadAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'could not update pin.', error: true })
    }
  }

  const saveEdit = async (item: MemoryRecord) => {
    if (!editDraft.trim()) return
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: editDraft.trim() }),
      })
      if (!res.ok) throw new Error(await readErrorMessage(res, 'could not update memory'))
      setEditingId(null)
      setNotice({ text: 'memory updated.' })
      await loadAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'could not update memory.', error: true })
    }
  }

  const forgetItem = async (id: string) => {
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory/${encodeURIComponent(id)}/forget`, { method: 'POST' })
      if (!res.ok) throw new Error(await readErrorMessage(res, 'could not forget memory'))
      setNotice({ text: 'memory forgotten.' })
      await loadAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'could not forget memory.', error: true })
    }
  }

  const reviewProposal = async (id: string, approve: boolean) => {
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory/proposals/${encodeURIComponent(id)}/${approve ? 'approve' : 'reject'}`, {
        method: 'POST',
      })
      if (!res.ok) throw new Error(await readErrorMessage(res, 'could not review proposal'))
      setNotice({ text: approve ? 'proposal approved.' : 'proposal rejected.' })
      await loadAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'could not review proposal.', error: true })
    }
  }

  const saveIdentityField = async (key: string, value: string) => {
    if (!key.trim()) return
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory/identity`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ field_key: key.trim(), value: value.trim() }),
      })
      if (!res.ok) throw new Error(await readErrorMessage(res, 'failed to save identity field'))
      setNotice({ text: `updated ${key.trim()}.` })
      await loadAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'failed to save identity field.', error: true })
    }
  }

  const rebuildIndex = async () => {
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory/rebuild-index`, { method: 'POST' })
      if (!res.ok) throw new Error(await readErrorMessage(res, 'index rebuild failed'))
      setNotice({ text: 'index rebuilt.' })
      await loadAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'index rebuild failed.', error: true })
    }
  }

  const exportJson = async () => {
    try {
      const res = await fetch(`${baseUrl}/api/v1/memory/export`)
      if (!res.ok) throw new Error('export failed')
      const data = await res.json()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `nexus-memory-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      setNotice({ text: 'exported memory json.' })
    } catch {
      setNotice({ text: 'export failed.', error: true })
    }
  }

  const importJson = async (file: File | undefined) => {
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text()) as { memories?: unknown[]; items?: unknown[] }
      const rawItems = Array.isArray(parsed.memories) ? parsed.memories : Array.isArray(parsed.items) ? parsed.items : []
      const res = await fetch(`${baseUrl}/api/v1/memory/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items: rawItems }),
      })
      if (!res.ok) throw new Error('import failed')
      const data = (await res.json()) as { imported_proposals?: number }
      setNotice({ text: `queued ${data.imported_proposals ?? 0} proposal(s) for review.` })
      setTab('proposals')
      await loadAll()
    } catch {
      setNotice({ text: 'invalid memory json.', error: true })
    }
  }

  if (tiny) {
    return (
      <div className="w-mem" data-view="compact">
        <div className="w-mem-compact-stat">
          <span className="w-mem-big">{offline ? '—' : health?.active_records ?? items.length}</span>
          <span className="w-mem-sub">{offline ? 'engine offline' : 'records'}</span>
        </div>
        {!offline && pendingProposals.length > 0 && (
          <Badge tone="accent">{pendingProposals.length} pending</Badge>
        )}
        <button type="button" className="w-mem-link" onClick={() => commands.fullscreen('memory')}>
          open vault
        </button>
      </div>
    )
  }

  const browseContent = offline ? (
    <div className="w-mem-offline">
      <span>x engine offline — start the server to browse M2–M5 memory records.</span>
      <Button onClick={() => void loadAll()}>
        retry
      </Button>
    </div>
  ) : (
    <div className="w-mem-pane">
      <div className="w-mem-toolbar">
        <SearchField
          label="search memories"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="search memories…"
        />
        <Select label="tier filter" value={tier} options={TIER_OPTIONS} onChange={setTier} />
        <Button onClick={() => setAdding((v) => !v)}>
          {adding ? 'cancel' : '+ memory'}
        </Button>
      </div>

      {adding && (
        <div className="w-mem-form">
          <div className="w-mem-form-row">
            <Input
              aria-label="memory title"
              placeholder="title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <Select
              label="memory tier"
              value={newTier}
              options={NEW_TIER_OPTIONS}
              onChange={(v) => setNewTier(v as MemoryTier)}
            />
          </div>
          <Input
            aria-label="memory content"
            placeholder="fact or preference to remember…"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void createMemory()
            }}
          />
          <Button variant="action" onClick={() => void createMemory()}>
            save
          </Button>
        </div>
      )}

      <ul className="w-mem-list">
        {items.length === 0 ? (
          <li className="w-mem-empty">no memories matched.</li>
        ) : (
          items.map((item) => (
            <li key={item.id} className="w-mem-row">
              <div className="w-mem-row-top">
                <Badge tone={item.pinned ? 'accent' : 'default'}>{item.tier}</Badge>
                <strong className="w-mem-title">{item.title}</strong>
                {item.pinned && <span className="w-mem-pin">pinned</span>}
                <div className="w-mem-actions">
                  <button type="button" className="w-mem-btn" onClick={() => void togglePin(item)}>
                    {item.pinned ? 'unpin' : 'pin'}
                  </button>
                  <button
                    type="button"
                    className="w-mem-btn"
                    onClick={() => {
                      setEditingId(item.id)
                      setEditDraft(item.content)
                    }}
                  >
                    edit
                  </button>
                  <button type="button" className="w-mem-btn" onClick={() => void forgetItem(item.id)}>
                    forget
                  </button>
                </div>
              </div>
              {editingId === item.id ? (
                <div className="w-mem-edit">
                  <Input
                    aria-label={`edit ${item.title}`}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void saveEdit(item)
                      if (e.key === 'Escape') setEditingId(null)
                    }}
                  />
                  <Button variant="action" onClick={() => void saveEdit(item)}>
                    save
                  </Button>
                </div>
              ) : (
                <p className="w-mem-body">{item.content}</p>
              )}
            </li>
          ))
        )}
      </ul>
    </div>
  )

  const proposalsContent = (
    <ul className="w-mem-list">
      {proposals.length === 0 ? (
        <li className="w-mem-empty">no memory proposals yet.</li>
      ) : (
        proposals.map((p) => (
          <li key={p.id} className="w-mem-row">
            <div className="w-mem-row-top">
              <Badge tone={p.status === 'pending' ? 'accent' : 'default'}>
                {p.tier} · {p.status}
              </Badge>
              <strong className="w-mem-title">{p.title}</strong>
              {p.status === 'pending' && (
                <div className="w-mem-actions">
                  <Button variant="action" onClick={() => void reviewProposal(p.id, true)}>
                    approve
                  </Button>
                  <Button onClick={() => void reviewProposal(p.id, false)}>
                    reject
                  </Button>
                </div>
              )}
            </div>
            <p className="w-mem-body">{p.content}</p>
            {p.reason && <span className="w-mem-meta">{p.reason}</span>}
          </li>
        ))
      )}
    </ul>
  )

  const identityContent = (
    <div className="w-mem-pane">
      <div className="w-mem-form-row">
        <Input
          aria-label="identity field key"
          placeholder="field_key (e.g. role)"
          value={newFieldKey}
          onChange={(e) => setNewFieldKey(e.target.value)}
        />
        <Input
          aria-label="identity field value"
          placeholder="value"
          value={newFieldValue}
          onChange={(e) => setNewFieldValue(e.target.value)}
        />
        <Button
          onClick={() => {
            if (newFieldKey.trim()) {
              void saveIdentityField(newFieldKey, newFieldValue)
              setNewFieldKey('')
              setNewFieldValue('')
            }
          }}
        >
          set
        </Button>
      </div>
      <ul className="w-mem-list">
        {identity.map((f) => (
          <IdentityRow key={f.field_key} field={f} onSave={saveIdentityField} />
        ))}
      </ul>
    </div>
  )

  const healthContent = (
    <div className="w-mem-pane">
      <div className="w-mem-health-grid">
        <div className="w-mem-stat">
          <span className="w-mem-stat-val">{health?.active_records ?? 0}</span>
          <span className="w-mem-stat-lbl">active</span>
        </div>
        <div className="w-mem-stat">
          <span className="w-mem-stat-val">{health?.pending_proposals ?? 0}</span>
          <span className="w-mem-stat-lbl">pending</span>
        </div>
        <div className="w-mem-stat">
          <span className="w-mem-stat-val">{health?.index_mode ?? 'lexical'}</span>
          <span className="w-mem-stat-lbl">index</span>
        </div>
      </div>
      <div className="w-mem-toolbar">
        <Button onClick={() => void rebuildIndex()}>
          rebuild index
        </Button>
        <Button onClick={() => void exportJson()}>
          export json
        </Button>
        <Button onClick={() => importRef.current?.click()}>
          import json
        </Button>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void importJson(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      <ul className="w-mem-list">
        {(health?.recent_events ?? []).map((ev) => (
          <li key={ev.id} className="w-mem-row">
            <div className="w-mem-row-top">
              <Badge>{ev.kind}</Badge>
              <span className="w-mem-body">{ev.summary}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <div className="w-mem" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      {notice && (
        <span className="w-mem-notice" role={notice.error ? 'alert' : 'status'} data-error={notice.error || undefined}>
          {notice.text}
        </span>
      )}
      <Tabs
        label="memory vault sections"
        active={tab}
        onChange={(v) => setTab(v as typeof tab)}
        tabs={[
          { id: 'browse', label: `memories (${items.length})`, content: browseContent },
          { id: 'proposals', label: `proposals (${pendingProposals.length})`, content: proposalsContent },
          { id: 'identity', label: 'identity', content: identityContent },
          { id: 'health', label: 'health', content: healthContent },
        ]}
      />
    </div>
  )
}

function IdentityRow({
  field,
  onSave,
}: {
  field: IdentityField
  onSave: (key: string, value: string) => Promise<void>
}) {
  const [val, setVal] = useState(field.value)
  useEffect(() => setVal(field.value), [field.value])
  return (
    <li className="w-mem-id-row">
      <span className="w-mem-id-key">{field.field_key}</span>
      <Input
        aria-label={`identity ${field.field_key}`}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void onSave(field.field_key, val)
        }}
      />
      <Button onClick={() => void onSave(field.field_key, val)}>
        save
      </Button>
    </li>
  )
}
