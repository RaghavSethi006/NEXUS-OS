import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/ui/testing/fixtures'
import { DocumentsApp } from './App'

beforeEach(() => {
  localStorage.removeItem('nexus-documents-draft-v1')
})

afterEach(() => {
  localStorage.removeItem('nexus-documents-draft-v1')
})

describe('DocumentsApp', () => {
  it('persists draft changes in localStorage and edits rows, columns, and slides', async () => {
    const user = userEvent.setup()
    renderWithProviders(<DocumentsApp instanceId="d1" size="4x2" mode="fullscreen" />)

    const title = screen.getByLabelText('document title')
    await user.clear(title)
    await user.type(title, 'Q4 Architecture Review')
    expect(JSON.parse(localStorage.getItem('nexus-documents-draft-v1')!).title).toBe('Q4 Architecture Review')

    await user.click(screen.getByRole('tab', { name: 'sheet' }))
    expect(screen.getByText('4 rows × 4 cols')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '+ col' }))
    expect(screen.getByText('4 rows × 5 cols')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '- row' }))
    expect(screen.getByText('3 rows × 5 cols')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'slides' }))
    expect(screen.getByText('2 slides')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'delete slide 1' }))
    expect(screen.getByText('1 slides')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'reset' }))
    expect(screen.getByLabelText('document title')).toHaveValue('Nexus Quarterly Brief')
  })
})
