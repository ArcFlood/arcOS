import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSettingsStore } from '../../stores/settingsStore'
import SettingsPanel from './SettingsPanel'

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Tools module shortcut' })

it.each([
  [{ key: 'k', metaKey: true }, '⌘K is already used by New Terminal Session'],
  // On a Mac, Option changes the key: ⌥⌘Z gives Ω and ⌥⌘H gives ˙.
  [{ key: 'Ω', code: 'KeyZ', metaKey: true, altKey: true }, '⌘⌥Z is already used by Undo layout change'],
  [{ key: '˙', code: 'KeyH', metaKey: true, altKey: true }, '⌘⌥H is already used by Close, hide, minimise or quit'],
  [{ key: 'f', code: 'KeyF', metaKey: true, ctrlKey: true }, '⌘F is already used by Full screen'],
  [{ key: 'ArrowUp', shiftKey: true }, '⇧↑ is already used by Resize while arranging'],
  [{ key: 'c', metaKey: true }, '⌘C is already used by Copy'],
])('refuses a module shortcut arcRelay already uses, and says which', (press, message) => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), press)
  expect(field().value).toBe('None')
  expect(screen.getByRole('status').textContent).toBe(message)
})

it('takes a free shortcut', () => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), { key: 'j', metaKey: true })
  expect(field().value).toBe('⌘J')
  expect(screen.getByRole('status').textContent).toBe('')
})

it('stores an Option shortcut by its letter, so the module toggle can match it', () => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), { key: '∆', code: 'KeyJ', metaKey: true, altKey: true })
  expect(field().value).toBe('⌘⌥J')
})

it('clears the refusal when the field is cleared', () => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), { key: 'k', metaKey: true })
  fireEvent.keyDown(field(), { key: 'Backspace' })
  expect(screen.getByRole('status').textContent).toBe('')
})

describe('Task 37', () => {
  beforeEach(() => {
    useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, routingMode: 'ollama' }, hasApiKey: false })
    vi.stubGlobal('electron', { voiceStatus: () => new Promise(() => {}), db: { settings: { set: vi.fn().mockResolvedValue({ success: true }) } } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('names each tab and keeps what it holds in its tooltip', () => {
    render(<SettingsPanel />)
    expect(screen.getByRole('button', { name: 'Appearance' }).getAttribute('aria-description')).toBe('Theme and typography')
    expect(screen.getByRole('button', { name: 'Appearance' }).querySelector('svg')).not.toBeNull()
  })

  it('lists Haiku and Opus, and offers the routing style for Auto', () => {
    render(<SettingsPanel />)
    const mode = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Mode' })
    expect([...mode.options].map((option) => option.value)).toEqual(['ollama', 'auto', 'haiku', 'arc-sonnet', 'arc-opus'])
    expect(screen.queryByRole('combobox', { name: 'Routing style' })).toBeNull()
    fireEvent.change(mode, { target: { value: 'auto' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Routing style' }), { target: { value: 'quality-first' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
    expect(useSettingsStore.getState().settings).toMatchObject({ routingMode: 'auto', routingAggressiveness: 'quality-first' })
  })

  it('no longer offers the Start Ollama switch, which did nothing', () => {
    render(<SettingsPanel />)
    expect(screen.queryByText(/Start Ollama automatically/)).toBeNull()
  })

  it('shows each shortcut key as its own key cap', () => {
    render(<SettingsPanel />)
    const copy = screen.getByText('Copy').parentElement!
    expect([...copy.querySelectorAll('kbd')].map((key) => key.textContent)).toEqual(['⌘', 'C'])
  })

  it('marks unsaved changes until they are saved or cancelled', () => {
    render(<SettingsPanel />)
    expect(screen.queryByText('Unsaved')).toBeNull()
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'haiku' } })
    expect(screen.getByText('Unsaved')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Unsaved')).toBeNull()
  })

  it('keeps unsaved edits through one Escape, and lets the next one close', () => {
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    render(<SettingsPanel />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'haiku' } })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(behind).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/Escape again discards/)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(behind).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', behind)
  })

  it('lets Escape close at once when nothing is unsaved', () => {
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    render(<SettingsPanel />)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(behind).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', behind)
  })

  it('closes an open tooltip first, so that Escape does not count', async () => {
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    render(<SettingsPanel />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'haiku' } })
    fireEvent.focus(screen.getByRole('button', { name: 'Appearance' }))
    await screen.findByRole('tooltip')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(behind).not.toHaveBeenCalled()
    window.removeEventListener('keydown', behind)
  })

  it('asks before resetting every setting', () => {
    const reset = vi.fn()
    useSettingsStore.setState({ resetToDefaults: reset })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<SettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'About' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset all settings' }))
    expect(confirm).toHaveBeenCalled()
    expect(reset).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Reset all settings' }))
    expect(reset).toHaveBeenCalledTimes(1)
  })

  it('warns when a colour is too faint to read, and gives the ratio', () => {
    render(<SettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }))
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Text Color' }), { target: { value: '#2a2f36' } })
    expect(screen.getByRole('alert').textContent).toMatch(/Too faint to read: 1\.\d+:1, needs 4\.5:1/)
  })

  it('does not call the voice service missing while it is still being checked', () => {
    render(<SettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Connections' }))
    expect(screen.queryByText(/Missing|Not Ready/)).toBeNull()
    expect(screen.getAllByRole('img', { name: 'Not checked' }).length).toBeGreaterThan(0)
  })

  it('warns again after the edits were cancelled and made anew', () => {
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    render(<SettingsPanel />)
    const mode = screen.getByRole('combobox', { name: 'Mode' })
    fireEvent.change(mode, { target: { value: 'haiku' } })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.change(mode, { target: { value: 'haiku' } })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(behind).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/Escape again discards/)
    window.removeEventListener('keydown', behind)
  })

  it('judges a colour by the panel background it reads worst on', () => {
    render(<SettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }))
    // #808080 passes on the darkest panel (4.8:1) but not on the lightest (3.7:1).
    fireEvent.change(screen.getByRole('textbox', { name: 'Text Color' }), { target: { value: '#808080' } })
    expect(screen.getByRole('alert').textContent).toMatch(/Too faint to read: 3\.7:1, needs 4\.5:1/)
  })

  it('marks the open tab as the current one', () => {
    render(<SettingsPanel />)
    expect(screen.getByRole('button', { name: 'General' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Appearance' }).getAttribute('aria-current')).toBeNull()
  })

  it('keeps "then" a word between key caps', () => {
    render(<SettingsPanel />)
    const row = screen.getByText('Arrange a module from its name').parentElement!
    expect([...row.querySelectorAll('kbd')].map((key) => key.textContent)).toEqual(['Enter', '↑', '↓', '←', '→'])
    expect(row.textContent).toContain('then')
  })

  it('draws every voice mark as not checked while arcRelay is still asking', () => {
    render(<SettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Connections' }))
    for (const name of ['arcRelay Playback', 'Legacy Voice Server', 'API Key']) {
      const marks = [...screen.getByText(name).parentElement!.querySelectorAll('[role="img"]')]
      expect(marks.map((mark) => mark.getAttribute('aria-label'))).toEqual(['Not checked'])
    }
  })

  it('says so in words when the voice status cannot be read', async () => {
    vi.stubGlobal('electron', { voiceStatus: () => Promise.reject(new Error('no ipc')) })
    render(<SettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Connections' }))
    expect(await screen.findByText('Could not read the voice status.')).toBeTruthy()
  })
})

it('lets Escape reach an overlay opened over Settings, even with unsaved edits', () => {
  const behind = vi.fn()
  window.addEventListener('keydown', behind)
  render(<SettingsPanel covered />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'haiku' } })
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(behind).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(/Escape again discards/)).toBeNull()
  window.removeEventListener('keydown', behind)
})

it('says a plugin chooses its own model before the daily budget rule', () => {
  render(<SettingsPanel />)
  const about = screen.getByRole('button', { name: 'About Routing Policy' }).getAttribute('aria-description') ?? ''
  expect(about).not.toMatch(/Once the daily budget is reached, every mode/)
  expect(about).toMatch(/plugin.*daily budget/i)
})

describe('keyboard in the module shortcut field (WCAG 2.1.2)', () => {
  it('lets Tab and Shift+Tab move focus out of the field', () => {
    render(<SettingsPanel />)
    expect(fireEvent.keyDown(field(), { key: 'Tab' })).toBe(true)
    expect(fireEvent.keyDown(field(), { key: 'Tab', shiftKey: true })).toBe(true)
    expect(field().value).toBe('None')
  })

  it('leaves the field on Escape without clearing it or closing Settings', () => {
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    render(<SettingsPanel />)
    field().focus()
    fireEvent.keyDown(field(), { key: 'j', metaKey: true })
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(field().value).toBe('⌘J')
    expect(document.activeElement).not.toBe(field())
    expect(behind).not.toHaveBeenCalled()
    expect(screen.queryByText(/Escape again discards/)).toBeNull()
    window.removeEventListener('keydown', behind)
  })

  it('clears the shortcut with Delete', () => {
    render(<SettingsPanel />)
    fireEvent.keyDown(field(), { key: 'j', metaKey: true })
    fireEvent.keyDown(field(), { key: 'Delete' })
    expect(field().value).toBe('None')
  })
})

describe('Settings as a modal dialog', () => {
  it('is a modal dialog named by its heading, with focus on the first tab', () => {
    render(<SettingsPanel />)
    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'General' }))
  })

  it('keeps Tab inside Settings, both ways', () => {
    render(<SettingsPanel />)
    const general = screen.getByRole('button', { name: 'General' })
    const save = screen.getByRole('button', { name: 'Save Changes' })
    save.focus()
    fireEvent.keyDown(save, { key: 'Tab' })
    expect(document.activeElement).toBe(general)
    fireEvent.keyDown(general, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(save)
  })

  it('gives focus back to what opened it when it closes', () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const { unmount } = render(<SettingsPanel />)
    expect(document.activeElement).not.toBe(opener)
    unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('hides the Unsaved badge while the Escape warning shows', () => {
    render(<SettingsPanel />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'haiku' } })
    expect(screen.getByText('Unsaved')).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByRole('alert').textContent).toMatch(/Escape again discards/)
    expect(screen.queryByText('Unsaved')).toBeNull()
  })

  it('draws a visible focus ring on the hex colour field (WCAG 2.4.7)', () => {
    render(<SettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }))
    expect(screen.getByRole('textbox', { name: 'Text Color' }).className).not.toMatch(/outline-none/)
  })
})

it('lets Tab leave Settings while another overlay covers it, so that overlay can be reached', () => {
  render(<SettingsPanel covered />)
  const save = screen.getByRole('button', { name: 'Save Changes' })
  save.focus()
  expect(fireEvent.keyDown(save, { key: 'Tab' })).toBe(true)
  expect(document.activeElement).toBe(save)
})
