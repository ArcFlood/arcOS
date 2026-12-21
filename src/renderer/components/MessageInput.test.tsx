import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import MessageInput from './MessageInput'
import { useMessageQueueStore } from '../stores/messageQueueStore'

const EMOJI = /\p{Extended_Pictographic}/u

beforeEach(() => {
  useMessageQueueStore.setState({ active: null, queued: [] })
  Object.assign(window, { electron: { voiceStatus: vi.fn(async () => ({ apiKeyConfigured: false })) } })
})

it('says nothing about another chat\'s queue', () => {
  const waiting = { id: 'q', conversationId: 'c2', preview: 'other chat', enqueuedAt: 0 }
  useMessageQueueStore.setState({ active: waiting, queued: [{ ...waiting, id: 'q2' }] })
  render(<MessageInput conversationId="c1" />)
  expect(screen.queryByText(/queue|waiting|other chat/i)).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeTruthy()
})

it('names every control without emoji or a mouse-only title', () => {
  const { container } = render(<MessageInput conversationId="c1" />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: '/memory notes' } })
  expect(screen.getByText('Memory query')).toBeTruthy()
  expect(container.textContent).not.toMatch(EMOJI)
  expect(container.querySelectorAll('[title]')).toHaveLength(0)
  for (const button of screen.getAllByRole('button')) expect(button.getAttribute('aria-label')).toBeTruthy()
})

it('keeps an error visible until it is dismissed by a named button', async () => {
  render(<MessageInput conversationId="c1" />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Voice playback' })))
  expect(screen.getByText('ElevenLabs API key is not configured in the PAI voice environment.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
  expect(screen.queryByText(/ElevenLabs/)).toBeNull()
})

it('announces a send error as an alert', async () => {
  render(<MessageInput conversationId="c1" />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Voice playback' })))
  expect(screen.getByRole('alert').textContent).toBe('ElevenLabs API key is not configured in the PAI voice environment.')
})

it('announces a memory error as an alert', async () => {
  render(<MessageInput conversationId="c1" />)
  const box = screen.getByRole('textbox', { name: 'Message' })
  fireEvent.change(box, { target: { value: '/memory notes' } })
  await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }) })
  expect(screen.getByRole('alert').textContent).toBe('ARC-Memory is offline.')
})

it('does not fade muted hint text below 4.5:1', () => {
  render(<MessageInput conversationId="c1" />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: '/memory notes' } })
  expect(screen.getByText('ARC-Memory offline').className).not.toMatch(/opacity/)
})
