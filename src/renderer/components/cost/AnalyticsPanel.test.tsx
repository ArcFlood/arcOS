import { act, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import AnalyticsPanel from './AnalyticsPanel'
import { useConversationStore } from '../../stores/conversationStore'
import { useCostStore } from '../../stores/costStore'
import { useSettingsStore } from '../../stores/settingsStore'
import type { SpendingRecord } from '../../stores/types'

const today = new Date().toISOString().slice(0, 10)
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
const record = (fields: Partial<SpendingRecord>): SpendingRecord => ({ id: crypto.randomUUID(), date: today, model: 'haiku', amount: 1, ...fields })

beforeEach(() => {
  useConversationStore.setState({ conversations: [], activeConversationId: null })
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, monthlyBudgetLimit: 15, budgetWarnLimit: 10 } })
  useCostStore.setState({ records: [] })
})

it('shows half a tenth of a cent as under a cent, with the exact amount in the tooltip', () => {
  useCostStore.setState({ records: [record({ amount: 0.0005 })] })
  render(<AnalyticsPanel />)
  expect(document.body.textContent).not.toContain('0.500m')
  const todaySpend = screen.getByRole('group', { name: 'Today' })
  expect(todaySpend.textContent).toContain('<$0.01')
  expect(todaySpend.getAttribute('aria-description')).toBe('Exact: $0.0005')
})

it('draws the 30-day spend against the monthly budget', () => {
  useCostStore.setState({ records: [record({ amount: 3 }), record({ date: daysAgo(10), amount: 2 }), record({ date: daysAgo(40), amount: 7 })] })
  render(<AnalyticsPanel />)
  const meter = screen.getByRole('meter', { name: '30 days' })
  expect(meter.getAttribute('aria-valuetext')).toBe('$5.00 of $15.00')
})

it('draws a bar for each of the last 7 days, with each exact amount in the tooltip', () => {
  useCostStore.setState({ records: [record({ amount: 0.25 }), record({ date: daysAgo(2), amount: 0.0007 }), record({ date: daysAgo(9), amount: 4 })] })
  render(<AnalyticsPanel />)
  const week = screen.getByRole('group', { name: '7 days' })
  expect(week.querySelectorAll('[data-day]')).toHaveLength(7)
  const tooltip = week.getAttribute('aria-description') ?? ''
  expect(tooltip).toMatch(/^Exact: \$0\.2507\./)
  expect(tooltip).toContain('$0.0007')
  expect(tooltip).toContain('$0.25')
  expect(tooltip).not.toContain('$4')
})

it('draws spend by model over 30 days, naming each paid model and keeping amounts in the tooltip', () => {
  useCostStore.setState({ records: [record({ model: 'haiku', amount: 1 }), record({ model: 'arc-opus', amount: 3 }), record({ model: 'arc-sonnet', date: daysAgo(40), amount: 9 })] })
  render(<AnalyticsPanel />)
  const month = screen.getByRole('group', { name: '30 days' })
  expect(month.textContent).toContain('haiku')
  expect(month.textContent).toContain('arc-opus')
  expect(month.textContent).not.toContain('arc-sonnet')
  expect(month.getAttribute('aria-description')).toBe('Exact: $4.00. arc-opus $3.00; haiku $1.00')
})

it('keeps the budget warning as text, with a mark', () => {
  useCostStore.setState({ records: [record({ amount: 11 })] })
  render(<AnalyticsPanel />)
  expect(screen.getByText(/Approaching monthly budget/).parentElement?.querySelector('svg')).toBeTruthy()
})

it('names the export icon and keeps the word on Clear records', () => {
  useCostStore.setState({ records: [record({})] })
  render(<AnalyticsPanel />)
  expect(screen.getByRole('button', { name: 'Export spending as CSV' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Clear records' }).getAttribute('aria-description')).toMatch(/cannot be undone/)
})

it('draws a day without spend as a stub, unlike a day with spend', () => {
  useCostStore.setState({ records: [record({ amount: 0.25 })] })
  render(<AnalyticsPanel />)
  const week = screen.getByRole('group', { name: '7 days' })
  const spendDay = week.querySelector<HTMLElement>(`[data-day="${today}"]`)!
  const emptyDay = week.querySelector<HTMLElement>(`[data-day="${daysAgo(1)}"]`)!
  expect(spendDay.style.height).toBe('100%')
  expect(emptyDay.style.height).toBe('2px')
  expect(emptyDay.className).not.toBe(spendDay.className)
})

it('sizes each model bar by its share of the 30-day spend', () => {
  useCostStore.setState({ records: [record({ model: 'haiku', amount: 1 }), record({ model: 'arc-opus', amount: 3 })] })
  render(<AnalyticsPanel />)
  const widths = [...screen.getByRole('group', { name: '30 days' }).querySelectorAll<HTMLElement>('li [style]')].map((bar) => bar.style.width)
  expect(widths).toEqual(['75%', '25%'])
})

it('says when the monthly limit is reached, with a failed mark', () => {
  useCostStore.setState({ records: [record({ amount: 16 })] })
  render(<AnalyticsPanel />)
  const warning = screen.getByText(/Monthly limit reached \(\$15\.00\)/).parentElement!
  expect(warning.querySelector('svg')?.getAttribute('class')).toContain('text-danger')
  expect(screen.queryByText(/Approaching monthly budget/)).toBeNull()
})

it('asks before clearing records, and keeps them when the person says no', () => {
  const clear = vi.fn(async () => ({ success: true }))
  Object.assign(window, { electron: { ...window.electron, db: { spending: { clear } } } })
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
  useCostStore.setState({ records: [record({})] })
  render(<AnalyticsPanel />)
  screen.getByRole('button', { name: 'Clear records' }).click()
  expect(window.confirm).toHaveBeenCalled()
  expect(clear).not.toHaveBeenCalled()
})

it('shows why an export failed', async () => {
  const spendingExportCsv = vi.fn(async () => ({ success: false, error: 'Writing is not allowed' }))
  Object.assign(window, { electron: { ...window.electron, spendingExportCsv } })
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
  useCostStore.setState({ records: [record({})] })
  render(<AnalyticsPanel />)
  await act(async () => { screen.getByRole('button', { name: 'Export spending as CSV' }).click() })
  expect(alert).toHaveBeenCalledWith(expect.stringContaining('Writing is not allowed'))
})
