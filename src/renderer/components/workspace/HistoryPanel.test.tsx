import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import HistoryPanel from './HistoryPanel'

const openRoutingLogs = (entries: object[]) => {
  Object.assign(window, {
    electron: {
      routingGetDates: async () => ({ success: true, dates: ['2026-03-01'] }),
      routingGetEntries: vi.fn(async () => ({ success: true, entries })),
    },
  })
  render(<HistoryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Routing Logs' }))
}

it('opens an old routing log that still has a confidence field, without showing it', async () => {
  openRoutingLogs([{ timestamp: '2026-03-01T09:00:00.000Z', queryPreview: 'Old question', chosenTier: 'haiku', reason: 'Short', confidence: 0.72, wasOverridden: false }])
  expect(await screen.findByText('Old question')).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/confidence|72%/i)
})

it('opens a routing log without a confidence field', async () => {
  openRoutingLogs([{ timestamp: '2026-03-01T09:00:00.000Z', queryPreview: 'New question', chosenTier: 'ollama', reason: 'Local', wasOverridden: false }])
  expect(await screen.findByText('New question')).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/NaN/)
})
