import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge, Button, EmptyState, Input, Label, SearchField, Textarea } from '@/ui'
import type { AppProps } from '@/apps/types'
import { sizeDims } from '@/wm/layout'
import { engineBaseUrl } from '@/shell/engineConfig'
import { subscribeDataChanged } from '@/shell/events/bus'
import './mail.css'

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

type Folder = 'inbox' | 'sent' | 'archive'

export function MailApp({ size, mode }: AppProps) {
  const { w, h } = sizeDims(size)
  const compact = w <= 1 && h <= 1 && mode !== 'fullscreen'
  const split = mode === 'fullscreen' || (w >= 2 && h >= 2)

  const [messages, setMessages] = useState<MailMessage[]>([])
  const [folder, setFolder] = useState<Folder>('inbox')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('')

  const base = engineBaseUrl().replace(/\/$/, '')

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${base}/api/v1/mail?folder=all`)
      if (!res.ok) throw new Error(`${res.status}`)
      const data = (await res.json()) as { messages: MailMessage[] }
      setMessages(data.messages ?? [])
    } catch {
      setStatus('x engine offline — mailbox unavailable')
    } finally {
      setLoading(false)
    }
  }, [base])

  useEffect(() => {
    void refresh()
    return subscribeDataChanged('mail', () => void refresh())
  }, [refresh])

  const unreadCount = useMemo(
    () => messages.filter((m) => m.folder === 'inbox' && !m.read).length,
    [messages],
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return messages
      .filter((m) => m.folder === folder)
      .filter((m) =>
        q
          ? `${m.subject} ${m.from} ${m.to} ${m.body}`.toLowerCase().includes(q)
          : true,
      )
  }, [messages, folder, query])

  const selected = visible.find((m) => m.id === selectedId) ?? visible[0] ?? null

  const patchMail = async (id: string, patch: { read?: boolean; folder?: Folder }) => {
    try {
      const res = await fetch(`${base}/api/v1/mail/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) return
      const data = (await res.json()) as { message: MailMessage }
      setMessages((prev) => prev.map((m) => (m.id === id ? data.message : m)))
    } catch {
      setStatus('x failed to update message')
    }
  }

  const removeMail = async (id: string) => {
    try {
      const res = await fetch(`${base}/api/v1/mail/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (!res.ok) return
      setMessages((prev) => prev.filter((m) => m.id !== id))
      setStatus('message deleted')
    } catch {
      setStatus('x delete failed')
    }
  }

  const sendMessage = async () => {
    if (!to.trim() || !subject.trim()) {
      setStatus('x recipient and subject required')
      return
    }
    try {
      const res = await fetch(`${base}/api/v1/mail/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: to.trim(), subject: subject.trim(), body }),
      })
      if (!res.ok) {
        setStatus(`x send failed (${res.status})`)
        return
      }
      const data = (await res.json()) as { message: MailMessage }
      setMessages((prev) => [data.message, ...prev])
      setTo('')
      setSubject('')
      setBody('')
      setComposing(false)
      setFolder('sent')
      setSelectedId(data.message.id)
      setStatus(`sent to ${data.message.to}`)
    } catch {
      setStatus('x failed to send message')
    }
  }

  if (compact) {
    return (
      <div className="w-mail w-mail-compact">
        <div className="w-mail-compact-num">{unreadCount}</div>
        <div className="w-mail-sub">unread in inbox</div>
        {messages[0] ? <div className="w-mail-compact-subj">{messages[0].subject}</div> : null}
      </div>
    )
  }

  return (
    <div className="w-mail" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-mail-head">
        <div className="w-mail-folders" role="tablist" aria-label="mail folders">
          {(['inbox', 'sent', 'archive'] as Folder[]).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={folder === f}
              className="w-mail-tab"
              data-active={folder === f || undefined}
              onClick={() => {
                setFolder(f)
                setComposing(false)
              }}
            >
              {f}
              {f === 'inbox' && unreadCount > 0 ? ` (${unreadCount})` : ''}
            </button>
          ))}
        </div>
        <div className="w-mail-head-actions">
          <Button variant={composing ? 'action' : 'default'} onClick={() => setComposing((v) => !v)}>
            {composing ? 'cancel compose' : 'compose'}
          </Button>
        </div>
      </header>

      <SearchField
        label="search mail"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Filter sender, subject, or body…"
      />

      {composing ? (
        <section className="w-mail-compose" aria-label="compose mail">
          <Label>new message</Label>
          <Input aria-label="recipient" value={to} onChange={(e) => setTo(e.target.value)} placeholder="to@workspace.local" />
          <Input aria-label="subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject…" />
          <Textarea aria-label="message body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write message…" />
          <div className="w-mail-compose-actions">
            <Button variant="action" onClick={() => void sendMessage()}>
              send
            </Button>
          </div>
        </section>
      ) : loading ? (
        <EmptyState hint="loading workspace mailbox…" />
      ) : visible.length === 0 ? (
        <EmptyState hint={`no messages in ${folder}`} />
      ) : (
        <div className="w-mail-body" data-split={split || undefined}>
          <ul className="w-mail-list" aria-label="Mail messages">
            {visible.map((msg) => (
              <li key={msg.id}>
                <button
                  type="button"
                  className="w-mail-row"
                  data-unread={!msg.read || undefined}
                  aria-current={selected?.id === msg.id ? 'true' : undefined}
                  onClick={() => {
                    setSelectedId(msg.id)
                    if (!msg.read) void patchMail(msg.id, { read: true })
                  }}
                >
                  <div className="w-mail-row-top">
                    <span className="w-mail-from">{folder === 'sent' ? msg.to : msg.from}</span>
                    {!msg.read ? <Badge tone="accent">new</Badge> : null}
                  </div>
                  <div className="w-mail-subject">{msg.subject}</div>
                </button>
              </li>
            ))}
          </ul>

          {split && selected ? (
            <article className="w-mail-detail" aria-label="message reader">
              <div className="w-mail-detail-head">
                <h3 className="w-mail-detail-subj">{selected.subject}</h3>
                <div className="w-mail-detail-actions">
                  <Button
                    onClick={() => {
                      setComposing(true)
                      setTo(selected.from)
                      setSubject(selected.subject.startsWith('Re:') ? selected.subject : `Re: ${selected.subject}`)
                    }}
                  >
                    reply
                  </Button>
                  <Button
                    onClick={() =>
                      void patchMail(selected.id, { folder: selected.folder === 'archive' ? 'inbox' : 'archive' })
                    }
                  >
                    {selected.folder === 'archive' ? 'unarchive' : 'archive'}
                  </Button>
                  <Button onClick={() => void removeMail(selected.id)}>delete</Button>
                </div>
              </div>
              <div className="w-mail-sub">
                from {selected.from} · to {selected.to}
              </div>
              <pre className="w-mail-detail-body">{selected.body}</pre>
            </article>
          ) : null}
        </div>
      )}

      {status ? (
        <div className="w-mail-sub" role="status">
          {status}
        </div>
      ) : null}
    </div>
  )
}
