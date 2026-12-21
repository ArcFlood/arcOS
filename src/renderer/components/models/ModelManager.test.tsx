import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import ModelManager from './ModelManager'
import { useServiceStore } from '../../stores/serviceStore'
import { useSettingsStore } from '../../stores/settingsStore'

let emit: (data: object) => void
const ollamaPullModel = vi.fn()
const ollamaDeleteModel = vi.fn()

beforeEach(() => {
  ollamaPullModel.mockReset().mockResolvedValue(undefined)
  ollamaDeleteModel.mockReset().mockResolvedValue({ success: true })
  Object.assign(window, {
    electron: {
      ollamaPullModel,
      ollamaDeleteModel,
      streamAbort: vi.fn(),
      onStreamEvent: (_id: string, callback: (data: object) => void) => {
        emit = callback
        return () => {}
      },
    },
  })
  useServiceStore.setState({
    services: [ollama({ running: true })],
    monitor: null,
    modelListError: undefined,
    availableOllamaModels: ['qwen3:14b', 'mistral:7b'],
    availableOllamaModelDetails: [{ name: 'qwen3:14b', sizeBytes: 9 * 1024 ** 3 } as never],
    fetchOllamaModels: vi.fn(async () => []),
    fetchOllamaModelDetails: vi.fn(async () => []),
  } as never)
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, ollamaModel: 'qwen3:14b' } })
})

function ollama(fields: object) {
  return { name: 'ollama', displayName: 'Ollama', running: null, ...fields }
}

const pull = async (name = 'llama3.2:3b') => {
  render(<ModelManager />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Model to download' }), { target: { value: name } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Pull' })) })
}

const expectFailed = (reason: string) => {
  expect(screen.getByRole('img', { name: 'llama3.2:3b download failed' })).toBeTruthy()
  expect(screen.getByText(reason)).toBeTruthy()
  expect(screen.queryByText(/complete|downloaded/i)).toBeNull()
}

it('shows a download that ended early as failed, with the reason', async () => {
  await pull()
  act(() => emit({ type: 'progress', status: 'pulling manifest', total: 10, completed: 5 }))
  act(() => emit({ type: 'error', error: 'Ollama download ended before it finished. Try again.' }))
  expectFailed('Ollama download ended before it finished. Try again.')
})

it('shows a refused download as failed, with the refusal', async () => {
  ollamaPullModel.mockImplementation(async () => emit({ type: 'error', error: 'Blocked by the permission policy.' }))
  await pull()
  expectFailed('Blocked by the permission policy.')
  expect(screen.queryByText(/Starting/)).toBeNull()
})

it('shows a download as failed when the request itself fails', async () => {
  ollamaPullModel.mockRejectedValue(new Error('IPC gone'))
  await pull()
  expectFailed('Error: IPC gone')
})

it('says a download is done only once Ollama confirms it', async () => {
  await pull()
  act(() => emit({ type: 'progress', status: 'pulling layer', total: 2 * 1024 ** 3, completed: 1024 ** 3 }))
  expect(screen.queryByText(/downloaded/i)).toBeNull()
  expect(screen.getByRole('meter', { name: 'pulling layer' }).getAttribute('aria-valuetext')).toBe('1.0 GB of 2.0 GB')
  act(() => emit({ type: 'done' }))
  expect(screen.getByRole('img', { name: 'llama3.2:3b downloaded' })).toBeTruthy()
})

it('asks before deleting a model', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<ModelManager />)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete mistral:7b' })) })
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('mistral:7b'))
  expect(ollamaDeleteModel).not.toHaveBeenCalled()

  confirm.mockReturnValue(true)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete mistral:7b' })) })
  expect(ollamaDeleteModel).toHaveBeenCalledWith('mistral:7b')
})

it('marks the model in use once, with its size, and uses no title attributes', () => {
  const { container } = render(<ModelManager />)
  expect(screen.getAllByRole('img', { name: 'In use' })).toHaveLength(1)
  expect(screen.getAllByText(/9\.0 GB/).length).toBeGreaterThan(0)
  expect(container.querySelector('[title]')).toBeNull()
})

it('does not call Ollama off before a check has found out', () => {
  useServiceStore.setState({ services: [ollama({ running: null })] } as never)
  const { unmount } = render(<ModelManager />)
  expect(screen.getByRole('img', { name: 'Not checked' })).toBeTruthy()
  expect(screen.queryByText(/Start Ollama/)).toBeNull()
  unmount()

  useServiceStore.setState({ services: [ollama({ running: false })] } as never)
  render(<ModelManager />)
  expect(screen.getByRole('img', { name: 'Not running' })).toBeTruthy()
  expect(screen.getByText(/Start Ollama to manage local models/)).toBeTruthy()
})

it.each([
  ['a check that could not run', { running: null, checkedAt: 1, problem: 'spawn ollama ENOENT' }, 'Not checked', /The check could not run: spawn ollama ENOENT/],
  ['a failed start', { running: false, failed: { action: 'start', error: 'port 11434 in use' } }, 'Failed', /port 11434 in use/],
  ['Ollama needing setup', { running: false, needsSetup: true, problem: 'Install Ollama first' }, 'Needs setup', /Install Ollama first/],
  ['Ollama starting', { running: false, action: 'starting' }, 'In progress', /Starting/],
])('shows %s with its own mark and the reason, never as not checked yet', (_name, fields, mark, detail) => {
  useServiceStore.setState({ services: [ollama(fields)] } as never)
  render(<ModelManager />)
  expect(screen.getByRole('img', { name: mark })).toBeTruthy()
  expect(screen.getByText(detail)).toBeTruthy()
  expect(screen.queryByText(/has not been checked yet/)).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Model to download' })).toBeNull()
})

it('lets a failed download be dismissed and tried again', async () => {
  await pull()
  act(() => emit({ type: 'error', error: 'Ollama download ended before it finished. Try again.' }))
  expect(screen.getByRole('button', { name: 'Pull qwen3:7b' }).hasAttribute('disabled')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByRole('img', { name: 'llama3.2:3b download failed' })).toBeNull()
})

it('cancels a download in main and closes its card', async () => {
  await pull()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel llama3.2:3b download' }))
  expect(window.electron.streamAbort).toHaveBeenCalled()
  expect(screen.queryByRole('img', { name: 'Downloading llama3.2:3b' })).toBeNull()
})

it('shows why a delete failed', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  ollamaDeleteModel.mockResolvedValue({ success: false, error: 'model is in use' })
  render(<ModelManager />)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete mistral:7b' })) })
  expect(screen.getByRole('alert').textContent).toBe('model is in use')
})

it('explains the download field in a tooltip, like its buttons', () => {
  render(<ModelManager />)
  expect(screen.getByRole('textbox', { name: 'Model to download' }).getAttribute('aria-description')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Delete mistral:7b' }).getAttribute('aria-description')).toBeTruthy()
})
