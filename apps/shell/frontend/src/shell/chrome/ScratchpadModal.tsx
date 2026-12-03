import { useEffect, useRef, useState } from 'react'
import { Button } from '@/ui'
import { useAgent } from '../agent/agentStore'

const SCRATCHPAD_NOTE_KEY = 'nexus-scratchpad-note-v1'

export interface ScratchpadModalProps {
  open: boolean
  onClose: () => void
}

/**
 * Quake-style slide-down scratchpad drawer (W8): instant note capture plus a
 * live quick-command line that dispatches straight into the shell/agent.
 */
export function ScratchpadModal({ open, onClose }: ScratchpadModalProps) {
  const { store: agent } = useAgent()
  const [note, setNote] = useState<string>(() => {
    try {
      return localStorage.getItem(SCRATCHPAD_NOTE_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const [cmd, setCmd] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const noteRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    try {
      localStorage.setItem(SCRATCHPAD_NOTE_KEY, note)
    } catch {
      /* ignore */
    }
  }, [note])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => noteRef.current?.focus(), 40)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null

  const runQuick = async () => {
    const clean = cmd.trim()
    if (!clean) return
    setHistory((prev) => [`> ${clean}`, ...prev].slice(0, 8))
    setCmd('')
    await agent.ask(clean, 'ui')
  }

  return (
    <div
      className="nx-scratchpad-wrap"
      role="dialog"
      aria-modal="true"
      aria-label="scratchpad console"
    >
      <div className="nx-scratchpad-scrim" onClick={onClose} />
      <section className="nx-scratchpad nx-glass">
        <header className="nx-scratchpad-head">
          <span className="nx-scratchpad-title">scratchpad · quick console</span>
          <div className="nx-scratchpad-actions">
            <Button onClick={() => setNote('')}>clear note</Button>
            <Button onClick={onClose}>hide (esc)</Button>
          </div>
        </header>

        <textarea
          ref={noteRef}
          className="nx-scratchpad-note"
          aria-label="scratchpad note"
          placeholder="Jot transient thoughts, snippets, checklists (auto-saved locally)..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <form
          className="nx-scratchpad-cmd"
          onSubmit={(e) => {
            e.preventDefault()
            void runQuick()
          }}
        >
          <span className="nx-scratchpad-prompt">$</span>
          <input
            type="text"
            aria-label="quick command"
            placeholder="run command or ask nexus..."
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
          />
          <Button type="submit" variant="action">
            run
          </Button>
        </form>

        {history.length > 0 && (
          <ul className="nx-scratchpad-hist" aria-label="recent scratchpad commands">
            {history.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
