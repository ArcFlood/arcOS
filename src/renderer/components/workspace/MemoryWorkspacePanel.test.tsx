import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import MemoryWorkspacePanel from './MemoryWorkspacePanel'
import { useTraceStore } from '../../stores/traceStore'

const electron = (fields: object) => Object.assign(window, {
  electron: {
    memoryStatus: async () => ({ success: true, indexed_docs: 12, indexed_chunks: 340, db_size_mb: 4.2, last_indexed: '2026-12-01T10:00:00Z' }),
    memoryQuery: async () => ({ success: true, chunks: [], citations: [], query_time_ms: 3, total_results: 0 }),
    openExternal: vi.fn(),
    ...fields,
  },
})

const search = (text: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Search memory' }), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

beforeEach(() => useTraceStore.setState({ entries: [] }))

it('shows a failed status check as failed with its reason, and a dash, never 0, for each count', async () => {
  electron({ memoryStatus: async () => ({ success: false, error: 'connect ECONNREFUSED 127.0.0.1:8082' }) })
  render(<MemoryWorkspacePanel />)
  expect(await screen.findByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.queryByRole('img', { name: /Working|Not running/ })).toBeNull()
  expect(screen.getByText(/connect ECONNREFUSED 127\.0\.0\.1:8082/)).toBeTruthy()
  expect(screen.getAllByText('—')).toHaveLength(3)
  expect(screen.queryByText('0')).toBeNull()
  expect(screen.queryByText(/0 MB/)).toBeNull()
})

it('shows the counts, a working mark and the age of the index when online', async () => {
  electron({})
  render(<MemoryWorkspacePanel />)
  expect(await screen.findByRole('img', { name: 'Working' })).toBeTruthy()
  expect(screen.getByText('12')).toBeTruthy()
  expect(screen.getByText('340')).toBeTruthy()
  expect(screen.getByText('4.2 MB')).toBeTruthy()
  expect(screen.getByText(`Indexed ${new Date('2026-12-01T10:00:00Z').toLocaleDateString()}`)).toBeTruthy()
})

it('draws loading as in progress, not as working or off', () => {
  electron({ memoryStatus: () => new Promise(() => {}) })
  render(<MemoryWorkspacePanel />)
  expect(screen.getByRole('img', { name: 'In progress' })).toBeTruthy()
  expect(screen.getByText('Checking')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /Working|Not running/ })).toBeNull()
})

it('says an empty index is empty, with Re-index in reach', async () => {
  electron({ memoryStatus: async () => ({ success: true, indexed_docs: 0, indexed_chunks: 0, db_size_mb: 0 }) })
  render(<MemoryWorkspacePanel />)
  const never = await screen.findByText('Never indexed')
  // Running but empty needs an action, so it must not look done.
  expect(never.querySelector('[data-state]')!.getAttribute('data-state')).toBe('setup')
  expect(screen.getByRole('button', { name: 'Re-index' }).getAttribute('aria-disabled')).toBeNull()
})

it('tells no results, searching and a failed search apart', async () => {
  let answer: (value: object) => void = () => {}
  electron({ memoryQuery: () => new Promise((resolve) => { answer = resolve }) })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })

  search('fabric')
  expect(screen.getByText('Searching')).toBeTruthy()
  answer({ success: true, chunks: [], citations: [], query_time_ms: 3, total_results: 0 })
  expect(await screen.findByText('No results for "fabric"')).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'Failed' })).toBeNull()

  electron({ memoryQuery: async () => { throw new Error('connection refused') } })
  search('fabric')
  expect(await screen.findByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getByText(/connection refused/)).toBeTruthy()
})

it('opens a citation from an icon button with a name, and clears results back to the index', async () => {
  electron({
    memoryQuery: async () => ({
      success: true,
      chunks: [{ conversation_id: 'c', source_path: '/a.md', title: 'Fabric notes', date: '2026-11-01', source_type: 'obsidian', chunk_index: 0, chunk_type: 'section', speaker: 'mixed', text: 'pipes', score: 1 }],
      citations: [{ title: 'Fabric notes', date: '', source_type: 'obsidian', source_path: '/a.md', excerpt: '', score: 1, obsidian_uri: 'obsidian://a' }],
      query_time_ms: 3,
      total_results: 1,
    }),
  })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })
  search('fabric')
  fireEvent.click(await screen.findByRole('button', { name: 'Open Fabric notes in Obsidian' }))
  expect(window.electron.openExternal).toHaveBeenCalledWith('obsidian://a')
  fireEvent.click(screen.getByRole('button', { name: 'Clear results' }))
  expect(screen.queryByText('Fabric notes')).toBeNull()
  expect(screen.getByText('12')).toBeTruthy()
})

it('keeps the hygiene explanation in the Scan tooltip, and uses no title attributes', async () => {
  electron({})
  const { container } = render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })
  expect(screen.queryByText(/Finds empty/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Scan' }).getAttribute('aria-description')).toMatch(/Finds empty, under-1KB, duplicate or placeholder memory files/)
  expect(container.querySelector('[title]')).toBeNull()
})

it('reads each count as not known, and keeps Re-index off, while the status check fails', async () => {
  electron({ memoryStatus: async () => ({ success: false }) })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Failed' })
  expect(screen.getAllByText('Not known')).toHaveLength(3)
  const reindex = screen.getByRole('button', { name: 'Re-index' })
  expect(reindex.getAttribute('aria-disabled')).toBe('true')
  expect(reindex.getAttribute('aria-description')).toMatch(/could not be checked/)
})

it('shows a status call that throws as failed with its message', async () => {
  electron({ memoryStatus: async () => { throw new Error('IPC gone') } })
  render(<MemoryWorkspacePanel />)
  expect(await screen.findByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getByText(/IPC gone/)).toBeTruthy()
})

it('draws a running index as in progress, never as working', async () => {
  electron({ memoryStatus: async () => ({ success: true, indexed_docs: 3, indexed_chunks: 9, db_size_mb: 1, ingest_running: true }) })
  render(<MemoryWorkspacePanel />)
  expect(await screen.findByText('Indexing')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'In progress' })).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'Working' })).toBeNull()
})

it('draws an offline service as off, never in progress, even with a stale index flag', async () => {
  electron({ memoryStatus: async () => ({ success: true, running: false, indexed_docs: 3, indexed_chunks: 9, db_size_mb: 1, ingest_running: true }) })
  render(<MemoryWorkspacePanel />)
  expect(await screen.findByText(/Offline/)).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Not running' })).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'In progress' })).toBeNull()
})

it('shows Indexing while a re-index call runs, then its error with a failed mark', async () => {
  let answer: (value: object) => void = () => {}
  electron({ memoryIngest: () => new Promise((resolve) => { answer = resolve }) })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })
  fireEvent.click(screen.getByRole('button', { name: 'Re-index' }))
  expect(screen.getByText('Indexing')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'In progress' })).toBeTruthy()
  answer({ success: false, error: 'ingest crashed' })
  expect(await screen.findByText('ingest crashed')).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toBe('ingest crashed')
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
})

it('draws searching as in progress', async () => {
  electron({ memoryQuery: () => new Promise(() => {}) })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })
  search('fabric')
  expect(screen.getByText('Searching').querySelector('svg')).toBeTruthy()
})

it('shows a failed hygiene scan', async () => {
  electron({ memoryHygieneScan: async () => ({ success: false, candidates: [], error: 'vault locked' }) })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })
  fireEvent.click(screen.getByRole('button', { name: 'Scan' }))
  expect(await screen.findByText('vault locked')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
})

it('polls the status while an index runs, so Re-index unlocks when it ends, and stops polling on unmount', async () => {
  vi.useFakeTimers()
  try {
    let running = true
    const memoryStatus = vi.fn(async () => ({ success: true, indexed_docs: 3, indexed_chunks: 9, db_size_mb: 1, ingest_running: running }))
    electron({ memoryStatus })
    const { unmount } = render(<MemoryWorkspacePanel />)
    await act(async () => {})
    expect(screen.getByText('Indexing')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Re-index' }).getAttribute('aria-disabled')).toBe('true')
    running = false
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.queryByText('Indexing')).toBeNull()
    expect(screen.getByRole('button', { name: 'Re-index' }).getAttribute('aria-disabled')).toBeNull()
    const calls = memoryStatus.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
    expect(memoryStatus.mock.calls.length).toBe(calls)
    running = true
    unmount()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(memoryStatus.mock.calls.length).toBe(calls)
  } finally {
    vi.useRealTimers()
  }
})

it('keeps Search, Scan and Move to Trash focusable when off, with a tooltip that says why', async () => {
  const memoryQuery = vi.fn(async () => ({ success: true, chunks: [], citations: [], query_time_ms: 3, total_results: 0 }))
  let scanned: (value: object) => void = () => {}
  electron({ memoryQuery, memoryHygieneScan: () => new Promise((resolve) => { scanned = resolve }) })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })

  const searchButton = screen.getByRole('button', { name: 'Search' })
  expect(searchButton.hasAttribute('disabled')).toBe(false)
  expect(searchButton.getAttribute('aria-disabled')).toBe('true')
  expect(searchButton.getAttribute('aria-description')).toBe('Type a search first')
  fireEvent.click(searchButton)
  expect(memoryQuery).not.toHaveBeenCalled()

  const trash = screen.getByRole('button', { name: /Move to Trash/ })
  expect(trash.hasAttribute('disabled')).toBe(false)
  expect(trash.getAttribute('aria-disabled')).toBe('true')
  expect(trash.getAttribute('aria-description')).toBe('Select files first')

  fireEvent.click(screen.getByRole('button', { name: 'Scan' }))
  const scanning = screen.getByRole('button', { name: 'Scanning' })
  expect(scanning.hasAttribute('disabled')).toBe(false)
  expect(scanning.getAttribute('aria-disabled')).toBe('true')
  expect(scanning.getAttribute('aria-description')).toBe('Already running')
  await act(async () => scanned({ success: true, candidates: [] }))
})

it('runs Search, Scan and Move to Trash once when clicked again while they run', async () => {
  const pending = <T,>() => { let done: (value: T) => void = () => {}; return { promise: new Promise<T>((resolve) => { done = resolve }), done: (value: T) => done(value) } }
  const query = pending<object>()
  const scan = pending<object>()
  const trash = pending<object>()
  const memoryQuery = vi.fn(() => query.promise)
  const memoryHygieneScan = vi.fn(() => scan.promise)
  const memoryHygieneDelete = vi.fn(() => trash.promise)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  electron({ memoryQuery, memoryHygieneScan, memoryHygieneDelete })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })

  search('notes')
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(memoryQuery).toHaveBeenCalledTimes(1)
  await act(async () => query.done({ success: true, chunks: [], citations: [], query_time_ms: 3, total_results: 0 }))

  fireEvent.click(screen.getByRole('button', { name: 'Scan' }))
  fireEvent.click(screen.getByRole('button', { name: 'Scanning' }))
  expect(memoryHygieneScan).toHaveBeenCalledTimes(1)
  const candidate = { id: 'a', title: 'a', filePath: '/vault/a.md', source: 'vault', reason: 'empty', sizeBytes: 0, preview: '', modifiedAt: '2026-12-01T10:00:00Z' }
  await act(async () => scan.done({ success: true, candidates: [candidate] }))

  fireEvent.click(screen.getByRole('button', { name: /Move to Trash/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Moving' }))
  expect(memoryHygieneDelete).toHaveBeenCalledTimes(1)
  await act(async () => trash.done({ success: true, deleted: ['/vault/a.md'] }))
  confirm.mockRestore()
})

it('titles the hygiene section as a sub-section heading under its module', async () => {
  electron({})
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })
  expect(screen.getByRole('heading', { level: 3, name: 'Memory Hygiene' })).toBeTruthy()
})

it('never calls the index while ARC-Memory is offline or already indexing', async () => {
  const memoryIngest = vi.fn(() => new Promise(() => {}))
  electron({ memoryIngest, memoryStatus: async () => ({ success: true, running: false, indexed_docs: 3, indexed_chunks: 9, db_size_mb: 1 }) })
  const { unmount } = render(<MemoryWorkspacePanel />)
  await screen.findByText(/Offline/)
  fireEvent.click(screen.getByRole('button', { name: 'Re-index' }))
  expect(memoryIngest).not.toHaveBeenCalled()
  unmount()

  electron({ memoryIngest })
  render(<MemoryWorkspacePanel />)
  await screen.findByRole('img', { name: 'Working' })
  fireEvent.click(screen.getByRole('button', { name: 'Re-index' }))
  fireEvent.click(screen.getByRole('button', { name: 'Re-index' }))
  expect(memoryIngest).toHaveBeenCalledTimes(1)
})

it('reads the status again 1 s after a re-index starts, and shows Indexing', async () => {
  vi.useFakeTimers()
  try {
    let running = false
    const memoryStatus = vi.fn(async () => ({ success: true, indexed_docs: 3, indexed_chunks: 9, db_size_mb: 1, last_indexed: '2026-12-01T10:00:00Z', ingest_running: running }))
    electron({ memoryStatus, memoryIngest: async () => { running = true; return { success: true } } })
    render(<MemoryWorkspacePanel />)
    await act(async () => {})
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Re-index' })))
    expect(screen.queryByText('Indexing')).toBeNull()
    const calls = memoryStatus.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(999) })
    expect(memoryStatus.mock.calls.length).toBe(calls)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(memoryStatus.mock.calls.length).toBe(calls + 1)
    expect(screen.getByText('Indexing')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})
