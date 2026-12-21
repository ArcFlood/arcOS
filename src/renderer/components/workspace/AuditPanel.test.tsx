import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import AuditPanel from './AuditPanel'

type Report = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['auditRead']>>>['report']>

const report = (fields: Partial<Report> = {}): Report => ({
  id: 'a1', date: '2026-12-20', runAt: new Date(Date.now() - 3 * 3_600_000).toISOString(), durationMs: 412, overall: 'warn',
  checks: [
    { name: 'workspace-files', status: 'pass', summary: 'All 12 workspace files present.' },
    { name: 'chain-quality', status: 'warn', summary: '3 replies missed the NEXT section.', recommendation: 'Review the chain prompt.' },
    { name: 'memory-index', status: 'fail', summary: 'Index is 9 days old.', details: 'Last indexed 2026-12-11.' },
    { name: 'plugins', status: 'skip', summary: 'No plugins installed.', recommendation: 'Run chain validation first.' },
  ],
  ...fields,
})

function electron(fields: Partial<Window['electron']>) {
  Object.assign(window, { electron: { auditOpenDir: vi.fn(async () => ({ success: true })), ...fields } })
}

beforeEach(() => {
  electron({
    auditList: vi.fn(async () => ({ success: true, reports: [{ date: '2026-12-20', filePath: '/audits/a1.json', overall: 'warn' as const }] })),
    auditRead: vi.fn(async () => ({ success: true, report: report() })),
  })
})

it('draws one mark per check, with the age of the report and the exact time in its tooltip', async () => {
  render(<AuditPanel />)
  expect(await screen.findByRole('button', { name: 'workspace-files: Working' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'chain-quality: Working, with a problem' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'memory-index: Failed' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'plugins: Skipped' })).toBeTruthy()
  const age = screen.getByText('3 h old')
  expect(age.getAttribute('aria-description')).toMatch(/412 ms/)
})

it('keeps problems and their fix visible, and puts a passing summary in a tooltip', async () => {
  render(<AuditPanel />)
  const passing = await screen.findByRole('button', { name: 'workspace-files: Working' })
  expect(passing.getAttribute('aria-description')).toBe('All 12 workspace files present.')
  expect(screen.queryByText('All 12 workspace files present.')).toBeNull()
  expect(screen.getByText('3 replies missed the NEXT section.')).toBeTruthy()
  expect(screen.getByText('Review the chain prompt.')).toBeTruthy()
  expect(screen.getByText('Index is 9 days old.')).toBeTruthy()
  expect(screen.getByText('Run chain validation first.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'memory-index: Failed' }))
  expect(screen.getByText('Last indexed 2026-12-11.')).toBeTruthy()
})

it('shows a failed report list as an error, never as "no reports"', async () => {
  electron({ auditList: vi.fn(async () => ({ success: false, error: 'EACCES: audit folder' })) })
  render(<AuditPanel />)
  expect(await screen.findByText('EACCES: audit folder')).toBeTruthy()
  expect(screen.queryByText(/no reports/i)).toBeNull()
})

it('tells an empty history from a failed one and keeps Run audit as a word with a tooltip', async () => {
  electron({ auditList: vi.fn(async () => ({ success: true, reports: [] })) })
  render(<AuditPanel />)
  expect(await screen.findByText('No reports yet')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Run audit' }).getAttribute('aria-description')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Open the audit folder' })).toBeTruthy()
})

it('shows loading with the busy mark until the list arrives', () => {
  electron({ auditList: vi.fn(() => new Promise<never>(() => {})) })
  render(<AuditPanel />)
  expect(screen.getByText('Loading').querySelector('[data-state]')!.getAttribute('data-state')).toBe('busy')
  expect(screen.queryByText('No reports yet')).toBeNull()
})

it('shows a report that could not be read as an error', async () => {
  electron({
    auditList: vi.fn(async () => ({ success: true, reports: [{ date: '2026-12-20', filePath: '/audits/a1.json' }] })),
    auditRead: vi.fn(async () => ({ success: false, error: 'Bad JSON in a1.json' })),
  })
  render(<AuditPanel />)
  expect(await screen.findByText('Bad JSON in a1.json')).toBeTruthy()
})

it('gives each earlier report a tooltip, and shows a failed read of one as an error', async () => {
  const auditRead = vi.fn(async () => ({ success: true, report: report() }))
  electron({
    auditList: vi.fn(async () => ({ success: true, reports: [
      { date: '2026-12-20', filePath: '/audits/a1.json', overall: 'warn' as const },
      { date: '2026-12-19', filePath: '/audits/a0.json', overall: 'pass' as const },
    ] })),
    auditRead,
  })
  render(<AuditPanel />)
  const earlier = await screen.findByRole('button', { name: 'Report of 2026-12-19: Working' })
  expect(earlier.getAttribute('aria-description')).toBeTruthy()
  auditRead.mockRejectedValueOnce(new Error('EIO'))
  await act(async () => fireEvent.click(earlier))
  expect(screen.getByRole('alert').textContent).toBe('Error: EIO')
})

it('shows an unknown age, never NaN, for a report with an unreadable run time', async () => {
  electron({
    auditList: vi.fn(async () => ({ success: true, reports: [{ date: '2026-12-20', filePath: '/audits/a1.json' }] })),
    auditRead: vi.fn(async () => ({ success: true, report: report({ runAt: 'not a date' }) })),
  })
  render(<AuditPanel />)
  const age = await screen.findByText('Age unknown')
  expect(age.getAttribute('aria-description')).toBe('Run time not recorded, took 412 ms')
  expect(document.body.textContent).not.toMatch(/NaN|Invalid Date/)
})

it('keeps Run audit focusable while it runs, says why it is off, and runs once', async () => {
  const auditRun = vi.fn(() => new Promise<never>(() => {}))
  electron({ auditList: vi.fn(async () => ({ success: true, reports: [] })), auditRun })
  render(<AuditPanel />)
  await screen.findByText('No reports yet')
  fireEvent.click(screen.getByRole('button', { name: 'Run audit' }))
  const running = screen.getByRole('button', { name: 'Running…' })
  expect(running.hasAttribute('disabled')).toBe(false)
  expect(running.getAttribute('aria-disabled')).toBe('true')
  expect(running.getAttribute('aria-description')).toBe('Already running')
  fireEvent.click(running)
  expect(auditRun).toHaveBeenCalledTimes(1)
})

it('clears an old error after a good read, and never shows an old report as current after a failed one', async () => {
  const auditRead = vi.fn(async () => ({ success: true, report: report() }))
  electron({
    auditList: vi.fn(async () => ({ success: true, reports: [
      { date: '2026-12-20', filePath: '/audits/a1.json', overall: 'warn' as const },
      { date: '2026-12-19', filePath: '/audits/a0.json', overall: 'pass' as const },
    ] })),
    auditRead,
  })
  render(<AuditPanel />)
  const earlier = await screen.findByRole('button', { name: 'Report of 2026-12-19: Working' })
  auditRead.mockResolvedValueOnce({ success: false, error: 'Bad JSON in a0.json' } as never)
  await act(async () => fireEvent.click(earlier))
  expect(screen.getByText('Bad JSON in a0.json')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /^Overall/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'workspace-files: Working' })).toBeNull()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Report of 2026-12-20: Working, with a problem' })))
  expect(screen.queryByText('Bad JSON in a0.json')).toBeNull()
  expect(screen.getByRole('button', { name: 'workspace-files: Working' })).toBeTruthy()
  auditRead.mockRejectedValueOnce(new Error('disk gone'))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Report of 2026-12-19: Working' })))
  expect(screen.getByText(/disk gone/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'workspace-files: Working' })).toBeNull()
})

it('titles itself as a sub-section heading under its module', async () => {
  render(<AuditPanel />)
  expect(screen.getByRole('heading', { level: 3, name: 'Audit' })).toBeTruthy()
})

it('keeps the report picked last when an earlier pick answers after it', async () => {
  let answerFirst: (value: { success: boolean; report: Report }) => void = () => {}
  const auditRead = vi.fn(async () => ({ success: true, report: report() }))
  electron({
    auditList: vi.fn(async () => ({ success: true, reports: [
      { date: '2026-12-20', filePath: '/audits/a2.json', overall: 'warn' as const },
      { date: '2026-12-19', filePath: '/audits/a1.json', overall: 'pass' as const },
      { date: '2026-12-18', filePath: '/audits/a0.json', overall: 'fail' as const },
    ] })),
    auditRead,
  })
  render(<AuditPanel />)
  const first = await screen.findByRole('button', { name: 'Report of 2026-12-19: Working' })
  auditRead.mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve }))
  auditRead.mockRejectedValueOnce(new Error('EIO'))
  await act(async () => fireEvent.click(first))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Report of 2026-12-18: Failed' })))
  expect(screen.getByRole('alert').textContent).toBe('Error: EIO')
  await act(async () => answerFirst({ success: true, report: report({ date: '2026-12-19' }) }))
  expect(screen.getByRole('alert').textContent).toBe('Error: EIO')
  expect(screen.queryByRole('button', { name: 'workspace-files: Working' })).toBeNull()
})

const threeReports = vi.fn(async () => ({ success: true, reports: [
  { date: '2026-12-20', filePath: '/audits/a2.json', overall: 'warn' as const },
  { date: '2026-12-19', filePath: '/audits/a1.json', overall: 'pass' as const },
  { date: '2026-12-18', filePath: '/audits/a0.json', overall: 'fail' as const },
] }))
const only = (name: string) => report({ checks: [{ name, status: 'pass', summary: name }] })

it('never shows the failure of an earlier pick over the report picked after it', async () => {
  let failFirst: (error: Error) => void = () => {}
  const auditRead = vi.fn(async () => ({ success: true, report: report() }))
  electron({ auditList: threeReports, auditRead })
  render(<AuditPanel />)
  const first = await screen.findByRole('button', { name: 'Report of 2026-12-19: Working' })
  auditRead.mockImplementationOnce(() => new Promise((_, reject) => { failFirst = reject }))
  auditRead.mockResolvedValueOnce({ success: true, report: only('newest') })
  await act(async () => fireEvent.click(first))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Report of 2026-12-18: Failed' })))
  await act(async () => failFirst(new Error('EIO')))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'newest: Working' })).toBeTruthy()
})

it('keeps a new audit run over a report pick that answers after it', async () => {
  let answerPick: (value: { success: boolean; report: Report }) => void = () => {}
  const auditRead = vi.fn(async () => ({ success: true, report: report() }))
  const auditList = vi.fn(threeReports)
  electron({ auditList, auditRead, auditRun: vi.fn(async () => ({ success: true, report: only('fresh-run') })) })
  render(<AuditPanel />)
  const pick = await screen.findByRole('button', { name: 'Report of 2026-12-19: Working' })
  auditRead.mockImplementationOnce(() => new Promise((resolve) => { answerPick = resolve }))
  auditList.mockImplementationOnce(() => new Promise(() => {}))
  await act(async () => fireEvent.click(pick))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Run audit' })))
  await act(async () => answerPick({ success: true, report: only('stale-pick') }))
  expect(screen.getByRole('button', { name: 'fresh-run: Working' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'stale-pick: Working' })).toBeNull()
})

it.each([
  ['answers with an error', async () => ({ success: false, error: 'disk full' })],
  ['throws', async () => { throw 'disk full' }],
])('keeps a failed audit run on screen when an earlier report pick answers after it (run %s)', async (_, auditRun) => {
  let answerPick: (value: { success: boolean; report: Report }) => void = () => {}
  const auditRead = vi.fn(async () => ({ success: true, report: report() }))
  electron({ auditList: threeReports, auditRead, auditRun: vi.fn(auditRun) as Window['electron']['auditRun'] })
  render(<AuditPanel />)
  const pick = await screen.findByRole('button', { name: 'Report of 2026-12-19: Working' })
  auditRead.mockImplementationOnce(() => new Promise((resolve) => { answerPick = resolve }))
  await act(async () => fireEvent.click(pick))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Run audit' })))
  expect(screen.getByRole('alert').textContent).toBe('disk full')
  await act(async () => answerPick({ success: true, report: only('stale-pick') }))
  expect(screen.getByRole('alert').textContent).toBe('disk full')
})
