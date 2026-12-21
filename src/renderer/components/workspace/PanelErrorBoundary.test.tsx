import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import PanelErrorBoundary from './PanelErrorBoundary'

function Broken(): never {
  throw new Error('Cannot read properties of undefined')
}

it('shows the failure mark and the error itself, with named controls', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(
    <PanelErrorBoundary panelId="services" onError={() => {}} onHide={() => {}} onRecoverWorkspace={() => {}}>
      <Broken />
    </PanelErrorBoundary>
  )
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getByText(/Cannot read properties of undefined/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Retry panel' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Hide panel' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Reset Workspace' }).getAttribute('aria-description')).toBeTruthy()
})

it('retries, hides and resets through its controls', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let broken = true
  function Flaky() {
    if (broken) throw new Error('boom')
    return <p>Panel content</p>
  }
  const onHide = vi.fn()
  const onRecoverWorkspace = vi.fn()
  render(
    <PanelErrorBoundary panelId="services" onError={() => {}} onHide={onHide} onRecoverWorkspace={onRecoverWorkspace}>
      <Flaky />
    </PanelErrorBoundary>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hide panel' }))
  expect(onHide).toHaveBeenCalledWith('services')
  fireEvent.click(screen.getByRole('button', { name: 'Reset Workspace' }))
  expect(onRecoverWorkspace).toHaveBeenCalledTimes(1)
  broken = false
  fireEvent.click(screen.getByRole('button', { name: 'Retry panel' }))
  expect(screen.getByText('Panel content')).toBeTruthy()
})
