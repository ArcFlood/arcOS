import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import BugReportDialog from './BugReportDialog'

type Result = Awaited<ReturnType<Window['electron']['bugReportSubmit']>>

afterEach(() => vi.unstubAllGlobals())

async function send(result: Result) {
  vi.stubGlobal('electron', { bugReportSubmit: vi.fn(async () => result) })
  render(<BugReportDialog open onClose={() => {}} />)
  fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Broken' } })
  fireEvent.click(screen.getByRole('button', { name: /^(submit|send) report$/i }))
  const shown = result.issueUrl ?? result.filePath!
  await screen.findByText((text) => text.includes(shown))
}

it('says a report saved on this computer was saved, never submitted', async () => {
  await send({ success: true, method: 'file', filePath: '/home/a/.noah-ai-hub/bug-reports/1-Broken.json' })
  expect(screen.queryByText(/submitted/i)).toBeNull()
  expect(screen.getByText('Saved on this computer')).toBeTruthy()
  expect(screen.getByText('/home/a/.noah-ai-hub/bug-reports/1-Broken.json')).toBeTruthy()
})

it('shows why GitHub refused, when the report was only saved', async () => {
  await send({ success: true, method: 'file', filePath: '/r.json', error: 'gh: not logged in' })
  expect(screen.queryByText(/submitted/i)).toBeNull()
  expect(screen.getByText('Saved on this computer')).toBeTruthy()
  expect(screen.getByText(/not posted to GitHub: gh: not logged in/i)).toBeTruthy()
  // The result mark is a warning, not a working mark.
  expect(screen.getByText('Saved on this computer').querySelector('svg')!.getAttribute('class')).toMatch(/text-warning/)
})

it('links the GitHub issue when the report was posted', async () => {
  await send({ success: true, method: 'github', issueUrl: 'https://github.com/o/r/issues/7', filePath: '/r.json' })
  expect(screen.getByText('Posted to GitHub')).toBeTruthy()
  expect(screen.getByText('https://github.com/o/r/issues/7')).toBeTruthy()
  expect(screen.getByText('Posted to GitHub').querySelector('svg')!.getAttribute('class')).toMatch(/text-success/)
})

it('says why the report could not be saved, and keeps the form', async () => {
  vi.stubGlobal('electron', { bugReportSubmit: vi.fn(async () => ({ success: false, method: 'file', error: 'EACCES' })) })
  render(<BugReportDialog open onClose={() => {}} />)
  fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'Broken' } })
  fireEvent.click(screen.getByRole('button', { name: /send report/i }))
  expect(await screen.findByText('EACCES')).toBeTruthy()
  expect(screen.queryByText(/saved on this computer|posted to github/i)).toBeNull()
  expect((screen.getByLabelText(/title/i) as HTMLInputElement).value).toBe('Broken')
})

it('does not send a report without a title', () => {
  const submit = vi.fn()
  vi.stubGlobal('electron', { bugReportSubmit: submit })
  render(<BugReportDialog open onClose={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /send report/i }))
  expect(submit).not.toHaveBeenCalled()
})

it('keeps the privacy statement visible before sending', () => {
  vi.stubGlobal('electron', { bugReportSubmit: vi.fn() })
  render(<BugReportDialog open onClose={() => {}} />)
  expect(screen.getByText(/No conversation content or API keys/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
})
