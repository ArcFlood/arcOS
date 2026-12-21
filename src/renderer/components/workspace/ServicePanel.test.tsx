import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import ServicePanel from './ServicePanel'
import { useToolExecutionStore } from '../../stores/toolExecutionStore'
import { useServiceStore } from '../../stores/serviceStore'

it('keeps the Clear button, and focus on it, after the runs are cleared', () => {
  useServiceStore.setState({ checkAllServices: vi.fn(async () => {}) })
  useToolExecutionStore.setState({
    runs: [{ id: 'r', type: 'fabric', title: 'summarize', toolId: 'summarize', status: 'completed', input: '', output: 'done', startedAt: 0 }],
  })
  render(<ServicePanel onOpenSettings={() => {}} />)
  const clear = screen.getByRole('button', { name: 'Clear recent tool runs' })
  clear.focus()
  act(() => fireEvent.click(clear))
  expect(useToolExecutionStore.getState().runs).toEqual([])
  expect(document.activeElement).toBe(clear)
})

it('checks through the store action, and shows a failed check with its reason', async () => {
  const checkAllServices = vi.fn(async () => {})
  useServiceStore.setState({ checkAllServices, checking: false, checkError: undefined })
  Object.assign(window, { electron: { watchdogSweep: vi.fn(async () => ({ success: false, error: 'monitor down' })) } })
  render(<ServicePanel onOpenSettings={() => {}} />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check all services now' })))
  expect(screen.getByText(/monitor down/)).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
})

it('keeps Check now off with its reason while a check from anywhere runs', () => {
  useServiceStore.setState({ checkAllServices: vi.fn(async () => {}), checking: true })
  render(<ServicePanel onOpenSettings={() => {}} />)
  expect(screen.getByRole('button', { name: 'Check all services now' }).getAttribute('aria-disabled')).toBe('true')
  useServiceStore.setState({ checking: false })
})
