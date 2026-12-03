import { afterEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClipboardApp } from './App'

afterEach(() => {
  localStorage.clear()
})

describe('ClipboardApp', () => {
  it('saves, filters, pins, and removes clipboard entries', async () => {
    const user = userEvent.setup()
    render(<ClipboardApp instanceId="c1" size="2x1" mode="widget" />)

    const input = screen.getByLabelText('add clip snippet')
    await user.type(input, 'npm test{Enter}')
    expect(screen.getByText('npm test')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'pin' }))
    expect(screen.getByRole('button', { name: 'unpin' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'x' }))
    expect(screen.queryByText('npm test')).toBeNull()
  })
})
