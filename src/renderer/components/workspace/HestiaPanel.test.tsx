import { Profiler } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const saved = new Map<string, string>()
const writes: string[] = []
vi.stubGlobal('localStorage', {
  getItem: (key: string) => saved.get(key) ?? null,
  setItem: (key: string, value: string) => {
    writes.push(key)
    saved.set(key, value)
  },
})
// No metrics: the panel only lays out its widgets.
Object.assign(window, { electron: {} })
const { default: HestiaPanel } = await import('./HestiaPanel')

// The grid is 240px wide, so one of its 12 columns is 20px; rows are 23px and title bars 20px high.
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect

const cpu = () => JSON.parse(saved.get('arcos-hestia-widgets-v6')!).layout.cpu
const header = () => document.querySelector('[data-hestia-widget="cpu"] header') as HTMLElement
const moveButton = () => screen.getByRole('button', { name: 'CPU' })
const status = () => screen.getByRole('status').textContent

beforeEach(() => {
  saved.clear()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains('hestia-grid')) return rect(0, 0, 240, 1000)
    if (this.tagName === 'HEADER') return rect(0, 0, 0, 20)
    return rect(0, 0, 0, 0)
  })
  render(<HestiaPanel />)
  writes.length = 0
})

describe('Hestia widgets by mouse', () => {
  it('moves a widget on drop and saves it', () => {
    fireEvent.mouseDown(header(), { button: 0, clientX: 10, clientY: 5 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 10, clientY: 5 + 40 * 23 })
    fireEvent.mouseUp(window, { clientX: 10, clientY: 5 + 40 * 23 })
    expect(cpu()).toEqual({ x: 0, y: 40, w: 3, h: 8 })
  })

  it('saves nothing when Escape cancels the move', () => {
    fireEvent.mouseDown(header(), { button: 0, clientX: 10, clientY: 5 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 10, clientY: 5 + 40 * 23 })
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.mouseUp(window, { clientX: 10, clientY: 5 + 40 * 23 })
    expect(writes).toEqual([])
    expect(cpu()).toEqual({ x: 0, y: 0, w: 3, h: 8 })
  })

  it('saves nothing for a plain click on a title bar', () => {
    fireEvent.mouseDown(header(), { button: 0, clientX: 10, clientY: 5 })
    fireEvent.mouseUp(window, { clientX: 12, clientY: 6 })
    expect(writes).toEqual([])
  })

  it('reads the grid once per drag and redraws only when the cells change', () => {
    cleanup()
    let commits = 0
    render(<Profiler id="hestia" onRender={() => commits++}><HestiaPanel /></Profiler>)
    const gridReads = () => vi.mocked(Element.prototype.getBoundingClientRect).mock.contexts.filter((el) => (el as Element).classList.contains('hestia-grid')).length
    const readsBefore = gridReads()
    fireEvent.mouseDown(header(), { button: 0, clientX: 10, clientY: 5 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 10, clientY: 5 + 40 * 23 })
    const shown = commits
    fireEvent.mouseMove(window, { buttons: 1, clientX: 13, clientY: 5 + 40 * 23 + 4 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 11, clientY: 5 + 40 * 23 + 2 })
    expect(commits).toBe(shown)
    expect(gridReads() - readsBefore).toBe(1)
    fireEvent.mouseUp(window, { clientX: 10, clientY: 5 + 40 * 23 })
    expect(cpu()).toEqual({ x: 0, y: 40, w: 3, h: 8 })
  })

  it('follows the page when it scrolls during a drag', () => {
    const surface = document.querySelector('.hestia-surface') as HTMLElement
    fireEvent.mouseDown(header(), { button: 0, clientX: 10, clientY: 5 })
    surface.scrollTop = 40 * 23
    fireEvent.mouseMove(window, { buttons: 1, clientX: 10, clientY: 5 })
    fireEvent.mouseUp(window, { clientX: 10, clientY: 5 })
    expect(cpu()).toEqual({ x: 0, y: 40, w: 3, h: 8 })
  })
})

describe('Hestia widgets by keyboard', () => {
  it('moves with arrows, resizes with Shift+arrows and keeps it with Enter', () => {
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    expect(status()).toMatch(/Arranging CPU/)
    fireEvent.keyDown(moveButton(), { key: 'ArrowRight' })
    fireEvent.keyDown(moveButton(), { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(moveButton(), { key: 'ArrowDown', shiftKey: true })
    expect(status()).toBe('CPU: column 2, row 1, 4 by 9')
    expect(writes).toEqual([])
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    expect(cpu()).toEqual({ x: 1, y: 0, w: 4, h: 9 })
    expect(status()).toBe('CPU placed')
  })

  it('cancels with Escape and saves nothing', () => {
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    fireEvent.keyDown(moveButton(), { key: 'ArrowDown' })
    fireEvent.keyDown(moveButton(), { key: 'Escape' })
    expect(status()).toBe('CPU move cancelled')
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    expect(writes).toEqual([])
  })

  it('leaves arrows alone until Enter starts arranging', () => {
    const arrow = fireEvent.keyDown(moveButton(), { key: 'ArrowDown' })
    expect(arrow).toBe(true)
    expect(writes).toEqual([])
  })
})

describe('Hestia widgets by click', () => {
  const tool = (name: string) => within(screen.getByRole('group', { name: 'Arrange CPU' })).getByRole('button', { name })
  const begin = () => {
    act(() => moveButton().focus())
    fireEvent.click(moveButton())
  }

  it('starts arranging on a click and offers buttons that move, resize and keep, as the keys do', () => {
    begin()
    expect(status()).toMatch(/Arranging CPU/)
    fireEvent.click(tool('Move right'))
    fireEvent.click(tool('Wider'))
    fireEvent.click(tool('Taller'))
    expect(status()).toBe('CPU: column 2, row 1, 4 by 9')
    expect(writes).toEqual([])
    fireEvent.click(tool('Done'))
    expect(cpu()).toEqual({ x: 1, y: 0, w: 4, h: 9 })
    expect(status()).toBe('CPU placed')
    expect(screen.queryByRole('group')).toBeNull()
    expect(document.activeElement).toBe(moveButton())
  })

  it('focuses the move button when a click from elsewhere starts arranging', () => {
    act(() => (document.activeElement as HTMLElement | null)?.blur())
    fireEvent.click(moveButton())
    expect(document.activeElement).toBe(moveButton())
  })

  it('lets Enter on one of its buttons click that button, not place the widget', () => {
    begin()
    act(() => tool('Move right').focus())
    fireEvent.keyDown(tool('Move right'), { key: 'Enter' })
    expect(screen.getByRole('group', { name: 'Arrange CPU' })).toBeTruthy()
    expect(writes).toEqual([])
  })

  it('cancels from its Cancel button, saves nothing and puts focus back on the move button', () => {
    begin()
    fireEvent.click(tool('Move down'))
    act(() => tool('Cancel').focus())
    fireEvent.click(tool('Cancel'))
    expect(status()).toBe('CPU move cancelled')
    expect(writes).toEqual([])
    expect(document.activeElement).toBe(moveButton())
  })

  it('keeps arranging while focus is on its buttons, and arrows still work there', () => {
    begin()
    act(() => tool('Wider').focus())
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(status()).toBe('CPU: column 1, row 2, 3 by 8')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(status()).toBe('CPU move cancelled')
    expect(document.activeElement).toBe(moveButton())
  })

  it.each([
    ['a click', () => fireEvent.click(moveButton())],
    ['a mouse press and release', () => {
      fireEvent.mouseDown(moveButton(), { button: 0, clientX: 10, clientY: 5 })
      fireEvent.mouseUp(window, { clientX: 10, clientY: 5 })
      fireEvent.click(moveButton())
    }],
  ])('keeps the moves so far when %s on the move button comes mid-arrange, and only shows the buttons', (_, activate) => {
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    fireEvent.keyDown(moveButton(), { key: 'ArrowRight' })
    activate()
    expect(screen.getByRole('group', { name: 'Arrange CPU' })).toBeTruthy()
    expect(status()).toBe('CPU: column 2, row 1, 3 by 8')
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    expect(cpu()).toEqual({ x: 1, y: 0, w: 3, h: 8 })
    expect(status()).toBe('CPU placed')
  })

  it('shows no buttons when Enter starts arranging, or after a drag', () => {
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    expect(screen.queryByRole('group')).toBeNull()
    fireEvent.keyDown(moveButton(), { key: 'Escape' })
    fireEvent.mouseDown(moveButton(), { button: 0, clientX: 10, clientY: 5 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 10, clientY: 5 + 40 * 23 })
    fireEvent.mouseUp(window, { clientX: 10, clientY: 5 + 40 * 23 })
    fireEvent.click(moveButton())
    expect(screen.queryByRole('group')).toBeNull()
  })
})

describe('Hestia arranging says what happened', () => {
  it('says "cannot go further" each time a key changes nothing', () => {
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    fireEvent.keyDown(moveButton(), { key: 'ArrowLeft' })
    const first = status()
    expect(first).toMatch(/^CPU cannot go further/)
    fireEvent.keyDown(moveButton(), { key: 'ArrowLeft' })
    expect(status()).toMatch(/^CPU cannot go further/)
    expect(status()).not.toBe(first)
  })

  it('names the move button by its widget and describes how to move it', () => {
    expect(moveButton().getAttribute('aria-description')).toMatch(/move/i)
  })

  it('gives the move button a target of at least 24px and draws the grip at 3:1 or more', () => {
    expect(moveButton().className).toMatch(/\bmin-h-6\b/)
    const grip = document.querySelector('[data-hestia-widget="cpu"] [data-resize="bottom_right"]')!.className
    expect(grip).toContain('border-[#8fa1b3]')
    expect(grip).not.toMatch(/border-\[#[0-9a-f]+\]\//)
  })
})
