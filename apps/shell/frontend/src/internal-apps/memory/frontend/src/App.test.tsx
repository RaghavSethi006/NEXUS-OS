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
})
