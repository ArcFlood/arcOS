import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import StatusMark, { STATUS_STATES } from './StatusMark'

it('gives each of the eight states its own name and drawing', () => {
  render(<>{STATUS_STATES.map((state) => <StatusMark key={state} state={state} />)}</>)
  const marks = screen.getAllByRole('img')
  expect(new Set(marks.map((mark) => mark.getAttribute('aria-label'))).size).toBe(8)
  expect(new Set(marks.map((mark) => mark.innerHTML)).size).toBe(8)
})

it('never names a service that was not checked as stopped', () => {
  render(<StatusMark state="unknown" />)
  expect(screen.getByRole('img', { name: 'Not checked' })).toBeTruthy()
})

it('can be silent when the text beside it already says the state', () => {
  render(<StatusMark state="failed" label="" />)
  expect(screen.queryByRole('img')).toBeNull()
})

it('names its state on the drawing, so a test can read it without comparing shapes', () => {
  render(<>{STATUS_STATES.map((state) => <StatusMark key={state} state={state} label="" />)}</>)
  expect([...document.querySelectorAll('svg')].map((mark) => mark.getAttribute('data-state'))).toEqual(STATUS_STATES)
})
