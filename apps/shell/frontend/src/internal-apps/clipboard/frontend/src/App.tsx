import { useCallback, useEffect, useState } from 'react'
import { Button, Input, SearchField } from '@/ui'
import { sizeDims } from '@/wm/layout'
import type { AppProps } from '@/apps/types'
import './clipboard.css'

export interface ClipEntry {
  id: string
  text: string
  pinned: boolean
  createdAt: string
}

const CLIP_KEY = 'nexus-clipboard-v1'
const MAX_CLIPS = 50

function readClips(): ClipEntry[] {
  try {
    const raw = localStorage.getItem(CLIP_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveClips(entries: ClipEntry[]) {
  try {
    localStorage.setItem(CLIP_KEY, JSON.stringify(entries.slice(0, MAX_CLIPS)))
  } catch {
    /* ignore */
  }
}

export function ClipboardApp({ size, mode }: AppProps) {
  const { w, h } = sizeDims(size)
  const tiny = w === 1 && h === 1 && mode !== 'fullscreen'

  const [entries, setEntries] = useState<ClipEntry[]>(readClips)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState('')
  const [paused, setPaused] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const pushText = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text || paused) return
      setEntries((prev) => {
        const deduped = prev.filter((item) => item.text !== text)
        const next: ClipEntry[] = [
          {
            id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            text,
            pinned: false,
            createdAt: new Date().toISOString(),
          },
          ...deduped,
        ].slice(0, MAX_CLIPS)
        saveClips(next)
        return next
      })
    },
    [paused],
  )

  useEffect(() => {
    const onCopy = () => {
      const sel = window.getSelection?.()?.toString() ?? ''
      if (sel.trim()) pushText(sel)
    }
    document.addEventListener('copy', onCopy)
    document.addEventListener('cut', onCopy)
    return () => {
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('cut', onCopy)
    }
  }, [pushText])

  const copyBack = async (item: ClipEntry) => {
    try {
      await navigator.clipboard?.writeText(item.text)
    } catch {
      /* fallback silent */
    }
    setCopiedId(item.id)
    window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1500)
  }

  const pasteFromSystem = async () => {
    try {
      const txt = await navigator.clipboard?.readText()
      if (txt) pushText(txt)
    } catch {
      /* browser permission denied without focus gesture */
    }
  }

  const togglePin = (id: string) => {
    setEntries((prev) => {
      const next = prev.map((e) => (e.id === id ? { ...e, pinned: !e.pinned } : e))
      saveClips(next)
      return next
    })
  }

  const removeEntry = (id: string) => {
    setEntries((prev) => {
      const next = prev.filter((e) => e.id !== id)
      saveClips(next)
      return next
    })
  }

  const clearUnpinned = () => {
    setEntries((prev) => {
      const next = prev.filter((e) => e.pinned)
      saveClips(next)
      return next
    })
  }

  const filtered = entries
    .filter((e) => !query.trim() || e.text.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))

  if (tiny) {
    return (
      <div className="w-clip" data-view="compact">
        <span className="w-clip-big">{entries.length}</span>
        <span className="w-clip-sub">{paused ? 'capture paused' : 'clips saved'}</span>
        {entries[0] && (
          <button type="button" className="w-clip-btn" onClick={() => void copyBack(entries[0])}>
            copy latest
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="w-clip" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-clip-head">
        <SearchField
          label="search clipboard history"
          placeholder="filter clips…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button onClick={() => setPaused((p) => !p)}>
          {paused ? 'resume' : 'pause'}
        </Button>
        <Button onClick={() => void pasteFromSystem()}>
          read clipboard
        </Button>
        <Button onClick={clearUnpinned}>
          clear
        </Button>
      </header>

      <div className="w-clip-add">
        <Input
          aria-label="add clip snippet"
          placeholder="save snippet to clipboard history…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) {
              pushText(draft)
              setDraft('')
            }
          }}
        />
        <Button
          variant="action"
          onClick={() => {
            if (draft.trim()) {
              pushText(draft)
              setDraft('')
            }
          }}
        >
          + save
        </Button>
      </div>

      {filtered.length === 0 ? (
        <div className="w-clip-empty">copy text anywhere or add a snippet above.</div>
      ) : (
        <ul className="w-clip-list">
          {filtered.map((item) => (
            <li key={item.id} className="w-clip-row" data-pinned={item.pinned || undefined}>
              <pre className="w-clip-text">{item.text}</pre>
              <div className="w-clip-tools">
                <button type="button" className="w-clip-btn" onClick={() => void copyBack(item)}>
                  {copiedId === item.id ? 'copied' : 'copy'}
                </button>
                <button type="button" className="w-clip-btn" onClick={() => togglePin(item.id)}>
                  {item.pinned ? 'unpin' : 'pin'}
                </button>
                <button type="button" className="w-clip-btn" onClick={() => removeEntry(item.id)}>
                  x
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
