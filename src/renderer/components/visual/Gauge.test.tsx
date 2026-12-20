import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import Gauge from './Gauge'
import RequestFlow from './RequestFlow'

it('shows the exact numbers beside the bar', () => {
  render(<Gauge label="Tokens" value={25} limit={100} />)
  expect(screen.getByText('25 of 100')).toBeTruthy()
  expect(screen.getByRole('meter', { name: 'Tokens' }).getAttribute('aria-valuetext')).toBe('25 of 100')
})

it('says in words that the limit was passed', () => {
  render(<Gauge label="Budget" value={12} limit={10} />)
  expect(screen.getByRole('img', { name: 'Over the limit' })).toBeTruthy()
})

it('draws no bar without a real limit', () => {
  render(<Gauge label="Budget" value={12} limit={null} />)
  expect(screen.queryByRole('meter')).toBeNull()
  expect(screen.getByText('12')).toBeTruthy()
})

it('names every step with its result, and shows what went wrong without a tooltip', () => {
  render(
    <RequestFlow
      steps={[
        { id: 'plan', name: 'Plan', state: 'working', detail: 'Short request' },
        { id: 'fabric', name: 'Fabric', state: 'failed', detail: 'no vendor' },
      ]}
    />
  )
  expect(screen.getByRole('img', { name: 'Plan: Working' }).tabIndex).toBe(0)
  expect(screen.getByRole('img', { name: 'Fabric: Failed' })).toBeTruthy()
  expect(screen.getByText('Fabric: no vendor')).toBeTruthy()
  expect(screen.queryByText(/Short request/)).toBeNull()
})

it('says so when nothing was sent yet', () => {
  render(<RequestFlow steps={null} />)
  expect(screen.getByText('No request yet')).toBeTruthy()
})
