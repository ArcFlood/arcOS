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
