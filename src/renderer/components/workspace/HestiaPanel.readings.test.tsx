import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { default: HestiaPanel } = await import('./HestiaPanel')

type Metrics = Awaited<ReturnType<NonNullable<typeof window.electron.hestiaSystemMetrics>>>
const GB = 1024 ** 3

const reading = (fields: Partial<Metrics> = {}): Metrics => ({
  success: true,
  sampledAt: Date.now(),
  platform: 'darwin',
  hostname: 'demo-mac',
  uptimeSeconds: 3 * 86400 + 4 * 3600,
  bootTimeIso: new Date(Date.now() - (3 * 86400 + 4 * 3600) * 1000).toISOString(),
  cpu: { model: 'Apple M1', coreCount: 2, loadAverage: [], totalPercent: 23, cores: [{ index: 0, percent: 30 }, { index: 1, percent: 16 }] },
  memory: { totalBytes: 32 * GB, freeBytes: 20 * GB, usedBytes: 12 * GB, usedPercent: 37.5 },
  disks: [{ filesystem: '/dev/disk3s1', sizeBytes: 500 * GB, usedBytes: 200 * GB, availableBytes: 300 * GB, usedPercent: 40, mount: '/' }],
  network: [{ interfaceName: 'en0', address: '192.168.1.20', bytesIn: 2 * GB, bytesOut: GB }],
  topProcesses: [{ pid: 101, cpuPercent: 42, memoryPercent: 3, command: 'node' }],
  sensors: { available: true, detail: 'iSMC', temperatures: [{ name: 'CPU', valueCelsius: 52 }], fans: [], power: [], current: [], voltage: [], battery: [] },
  ...fields,
})

// As main sends it when the sample could not be taken: zeros that are not readings.
const failed = (error: string) => reading({
  success: false, uptimeSeconds: 0,
  cpu: { model: 'unknown', coreCount: 0, loadAverage: [], totalPercent: 0, cores: [] },
  memory: { totalBytes: 0, freeBytes: 0, usedBytes: 0, usedPercent: 0 },
  disks: [], network: [], topProcesses: [],
  sensors: { available: false, detail: 'Sensor data unavailable.', temperatures: [], fans: [], power: [], current: [], voltage: [], battery: [] },
  error,
})

const widget = (id: string) => document.querySelector(`[data-hestia-widget="${id}"]`) as HTMLElement
const show = async (next: () => Promise<Metrics>) => {
  Object.assign(window, { electron: { hestiaSystemMetrics: vi.fn(next) } })
  render(<HestiaPanel />)
  await act(async () => {})
}

beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] }))
afterEach(() => vi.useRealTimers())

describe('Hestia readings', () => {
  it('draws a successful reading as gauges with the exact numbers', async () => {
    await show(async () => reading())
    expect(within(widget('cpu')).getByRole('meter').getAttribute('aria-valuetext')).toBe('23% of 100%')
    expect(within(widget('memory')).getByText('12 GB of 32 GB')).toBeTruthy()
    expect(within(widget('disk')).getByText('200 GB of 500 GB')).toBeTruthy()
    expect(within(widget('cpu-cores')).getAllByRole('meter')).toHaveLength(2)
  })

  it('never draws a failed reading as gauges, and shows the failed mark and the reason', async () => {
    await show(async () => failed('Demo: top did not answer'))
    expect(screen.queryAllByRole('meter')).toEqual([])
    expect(screen.queryByText(/^0%/)).toBeNull()
    expect(screen.getByText('Demo: top did not answer')).toBeTruthy()
    expect(within(widget('cpu')).getByRole('img', { name: /failed/i })).toBeTruthy()
  })

  it('shows waiting, not a gauge or a failure, until the first reading arrives', async () => {
    await show(() => new Promise(() => {}))
    expect(screen.queryAllByRole('meter')).toEqual([])
    expect(within(widget('cpu')).getByRole('img', { name: /waiting/i })).toBeTruthy()
    expect(within(widget('cpu')).queryByRole('img', { name: /failed/i })).toBeNull()
  })

  it('shows the age of the reading, and marks it once it is old', async () => {
    await show(async () => reading({ sampledAt: Date.now() - 90_000 }))
    expect(screen.getByText('2 min old')).toBeTruthy()
    expect(screen.getByRole('img', { name: /old reading/i }).getAttribute('data-state')).toBe('warning')
  })

  it('keeps the last good reading, with its age, when a later one fails', async () => {
    const next = vi.fn<() => Promise<Metrics>>().mockResolvedValueOnce(reading()).mockResolvedValue(failed('Demo: top did not answer'))
    await show(next)
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(screen.getByText('Demo: top did not answer')).toBeTruthy()
    expect(within(widget('cpu')).getByRole('meter')).toBeTruthy()
    expect(screen.getByText('15s old')).toBeTruthy()
    // The failed samples' zeros never join the trend line.
    expect(within(widget('cpu')).queryByRole('img', { name: 'Recent trend' })).toBeNull()
    expect(screen.getByRole('img', { name: /old reading/i })).toBeTruthy()
  })

  it('shows why sensors are missing, with the failed mark, instead of readings', async () => {
    await show(async () => reading({ sensors: { ...reading().sensors, available: false, detail: 'iSMC is not installed.', temperatures: [] } }))
    expect(within(widget('sensors')).getByText('iSMC is not installed.')).toBeTruthy()
    expect(within(widget('sensors')).getByRole('img', { name: /failed/i })).toBeTruthy()
  })

  it('names the sensor chooser and gives it a tooltip', async () => {
    await show(async () => reading())
    const choose = within(widget('sensors')).getByRole('button', { name: 'Choose sensors' })
    expect(choose.getAttribute('aria-description') ?? choose.getAttribute('aria-label')).toBeTruthy()
  })
})

describe('Hestia words', () => {
  // As scripts/count-words.js counts them. The module's own title bar adds one more: "Hestia".
  const visibleWords = () => {
    const texts = document.createTreeWalker(document.querySelector('.hestia-surface')!, NodeFilter.SHOW_TEXT)
    const seen: string[] = []
    while (texts.nextNode()) if (!texts.currentNode.parentElement!.closest('.sr-only, [role="tooltip"]')) seen.push(texts.currentNode.textContent!)
    return seen.join(' ').split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word))
  }

  it('shows the demo reading in at most half the 150 words it had', async () => {
    const { fakeElectron } = await import('../../demo/fakeElectron')
    await show(() => fakeElectron.hestiaSystemMetrics!())
    const words = visibleWords()
    expect(words.length, words.join(' ')).toBeLessThanOrEqual(74)
  })
})

describe('Hestia marks', () => {
  it('draws waiting as busy, never as working or off', async () => {
    await show(() => new Promise(() => {}))
    expect([...new Set(screen.getAllByRole('img', { name: 'Waiting for the first reading' }).map((mark) => mark.getAttribute('data-state')))]).toEqual(['busy'])
  })

  it('draws a failed first reading as failed in the header and in each widget', async () => {
    await show(async () => failed('Demo: top did not answer'))
    expect(screen.getByRole('img', { name: 'No reading' }).getAttribute('data-state')).toBe('failed')
    expect(within(widget('cpu')).getByRole('img', { name: /failed/i }).getAttribute('data-state')).toBe('failed')
  })

  it('draws a fresh reading as working', async () => {
    await show(async () => reading())
    expect(screen.getByRole('img', { name: 'Current reading' }).getAttribute('data-state')).toBe('working')
  })

  it('never marks the reading current once a later sample failed', async () => {
    const next = vi.fn<() => Promise<Metrics>>().mockResolvedValueOnce(reading()).mockResolvedValue(failed('Demo: top did not answer'))
    await show(next)
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500) })
    expect(screen.getByText('Demo: top did not answer')).toBeTruthy()
    expect(screen.queryByRole('img', { name: 'Current reading' })).toBeNull()
    expect(screen.getByRole('img', { name: /old reading/i }).getAttribute('data-state')).toBe('warning')
  })

  it('draws failing sensors as failed, not as off', async () => {
    await show(async () => reading({ sensors: { ...reading().sensors, available: false, reason: 'error', detail: 'iSMC is installed but unavailable: SMC open failed', temperatures: [] } }))
    expect(within(widget('sensors')).getByRole('img', { name: /failed/i }).getAttribute('data-state')).toBe('failed')
    expect(within(widget('sensors')).getByText(/SMC open failed/)).toBeTruthy()
  })

  it('draws sensors that are not installed as needing setup, not as failed', async () => {
    await show(async () => reading({ sensors: { ...reading().sensors, available: false, reason: 'missing', detail: 'iSMC is not installed.', temperatures: [] } }))
    const mark = within(widget('sensors')).getByRole('img', { name: 'Sensors need setup' })
    expect(mark.getAttribute('data-state')).toBe('setup')
    expect(within(widget('sensors')).queryByRole('img', { name: /failed/i })).toBeNull()
    expect(within(widget('sensors')).getByText('iSMC is not installed.')).toBeTruthy()
  })

  it('never starts a sample while the last one is still running', async () => {
    let finish!: (metrics: Metrics) => void
    const next = vi.fn<() => Promise<Metrics>>().mockReturnValueOnce(new Promise((resolve) => { finish = resolve })).mockResolvedValue(reading())
    await show(next)
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500 * 3) })
    expect(next).toHaveBeenCalledTimes(1)
    await act(async () => { finish(reading()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500) })
    expect(next).toHaveBeenCalledTimes(2)
  })
})
