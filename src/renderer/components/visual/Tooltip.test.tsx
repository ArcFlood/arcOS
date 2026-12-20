import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import IconButton from './IconButton'
import Tooltip from './Tooltip'
import { RefreshCw } from './icons'

beforeEach(() => { vi.useFakeTimers() })
// Long enough that the next test's tooltip waits again.
afterEach(() => { vi.advanceTimersByTime(5000); vi.useRealTimers() })

const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const tip = () => screen.queryByRole('tooltip')?.textContent

it('waits before the first tooltip, then shows the next at once', () => {
  render(<><Tooltip text="First help"><button>one</button></Tooltip><Tooltip text="Second help"><button>two</button></Tooltip></>)
  fireEvent.pointerOver(screen.getByText('one'))
  pass(399)
  expect(tip()).toBeUndefined()
  pass(1)
  expect(tip()).toBe('First help')
  fireEvent.pointerOut(screen.getByText('one'), { relatedTarget: document.body })
  fireEvent.pointerOver(screen.getByText('two'))
  pass(0)
  expect(screen.getAllByRole('tooltip').map((element) => element.textContent)).toContain('Second help')
})

it('opens from keyboard focus and closes when focus leaves', () => {
  render(<Tooltip text="Help"><button>one</button></Tooltip>)
  act(() => screen.getByText('one').focus())
  pass(400)
  expect(tip()).toBe('Help')
  act(() => screen.getByText('one').blur())
  pass(200)
  expect(tip()).toBeUndefined()
})

it('stays open while the pointer is on the tooltip', () => {
  render(<Tooltip text="Help"><button>one</button></Tooltip>)
  const button = screen.getByText('one')
  fireEvent.pointerOver(button)
  pass(400)
  fireEvent.pointerOut(button, { relatedTarget: document.body })
  pass(50)
  fireEvent.pointerOver(screen.getByRole('tooltip'))
  pass(1000)
  expect(tip()).toBe('Help')
})

it('closes on Escape without the app seeing the key', () => {
  const app = vi.fn()
  window.addEventListener('keydown', app)
  render(<Tooltip text="Help"><button>one</button></Tooltip>)
  const button = screen.getByText('one')
  act(() => button.focus())
  pass(400)
  fireEvent.keyDown(button, { key: 'Escape' })
  expect(tip()).toBeUndefined()
  expect(app).not.toHaveBeenCalled()
  fireEvent.keyDown(button, { key: 'Escape' })
  expect(app).toHaveBeenCalledTimes(1)
  window.removeEventListener('keydown', app)
})

it('is drawn outside its module, which would clip it', () => {
  render(<section data-testid="module"><Tooltip text="Help"><button>one</button></Tooltip></section>)
  fireEvent.pointerOver(screen.getByText('one'))
  pass(400)
  expect(screen.getByTestId('module').contains(screen.getByRole('tooltip'))).toBe(false)
})

it('names an icon button, and runs its action', () => {
  const onClick = vi.fn()
  render(<IconButton icon={RefreshCw} label="Check again" onClick={onClick} />)
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(onClick).toHaveBeenCalled()
})

it('keeps a disabled icon button focusable, says why, and does nothing', () => {
  const onClick = vi.fn()
  render(<IconButton icon={RefreshCw} label="Check again" disabledReason="A check is running" onClick={onClick} />)
  const button = screen.getByRole('button', { name: 'Check again' })
  // Testing Library cannot query by aria-description yet.
  expect(button.getAttribute('aria-description')).toBe('A check is running')
  act(() => button.focus())
  pass(400)
  expect(document.activeElement).toBe(button)
  expect(button.getAttribute('aria-disabled')).toBe('true')
  expect(tip()).toBe('A check is running')
  fireEvent.click(button)
  expect(onClick).not.toHaveBeenCalled()
})
