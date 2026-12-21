import { Profiler } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
const moveButton = () => screen.getByRole('button', { name: 'Move CPU' })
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
