import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/ui/testing/fixtures'
import { MemoryApp } from './App'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('MemoryApp', () => {
  it('renders fetched memories, proposals badge, and tabs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const s = String(url)
        if (s.includes('/memory/search')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: 'mem-1',
                  title: 'Timezone',
                  content: 'Prefers UTC timestamps',
                  tier: 'M4',
                  kind: 'fact',
                  pinned: true,
                  sensitivity: 'normal',
                  forgotten: false,
                  updated_at: '2026-12-01T00:00:00Z',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (s.includes('/memory/proposals')) {
          return new Response(JSON.stringify({ proposals: [] }), { status: 200 })
        }
        if (s.includes('/memory/identity')) {
          return new Response(JSON.stringify({ fields: [] }), { status: 200 })
        }
        return new Response(
          JSON.stringify({
            healthy: true,
            index_mode: 'lexical',
            active_records: 1,
            pending_proposals: 0,
            repair_queue_size: 0,
            last_rebuild_at: null,
            recent_events: [],
          }),
          { status: 200 },
        )
      }),
    )

    renderWithProviders(<MemoryApp instanceId="m1" size="2x2" mode="widget" />)
    expect(await screen.findByText('Timezone')).toBeInTheDocument()
    expect(screen.getByText('Prefers UTC timestamps')).toBeInTheDocument()
  })

  it('shows honest offline banner when engine is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      }),
    )
    renderWithProviders(<MemoryApp instanceId="m2" size="2x2" mode="widget" />)
    expect(await screen.findByText(/engine offline/i)).toBeInTheDocument()
  })

  it('normalizes canonical engine fields and surfaces error notices on mutation failure', async () => {
    const user = (await import('@testing-library/user-event')).default.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const s = String(url)
        if (s.includes('/memory/search')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  memory_id: 'mem-canon-1',
                  title: 'Workspace Rule',
                  content: 'Prefer dark mode after sunset',
                  tier: 'M3',
                  kind: 'preference',
                  pinned: false,
                  sensitivity: 'normal',
                  status: 'active',
                  updated_at: '2026-12-01T00:00:00Z',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (s.includes('/memory/proposals')) {
          return new Response(
            JSON.stringify({
              proposals: [
                {
                  proposal_id: 'prop-1',
                  tier: 'M3',
                  kind: 'preference',
                  title: 'Auto-tile editor',
                  content: 'Keep terminal pinned below browser',
                  reason: 'inferred',
                  status: 'pending',
                  created_at: '2026-12-01T00:00:00Z',
                },
              ],
            }),
            { status: 200 },
          )
        }
        if (s.includes('/memory/identity')) {
          return new Response(JSON.stringify({ fields: [] }), { status: 200 })
        }
        if (s.includes('/forget')) {
          return new Response(JSON.stringify({ detail: 'Cannot forget locked record' }), { status: 400 })
        }
        if (s.includes('/memory/health')) {
          return new Response(
            JSON.stringify({
              healthy: true,
              index_mode: 'fts',
              active_records: 1,
              pending_proposals: 1,
              repair_queue_size: 0,
              last_rebuild_at: null,
              recent_events: [
                { event_id: 'ev-1', action: 'memory.create', detail: 'Seeded record', ts: '2026-12-01T00:00:00Z' },
              ],
            }),
            { status: 200 },
          )
        }
        return new Response(JSON.stringify({ ok: true }), { status: init?.method === 'POST' ? 200 : 200 })
      }),
    )

    renderWithProviders(<MemoryApp instanceId="m3" size="4x2" mode="fullscreen" />)
    expect(await screen.findByText('Workspace Rule')).toBeInTheDocument()

    // Forget fails -> displays structured error alert
    await user.click(screen.getByRole('button', { name: 'forget' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Cannot forget locked record/i)

    // Health tab displays normalized event_id / action / detail
    await user.click(screen.getByRole('tab', { name: /health/i }))
    expect(await screen.findByText('memory.create')).toBeInTheDocument()
    expect(screen.getByText('Seeded record')).toBeInTheDocument()
  })
})
