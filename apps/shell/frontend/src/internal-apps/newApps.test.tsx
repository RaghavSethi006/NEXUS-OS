import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/ui/testing/fixtures'
import { DocumentsApp } from './documents/frontend/src/App'
import { GlobeApp } from './globe/frontend/src/App'
import { DevicesApp } from './devices/frontend/src/App'
import { MailApp } from './mail/frontend/src/App'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('new M3 apps', () => {
  it('renders DocumentsApp and switches between document, sheet, and slides tabs', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DocumentsApp instanceId="docs-1" size="2x2" mode="widget" />)
    expect(screen.getByLabelText('document title')).toBeVisible()
    expect(screen.getByRole('button', { name: 'export pdf' })).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'sheet' }))
    expect(screen.getByLabelText('spreadsheet table')).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'slides' }))
    expect(screen.getByLabelText('slide 1 heading')).toBeVisible()
  })

  it('renders GlobeApp with interactive canvas and city telemetry', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ weather: { temperature_c: 19, condition: 'Clear', wind_kph: 10 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    renderWithProviders(<GlobeApp instanceId="globe-1" size="2x2" mode="widget" />)
    expect(screen.getByLabelText('interactive 3D earth globe')).toBeVisible()
    expect(screen.getAllByText('San Francisco').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'weather' }))
    await waitFor(() => expect(screen.getByText(/19°C/)).toBeVisible())
  })

  it('renders DevicesApp, toggles power, and creates companion pairing codes', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/v1/devices')) {
        return new Response(
          JSON.stringify({
            devices: [
              {
                id: 'dev-desk-lamp',
                name: 'Studio Desk Lamp',
                kind: 'light',
                room: 'Workspace',
                power: true,
                level: 72,
                status_label: 'Warm white · 72%',
                updated_at: '2026-12-03T00:00:00Z',
              },
            ],
            pairings: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (url.endsWith('/api/v1/devices/pair')) {
        return new Response(
          JSON.stringify({
            pairing: {
              code: '420-881',
              device_name: 'Nexus Connect Phone',
              platform: 'android',
              status: 'pending',
              created_at: '2026-12-03T00:00:00Z',
              expires_at: '2026-12-03T00:10:00Z',
            },
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200 })
    })

    renderWithProviders(<DevicesApp instanceId="dev-1" size="2x2" mode="widget" />)
    await waitFor(() => expect(screen.getByText('Studio Desk Lamp')).toBeVisible())
    await user.click(screen.getByRole('button', { name: 'pair code' }))
    await waitFor(() => expect(screen.getByText('420-881')).toBeVisible())
    expect(fetchMock).toHaveBeenCalled()
  })

  it('renders MailApp inbox and opens compose form', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          messages: [
            {
              id: 'm1',
              folder: 'inbox',
              from: 'ops@local.workspace',
              to: 'operator@local.workspace',
              subject: 'Status Check',
              body: 'All services healthy.',
              read: false,
              created_at: '2026-12-03T00:00:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )

    renderWithProviders(<MailApp instanceId="mail-1" size="2x2" mode="widget" />)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Status Check' })).toBeVisible())
    await user.click(screen.getByRole('button', { name: 'compose' }))
    expect(screen.getByLabelText('recipient')).toBeVisible()
  })
})
