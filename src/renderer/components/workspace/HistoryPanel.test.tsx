import { readFileSync } from 'fs'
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

it('tells loading, empty and failed lists apart', async () => {
  let answer: (value: object) => void = () => {}
  Object.assign(window, { electron: { sessionList: () => new Promise((resolve) => { answer = resolve }) } })
  const { unmount } = render(<HistoryPanel />)
  expect(screen.getByRole('img', { name: 'In progress' })).toBeTruthy()
  answer({ success: true, sessions: [] })
  expect(await screen.findByText('None yet')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /In progress|Failed/ })).toBeNull()
  unmount()

  Object.assign(window, { electron: { sessionList: async () => ({ success: false, sessions: [], error: 'disk unreadable' }) } })
  render(<HistoryPanel />)
  expect(await screen.findByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getByText('Could not read sessions: disk unreadable')).toBeTruthy()
  expect(screen.queryByText('None yet')).toBeNull()
})

it('has icon tabs with names and tooltips, and keeps the routing log note in a tooltip', () => {
  openRoutingLogs([])
  const routing = screen.getByRole('button', { name: 'Routing Logs' })
  expect(routing.textContent).toBe('')
  expect(routing.getAttribute('aria-pressed')).toBe('true')
  expect(routing.getAttribute('aria-description')).toMatch(/record of past routing decisions/)
  expect(screen.queryByText(/Routing Logs live here/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Open the learnings folder' })).toBeTruthy()
})

it('shows a token meter per routing entry, with the reason in a tooltip', async () => {
  openRoutingLogs([{ timestamp: '2026-03-01T09:00:00.000Z', queryPreview: 'Long question', chosenTier: 'sonnet', reason: 'Needs depth', wasOverridden: false, estimatedCost: 0.0123, requestTokens: { used: 1200, max: 8000, remaining: 6800 } }])
  const meter = await screen.findByRole('meter', { name: 'Request tokens (estimate)' })
  expect(meter.getAttribute('aria-valuetext')).toBe('1,200 of 8,000')
  expect(screen.queryByText('Needs depth')).toBeNull()
  expect(screen.getByText('sonnet').getAttribute('aria-description')).toMatch(/Needs depth/)
  expect(screen.getByText('est. $0.01')).toBeTruthy()
})

it('tells a session that is loading or failed to open apart from the prompt to pick one', async () => {
  let answer: (value: object) => void = () => {}
  Object.assign(window, {
    electron: {
      sessionList: async () => ({ success: true, sessions: [{ date: '2026-03-01', path: '/h/a', filename: '2026-03-01_10-00_chat_session.md' }] }),
      sessionRead: () => new Promise((resolve) => { answer = resolve }),
    },
  })
  render(<HistoryPanel />)
  expect(await screen.findByText('Select a session')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /2026-03-01/ }))
  expect(screen.getByRole('img', { name: 'In progress' })).toBeTruthy()
  expect(screen.queryByText('Select a session')).toBeNull()
  answer({ success: false, content: '', error: 'permission denied' })
  expect(await screen.findByText('Could not read the session: permission denied')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.queryByText('Select a session')).toBeNull()
})

it('shows the text of an opened learning', async () => {
  Object.assign(window, {
    electron: {
      learningsList: async () => ({ success: true, files: [{ date: '2026-03-02', path: '/l/b', filename: '2026-03-02_09-00_tip_learning.md' }] }),
      learningsRead: async () => ({ success: true, content: 'Pipes beat loops' }),
    },
  })
  render(<HistoryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Learnings' }))
  fireEvent.click(await screen.findByRole('button', { name: /2026-03-02/ }))
  expect(await screen.findByText('Pipes beat loops')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /In progress|Failed/ })).toBeNull()
})

it('shows a failed routing log read, with the exact estimated cost kept in the tooltip', async () => {
  Object.assign(window, { electron: { routingGetDates: async () => ({ success: false, dates: [], error: 'log missing' }) } })
  const { unmount } = render(<HistoryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Routing Logs' }))
  expect(await screen.findByText('Could not read the routing log: log missing')).toBeTruthy()
  unmount()

  openRoutingLogs([{ timestamp: '2026-03-01T09:00:00.000Z', queryPreview: 'Q', chosenTier: 'sonnet', reason: 'Needs depth.', wasOverridden: true, estimatedCost: 0.0123 }])
  expect((await screen.findByText('sonnet')).getAttribute('aria-description')).toMatch(/\$0\.0123/)
  expect(screen.getByText('overridden')).toBeTruthy()
})

it('lists sessions newest first, and says when this version cannot read them', async () => {
  Object.assign(window, {
    electron: {
      sessionList: async () => ({ success: true, sessions: [
        { date: '2026-03-01', path: '/h/2026-03-01_a', filename: '2026-03-01_10-00_old_session.md' },
        { date: '2026-03-05', path: '/h/2026-03-05_b', filename: '2026-03-05_10-00_new_session.md' },
      ] }),
    },
  })
  const { unmount } = render(<HistoryPanel />)
  const [first] = await screen.findAllByRole('button', { name: /2026-03-0/ })
  expect(first.textContent).toMatch(/2026-03-05/)
  unmount()

  Object.assign(window, { electron: {} })
  render(<HistoryPanel />)
  expect(await screen.findByText(/Could not read sessions: not available/)).toBeTruthy()
})

it('shows loading while another routing log date is read', async () => {
  let answer: (value: object) => void = () => {}
  Object.assign(window, {
    electron: {
      routingGetDates: async () => ({ success: true, dates: ['2026-03-02', '2026-03-01'] }),
      routingGetEntries: vi.fn()
        .mockResolvedValueOnce({ success: true, entries: [{ timestamp: '2026-03-02T09:00:00.000Z', queryPreview: 'Newer', chosenTier: 'haiku', reason: 'r', wasOverridden: false }] })
        .mockImplementationOnce(() => new Promise((resolve) => { answer = resolve })),
    },
  })
  render(<HistoryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Routing Logs' }))
  await screen.findByText('Newer')
  fireEvent.change(screen.getByRole('combobox', { name: 'Routing log date' }), { target: { value: '2026-03-01' } })
  expect(await screen.findByText('Loading')).toBeTruthy()
  expect(screen.queryByText('Newer')).toBeNull()
  answer({ success: true, entries: [] })
  expect(await screen.findByText('None yet')).toBeTruthy()
})

it('marks the selected tab with a bar in the accent, not only a colour', () => {
  Object.assign(window, { electron: {} })
  render(<HistoryPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Routing Logs' }))
  expect(screen.getByRole('button', { name: 'Routing Logs' }).classList.contains('arcrelay-tab-active')).toBe(true)
  const rule = readFileSync('src/renderer/index.css', 'utf8').match(/\.arcrelay-tab-active \{([^}]*)\}/)![1]
  expect(rule).toMatch(/box-shadow:[^;]*inset 0 -2px 0 var\(--arcrelay-accent/)
})
