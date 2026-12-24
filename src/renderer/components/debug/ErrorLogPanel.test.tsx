import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ErrorLogPanel from './ErrorLogPanel'

const entries = [
  { id: '1', level: 'error', source: 'main', message: 'Disk full', detail: 'ENOSPC', timestamp: 0, category: 'infra' },
  { id: '2', level: 'warn', source: 'renderer', message: 'Slow reply', timestamp: 1 },
  { id: '3', level: 'info', source: 'main', message: 'Started', timestamp: 2 },
]

let electron: Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  electron = {
    logGetEntries: vi.fn(async () => ({ success: true, entries })),
    logClear: vi.fn(async () => ({ success: true })),
    logOpenFile: vi.fn(),
  }
  vi.stubGlobal('electron', electron)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => vi.unstubAllGlobals())

const open = async () => {
  render(<ErrorLogPanel embedded />)
  await screen.findByText('Disk full')
}

it('filters the log by the level marks, which show each count', async () => {
  await open()
  const errors = screen.getByRole('button', { name: /errors: 1/i })
  expect(errors.querySelector('svg')).toBeTruthy()
  expect(screen.getAllByRole('img', { name: 'Error' })).toHaveLength(1)
  act(() => fireEvent.click(errors))
  expect(errors.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByText('Disk full')).toBeTruthy()
  expect(screen.queryByText('Slow reply')).toBeNull()

  act(() => fireEvent.click(screen.getByRole('button', { name: /warnings: 1/i })))
  expect(screen.getByText('Slow reply')).toBeTruthy()
  expect(screen.queryByText('Disk full')).toBeNull()
})

it('keeps the error detail and its next step visible', async () => {
  await open()
  expect(screen.getByText('ENOSPC')).toBeTruthy()
  expect(screen.getByText(/Check free space/)).toBeTruthy()
})

it('asks before Clear empties the log file, and does nothing when the person says no', async () => {
  await open()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear' })))
  expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/log file/i))
  expect(electron.logClear).not.toHaveBeenCalled()
  confirm.mockReturnValueOnce(true)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear' })))
  expect(electron.logClear).toHaveBeenCalledTimes(1)
})

it('names its icon buttons, and puts the log file path in a tooltip, not a title', async () => {
  await open()
  const file = screen.getByRole('button', { name: 'Open log file' })
  expect(file.getAttribute('aria-description')).toMatch(/arcrelay\.log/)
  expect(screen.getByRole('button', { name: /copy/i })).toBeTruthy()
  expect(document.querySelector('[title]')).toBeNull()
})

it('tells loading, empty and failed apart', async () => {
  let finish: (value: unknown) => void = () => {}
  electron.logGetEntries.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  render(<ErrorLogPanel embedded />)
  expect(screen.getByText(/loading/i)).toBeTruthy()
  expect(screen.queryByText(/no log entries/i)).toBeNull()
  await act(async () => finish({ success: true, entries: [] }))
  expect(screen.getByText(/no log entries/i)).toBeTruthy()
})

it('says when the log could not be read', async () => {
  electron.logGetEntries.mockRejectedValueOnce(new Error('EACCES'))
  render(<ErrorLogPanel embedded />)
  expect(await screen.findByText(/could not read the log.*EACCES/i)).toBeTruthy()
  expect(screen.queryByText(/no log entries/i)).toBeNull()
})

it('keeps saying the log was not cleared after it reads the log again', async () => {
  await open()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  electron.logClear.mockResolvedValueOnce({ success: false })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear' })))
  expect(screen.getByRole('alert').textContent).toMatch(/could not clear the log/i)
  electron.logClear.mockRejectedValueOnce(new Error('EPERM'))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Clear' })))
  expect(screen.getByRole('alert').textContent).toMatch(/could not clear the log.*EPERM/i)
})

it('shows every level again when the active level mark is pressed again', async () => {
  await open()
  const errors = screen.getByRole('button', { name: /errors: 1/i })
  act(() => fireEvent.click(errors))
  act(() => fireEvent.click(errors))
  expect(errors.getAttribute('aria-pressed')).toBe('false')
  expect(screen.getByText('Slow reply')).toBeTruthy()
  expect(screen.getByText('Disk full')).toBeTruthy()
})

it('treats a refused read as failed, not as an empty log', async () => {
  electron.logGetEntries.mockResolvedValueOnce({ success: false })
  render(<ErrorLogPanel embedded />)
  expect(await screen.findByText(/could not read the log/i)).toBeTruthy()
  expect(screen.queryByText(/no log entries/i)).toBeNull()
})
