import { useCallback, useEffect, useState } from 'react'
import { Badge, Button, useDesktopCommands } from '@/ui'
import { engineBaseUrl } from '@/shell/engineConfig'
import { emitDataChanged, subscribeDataChanged } from '@/shell/events/bus'
import { sizeDims } from '@/wm/layout'
import type { AppProps } from '@/apps/types'
import './notifications.css'

export interface NotificationItem {
  id: string
  title: string
  body: string
  source: string
  level: 'info' | 'warn' | 'error'
  read: boolean
  created_at: string
}

export function NotificationsApp({ size, mode }: AppProps) {
  const commands = useDesktopCommands()
  const { w, h } = sizeDims(size)
  const tiny = w === 1 && h === 1 && mode !== 'fullscreen'

  const [items, setItems] = useState<NotificationItem[]>([])
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const [offline, setOffline] = useState(false)
  const baseUrl = engineBaseUrl().replace(/\/$/, '')

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${baseUrl}/api/v1/notifications`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as { notifications?: NotificationItem[] }
      setItems(data.notifications ?? [])
      setOffline(false)
    } catch {
      setOffline(true)
    }
  }, [baseUrl])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 8000)
    const unsub = subscribeDataChanged('notifications', () => void load())
    return () => {
      window.clearInterval(timer)
      unsub()
    }
  }, [load])

  const unread = items.filter((i) => !i.read).length
  const visible = filter === 'unread' ? items.filter((i) => !i.read) : items

  const toggleRead = async (item: NotificationItem) => {
    try {
      await fetch(`${baseUrl}/api/v1/notifications/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ read: !item.read }),
      })
      await load()
      emitDataChanged('notifications')
    } catch {
      /* ignore */
    }
  }

  const markAllRead = async () => {
    try {
      await fetch(`${baseUrl}/api/v1/notifications/read-all`, { method: 'POST' })
      await load()
      emitDataChanged('notifications')
    } catch {
      /* ignore */
    }
  }

  const clearAll = async () => {
    try {
      await fetch(`${baseUrl}/api/v1/notifications`, { method: 'DELETE' })
      await load()
      emitDataChanged('notifications')
    } catch {
      /* ignore */
    }
  }

  if (tiny) {
    return (
      <div className="w-notif" data-view="compact">
        <span className="w-notif-big">{offline ? '—' : unread}</span>
        <span className="w-notif-sub">{offline ? 'engine offline' : 'unread alerts'}</span>
        <button type="button" className="w-notif-btn" onClick={() => commands.fullscreen('notifications')}>
          open inbox
        </button>
      </div>
    )
  }

  return (
    <div className="w-notif" data-view={mode === 'fullscreen' ? 'full' : 'card'}>
      <header className="w-notif-head">
        <div className="w-notif-filters">
          <button
            type="button"
            className="w-notif-btn"
            data-active={filter === 'all' || undefined}
            onClick={() => setFilter('all')}
          >
            all ({items.length})
          </button>
          <button
            type="button"
            className="w-notif-btn"
            data-active={filter === 'unread' || undefined}
            onClick={() => setFilter('unread')}
          >
            unread ({unread})
          </button>
        </div>
        <div className="w-notif-actions">
          <Button onClick={() => void markAllRead()} disabled={unread === 0}>
            mark all read
          </Button>
          <Button onClick={() => void clearAll()} disabled={items.length === 0}>
            clear
          </Button>
        </div>
      </header>

      {offline ? (
        <div className="w-notif-empty">
          <span>x engine offline — notifications unavailable</span>
          <Button onClick={() => void load()}>
            retry
          </Button>
        </div>
      ) : visible.length === 0 ? (
        <div className="w-notif-empty">inbox clear — no pending notifications.</div>
      ) : (
        <ul className="w-notif-list">
          {visible.map((item) => (
            <li key={item.id} className="w-notif-row" data-unread={!item.read || undefined}>
              <div className="w-notif-row-top">
                <Badge tone={item.read ? 'default' : 'accent'}>{item.source}</Badge>
                <strong className="w-notif-title">{item.title}</strong>
                <button type="button" className="w-notif-btn w-notif-mark" onClick={() => void toggleRead(item)}>
                  {item.read ? 'unread' : 'read'}
                </button>
              </div>
              {item.body && <p className="w-notif-body">{item.body}</p>}
              <span className="w-notif-time">{new Date(item.created_at).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
