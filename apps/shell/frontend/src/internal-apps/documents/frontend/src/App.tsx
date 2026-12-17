import { useEffect, useState } from 'react'
import { Badge, Button, Input, Tabs, Textarea } from '@/ui'
import type { AppProps } from '@/apps/types'
import { sizeDims } from '@/wm/layout'
import { engineBaseUrl } from '@/shell/engineConfig'
import { emitDataChanged } from '@/shell/events/bus'
import './documents.css'

type DocKind = 'doc' | 'sheet' | 'slides'
type ExportFormat = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'md'

interface SlideItem {
  heading: string
  bulletsText: string
}

const DRAFT_KEY = 'nexus-documents-draft-v1'

const DEFAULT_TITLE = 'Nexus Quarterly Brief'
const DEFAULT_BODY =
  'Executive Summary\n\nNexus OS keeps your desktop organized across virtual pages while persisting notes, schedules, memory proposals, and workspace artifacts locally.\n\nAction Items\n- Review pending memory proposals in Memory [m].\n- Export final deliverables as PDF, DOCX, XLSX, or PPTX.'

const DEFAULT_ROWS: string[][] = [
  ['Metric', 'Q1', 'Q2', 'Target'],
  ['Active Agents', '12', '18', '24'],
  ['Latency (ms)', '42', '36', '30'],
  ['Completion (%)', '94', '97', '99'],
]

const DEFAULT_SLIDES: SlideItem[] = [
  {
    heading: 'Nexus OS Workspace Brief',
    bulletsText: 'Local-first shell with deterministic NLU\nApproval-gated tools & memory tiers\nReal binary document & deck exports',
  },
  {
    heading: 'Next Milestones',
    bulletsText: 'Multi-desktop rules & layout templates\nProactive background scheduler\nCompanion bridge & IoT scene controls',
  },
]

interface StoredDraft {
  kind?: DocKind
  title?: string
  body?: string
  rows?: string[][]
  slides?: SlideItem[]
}

function loadDraft(): StoredDraft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return typeof parsed === 'object' && parsed ? (parsed as StoredDraft) : {}
  } catch {
    return {}
  }
}

export function DocumentsApp({ size, mode }: AppProps) {
  const { w, h } = sizeDims(size)
  const compact = w <= 1 && h <= 1 && mode !== 'fullscreen'

  const [initialDraft] = useState(loadDraft)
  const [kind, setKind] = useState<DocKind>(initialDraft.kind ?? 'doc')
  const [title, setTitle] = useState(initialDraft.title ?? DEFAULT_TITLE)
  const [body, setBody] = useState(initialDraft.body ?? DEFAULT_BODY)
  const [rows, setRows] = useState<string[][]>(initialDraft.rows?.length ? initialDraft.rows : DEFAULT_ROWS)
  const [slides, setSlides] = useState<SlideItem[]>(initialDraft.slides?.length ? initialDraft.slides : DEFAULT_SLIDES)
  const [busy, setBusy] = useState<string | null>(null)
  const [status, setStatus] = useState<string>('ready to export')

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ kind, title, body, rows, slides }))
    } catch {
      /* ignore storage errors */
    }
  }, [kind, title, body, rows, slides])

  const base = engineBaseUrl().replace(/\/$/, '')

  const payloadForExport = (format: ExportFormat, saveToFiles: boolean) => ({
    format,
    title: title.trim() || 'Nexus Document',
    ...(kind === 'doc' ? { body } : {}),
    ...(kind === 'sheet' ? { rows } : {}),
    ...(kind === 'slides'
      ? {
          slides: slides.map((s) => ({
            heading: s.heading || 'Slide',
            bullets: s.bulletsText
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean),
          })),
        }
      : {}),
    save_to_files: saveToFiles,
  })

  const runExport = async (format: ExportFormat, saveToFiles = false) => {
    setBusy(format + (saveToFiles ? '-save' : ''))
    setStatus(`generating ${format.toUpperCase()}…`)
    try {
      const res = await fetch(`${base}/api/v1/documents/export`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payloadForExport(format, saveToFiles)),
      })
      if (!res.ok) {
        setStatus(`x export failed (${res.status})`)
        return
      }
      if (saveToFiles) {
        const data = (await res.json()) as { filename: string; bytes: number }
        setStatus(`saved ${data.filename} (${data.bytes} B) to Files`)
        emitDataChanged('files')
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const stem = (title.trim() || 'nexus-document').toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
      a.href = url
      a.download = `${stem}.${format}`
      a.click()
      URL.revokeObjectURL(url)
      setStatus(`downloaded ${stem}.${format} (${blob.size} B)`)
    } catch {
      setStatus('x engine offline — start engine to export binaries')
    } finally {
      setBusy(null)
    }
  }

  const updateCell = (rIdx: number, cIdx: number, value: string) => {
    setRows((prev) => prev.map((row, ri) => (ri === rIdx ? row.map((cell, ci) => (ci === cIdx ? value : cell)) : row)))
  }

  const addRow = () => {
    setRows((prev) => [...prev, Array(prev[0]?.length ?? 4).fill('')])
  }

  const removeLastRow = () => {
    setRows((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev))
  }

  const addCol = () => {
    setRows((prev) => prev.map((row, idx) => [...row, idx === 0 ? `Col ${row.length + 1}` : '']))
  }

  const removeLastCol = () => {
    setRows((prev) => ((prev[0]?.length ?? 0) > 1 ? prev.map((row) => row.slice(0, -1)) : prev))
  }

  const addSlide = () => {
    setSlides((prev) => [...prev, { heading: `Slide ${prev.length + 1}`, bulletsText: 'Key point 1\nKey point 2' }])
  }

  const removeSlide = (idx: number) => {
    setSlides((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))
  }

  const resetDraft = () => {
    setTitle(DEFAULT_TITLE)
    setBody(DEFAULT_BODY)
    setRows(DEFAULT_ROWS)
    setSlides(DEFAULT_SLIDES)
    setStatus('reset to sample draft')
  }

  if (compact) {
    return (
      <div className="w-docs w-docs-compact">
        <div className="w-docs-title-compact">{title}</div>
        <div className="w-docs-compact-actions">
          <Button onClick={() => void runExport('pdf')}>pdf</Button>
          <Button onClick={() => void runExport('docx')}>docx</Button>
        </div>
        <span className="w-docs-status">{status}</span>
      </div>
    )
  }

  const wordCount = body.trim() ? body.trim().split(/\s+/).length : 0

  return (
    <div className="w-docs" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-docs-head">
        <Input
          aria-label="document title"
          className="w-docs-title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Document title…"
        />
        <Badge tone="accent">{kind}</Badge>
        <Button onClick={resetDraft}>reset</Button>
      </header>

      <Tabs
        label="document mode"
        active={kind}
        onChange={(id) => setKind(id as DocKind)}
        tabs={[
          {
            id: 'doc',
            label: 'document',
            content: (
              <div className="w-docs-pane">
                <Textarea
                  aria-label="document body"
                  className="w-docs-editor"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write prose or Markdown…"
                />
                <div className="w-docs-meta">{wordCount} words · {body.length} chars</div>
              </div>
            ),
          },
          {
            id: 'sheet',
            label: 'sheet',
            content: (
              <div className="w-docs-pane">
                <div className="w-docs-sheet-wrap">
                  <table className="w-docs-sheet" aria-label="spreadsheet table">
                    <tbody>
                      {rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx}>
                              <input
                                type="text"
                                aria-label={`row ${rIdx + 1} col ${cIdx + 1}`}
                                value={cell}
                                onChange={(e) => updateCell(rIdx, cIdx, e.target.value)}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="w-docs-sheet-tools">
                  <div className="w-docs-compact-actions">
                    <Button onClick={addRow}>+ row</Button>
                    <Button disabled={rows.length <= 1} onClick={removeLastRow}>- row</Button>
                    <Button onClick={addCol}>+ col</Button>
                    <Button disabled={(rows[0]?.length ?? 0) <= 1} onClick={removeLastCol}>- col</Button>
                  </div>
                  <span className="w-docs-meta">{rows.length} rows × {rows[0]?.length ?? 0} cols</span>
                </div>
              </div>
            ),
          },
          {
            id: 'slides',
            label: 'slides',
            content: (
              <div className="w-docs-pane">
                <div className="w-docs-slides">
                  {slides.map((s, idx) => (
                    <div key={idx} className="w-docs-slide-card">
                      <div className="w-docs-slide-head">
                        <Input
                          aria-label={`slide ${idx + 1} heading`}
                          value={s.heading}
                          onChange={(e) =>
                            setSlides((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, heading: e.target.value } : item)),
                            )
                          }
                        />
                        {slides.length > 1 && (
                          <Button
                            aria-label={`delete slide ${idx + 1}`}
                            onClick={() => removeSlide(idx)}
                          >
                            remove
                          </Button>
                        )}
                      </div>
                      <Textarea
                        aria-label={`slide ${idx + 1} bullets`}
                        rows={3}
                        value={s.bulletsText}
                        onChange={(e) =>
                          setSlides((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, bulletsText: e.target.value } : item)),
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
                <div className="w-docs-sheet-tools">
                  <Button onClick={addSlide}>+ slide</Button>
                  <span className="w-docs-meta">{slides.length} slides</span>
                </div>
              </div>
            ),
          },
        ]}
      />

      <footer className="w-docs-foot">
        <div className="w-docs-exports">
          <Button variant="action" disabled={busy !== null} onClick={() => void runExport('pdf')}>
            export pdf
          </Button>
          <Button disabled={busy !== null} onClick={() => void runExport('docx')}>
            docx
          </Button>
          <Button disabled={busy !== null} onClick={() => void runExport('xlsx')}>
            xlsx
          </Button>
          <Button disabled={busy !== null} onClick={() => void runExport('pptx')}>
            pptx
          </Button>
          <Button disabled={busy !== null} onClick={() => void runExport('md')}>
            md
          </Button>
          <Button
            disabled={busy !== null}
            onClick={() => void runExport(kind === 'sheet' ? 'xlsx' : kind === 'slides' ? 'pptx' : 'pdf', true)}
          >
            save to files
          </Button>
        </div>
        <span className="w-docs-status" role="status">
          {status}
        </span>
      </footer>
    </div>
  )
}
