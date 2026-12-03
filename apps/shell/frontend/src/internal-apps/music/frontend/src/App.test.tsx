import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MusicApp } from './App'

describe('MusicApp', () => {
  it('lists focus audio tracks and cycles selection', async () => {
    const user = userEvent.setup()
    render(<MusicApp instanceId="mu1" size="2x1" mode="widget" />)
    expect(screen.getAllByText('Warm Harmonic Drone').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'next track' }))
    expect(screen.getAllByText('Quiet Terminal Rain').length).toBeGreaterThan(0)
    expect(screen.getByText('filtered pink noise · soft canopy')).toBeInTheDocument()
  })
})
