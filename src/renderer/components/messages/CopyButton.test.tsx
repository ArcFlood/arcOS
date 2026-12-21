import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import CopyButton from './CopyButton'

it('copies the message, says so, and keeps its name', async () => {
  const writeText = vi.fn(async () => {})
  Object.assign(navigator, { clipboard: { writeText } })
  render(<CopyButton text="the reply" />)
  const button = screen.getByRole('button', { name: 'Copy message' })
  expect(button.textContent).toBe('')
  await act(async () => fireEvent.click(button))
  expect(writeText).toHaveBeenCalledWith('the reply')
  expect(screen.getByRole('status').textContent).toBe('Copied')
  expect(screen.getByRole('button', { name: 'Copy message' })).toBe(button)
})

it('says when the copy failed, instead of failing quietly', async () => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => { throw new Error('denied') }) } })
  render(<CopyButton text="the reply" />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy message' })))
  expect(screen.getByRole('status').textContent).toBe('Could not copy')
})
