import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import IconButton from './IconButton'
import Tooltip from './Tooltip'
import { RefreshCw } from './icons'

// Each test starts a minute after the last, so a tooltip closed in one test never hurries the next.
let clock = 0
beforeEach(() => { vi.useFakeTimers({ now: (clock += 60_000) }) })
afterEach(() => { vi.useRealTimers() })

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

it('stays open when something else on the page scrolls', () => {
  render(<><div data-testid="feed" /><Tooltip text="Help"><button>one</button></Tooltip></>)
  act(() => screen.getByText('one').focus())
  pass(400)
  fireEvent.scroll(screen.getByTestId('feed'))
  expect(tip()).toBe('Help')
  fireEvent.scroll(document)
  expect(tip()).toBeUndefined()
})

it('keeps Escape from the app while a hover tooltip is open, so Settings stays open', () => {
  const app = vi.fn()
  window.addEventListener('keydown', app)
  render(<><input aria-label="search" /><Tooltip text="Help"><button>one</button></Tooltip></>)
  act(() => screen.getByLabelText('search').focus())
  fireEvent.pointerOver(screen.getByText('one'))
  pass(400)
  fireEvent.keyDown(screen.getByLabelText('search'), { key: 'Escape' })
  expect(tip()).toBeUndefined()
  expect(app).not.toHaveBeenCalled()
  window.removeEventListener('keydown', app)
})

it('does not come back after a click focuses its control', () => {
  render(<Tooltip text="Help"><button>one</button></Tooltip>)
  const button = screen.getByText('one')
  fireEvent.pointerOver(button)
  pass(400)
  fireEvent.pointerDown(button)
  act(() => button.focus())
  pass(1000)
  expect(tip()).toBeUndefined()
})

it('still shows the reason when a disabled control is clicked', () => {
  render(<IconButton icon={RefreshCw} label="Check again" disabledReason="A check is running" />)
  const button = screen.getByRole('button', { name: 'Check again' })
  fireEvent.pointerDown(button)
  act(() => button.focus())
  pass(400)
  expect(tip()).toBe('A check is running')
})

it('does not hurry the next tooltip when the last one never opened', () => {
  render(<><Tooltip text="First help"><button>one</button></Tooltip><Tooltip text="Second help"><button>two</button></Tooltip></>)
  fireEvent.pointerOver(screen.getByText('one'))
  pass(100)
  fireEvent.pointerOut(screen.getByText('one'), { relatedTarget: document.body })
  fireEvent.pointerOver(screen.getByText('two'))
  pass(0)
  expect(tip()).toBeUndefined()
  pass(400)
  expect(tip()).toBe('Second help')
})

it('waits again once 500 ms have passed since the last tooltip closed', () => {
  render(<><Tooltip text="First help"><button>one</button></Tooltip><Tooltip text="Second help"><button>two</button></Tooltip></>)
  fireEvent.pointerOver(screen.getByText('one'))
  pass(400)
  fireEvent.pointerOut(screen.getByText('one'), { relatedTarget: document.body })
  pass(500)
  fireEvent.pointerOver(screen.getByText('two'))
  pass(399)
  expect(tip()).toBeUndefined()
  pass(1)
  expect(tip()).toBe('Second help')
})

it('adds no description when the tooltip only repeats the name', () => {
  render(<IconButton icon={RefreshCw} label="Check again" />)
  expect(screen.getByRole('button', { name: 'Check again' }).hasAttribute('aria-description')).toBe(false)
})

it('leaves no timer behind when it goes away while open', () => {
  const { unmount } = render(<Tooltip text="Help"><button>one</button></Tooltip>)
  fireEvent.pointerOver(screen.getByText('one'))
  pass(400)
  fireEvent.pointerOut(screen.getByText('one'), { relatedTarget: document.body })
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('flips above a control near the bottom and stays inside the window', () => {
  const rect = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect
  const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.getAttribute('role') === 'tooltip' ? rect(0, 0, 200, 40) : rect(1000, 750, 20, 16)
  })
  render(<Tooltip text="Help"><button>one</button></Tooltip>)
  fireEvent.pointerOver(screen.getByText('one'))
  pass(400)
  const bubble = screen.getByRole('tooltip')
  expect(bubble.style.left).toBe(`${window.innerWidth - 200 - 8}px`)
  expect(bubble.style.top).toBe('702px')
  spy.mockRestore()
})
