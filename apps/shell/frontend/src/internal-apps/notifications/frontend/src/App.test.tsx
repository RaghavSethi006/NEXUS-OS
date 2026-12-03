import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/ui/testing/fixtures'
import { NotificationsApp } from './App'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('NotificationsApp', () => {
  it('renders unread notifications from engine', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            notifications: [
              {
                id: 'n1',
                title: 'Build Complete',
                body: 'All checks green',
                source: 'system',
                level: 'info',
                read: false,
                created_at: '2026-12-01T00:00:00Z',
              },
            ],
            unread: 1,
          }),
          { status: 200 },
        ),
      ),
    )

    renderWithProviders(<NotificationsApp instanceId="n1" size="2x1" mode="widget" />)
    expect(await screen.findByText('Build Complete')).toBeInTheDocument()
    expect(screen.getByText('unread (1)')).toBeInTheDocument()
  })
})
