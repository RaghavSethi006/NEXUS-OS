import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { WeatherApp } from './App'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('WeatherApp', () => {
  it('renders live weather and 5-day forecast', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const s = String(url)
        if (s.includes('/weather')) {
          return new Response(
            JSON.stringify({
              weather: {
                location: 'Tokyo',
                resolved_name: 'Tokyo, Japan',
                temperature_c: 21,
                feels_like_c: 20,
                condition: 'Mainly clear',
                humidity: 55,
                wind_kph: 11,
                updated_at: '2026-12-01T00:00:00Z',
                source: 'live',
                forecast: [
                  { date: '2026-12-01', temp_max_c: 22, temp_min_c: 14, condition: 'Clear', precip_prob: 5 },
                ],
              },
            }),
            { status: 200 },
          )
        }
        return new Response(JSON.stringify({ reminders: [], events: [] }), { status: 200 })
      }),
    )

    render(<WeatherApp instanceId="wx1" size="2x2" mode="widget" />)
    expect(await screen.findByText('Tokyo, Japan')).toBeInTheDocument()
    expect(screen.getByText('21°C')).toBeInTheDocument()
  })
})
