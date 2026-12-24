import { ReactNode, useEffect, useMemo, useState } from 'react'
import { useConversationStore } from '../../stores/conversationStore'
import { useCostStore } from '../../stores/costStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { formatCurrency, formatCurrencyExact } from '../../utils/formatCurrency'
import { TIER_LABELS } from '../../utils/routing'
import Gauge from '../visual/Gauge'
import IconButton from '../visual/IconButton'
import { Download } from '../visual/icons'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

const ARCRELAY_TOTAL_APP_SECONDS_KEY = 'arcos-total-app-seconds'

function formatDuration(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0m'
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  if (hours === 0) return `${minutes}m`
  return `${hours}h ${minutes}m`
}

const dayName = (date: string) => new Date(`${date}T00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

export default function AnalyticsPanel() {
  const getSummary = useCostStore((s) => s.getSummary)
  const getRecordsByDay = useCostStore((s) => s.getRecordsByDay)
  const getRecordsByTier = useCostStore((s) => s.getRecordsByTier)
  const clearRecords = useCostStore((s) => s.clearRecords)
  const records = useCostStore((s) => s.records)
  const conversations = useConversationStore((s) => s.conversations)
  const budgetWarnLimit = useSettingsStore((s) => s.settings.budgetWarnLimit)
  const monthlyBudgetLimit = useSettingsStore((s) => s.settings.monthlyBudgetLimit)

  const [totalAppSeconds, setTotalAppSeconds] = useState(0)

  useEffect(() => {
    const load = () => {
      setTotalAppSeconds(Number.parseInt(localStorage.getItem(ARCRELAY_TOTAL_APP_SECONDS_KEY) ?? '0', 10) || 0)
    }
    load()
    const interval = window.setInterval(load, 15_000)
    return () => window.clearInterval(interval)
  }, [])

  const summary = getSummary()
  const totalSpend = summary.month
  const days = getRecordsByDay(7)
  const busiestDay = Math.max(...days.map((day) => day.amount))
  const models = Object.entries(getRecordsByTier(30)).filter(([, amount]) => amount > 0).sort(([, a], [, b]) => b - a)
    .map(([tier, amount]) => [TIER_LABELS[tier as keyof typeof TIER_LABELS], amount] as const)

  const totalMessages = conversations.reduce((sum, conversation) => (
    sum + conversation.messages.filter((message) => message.role !== 'system').length
  ), 0)

  const localMessages = conversations.reduce((sum, conversation) => (
    sum + conversation.messages.filter((message) => message.role === 'assistant' && message.model === 'ollama').length
  ), 0)

  const paidMessages = records.length
  const fabricSkillsUsed = useMemo(() => (
    conversations.reduce((sum, conversation) => (
      sum + conversation.messages.filter((message) => (
        message.role === 'assistant' &&
        typeof message.routingReason === 'string' &&
        message.routingReason.startsWith('Fabric:')
      )).length
    ), 0)
  ), [conversations])

  const atWarnThreshold = totalSpend >= budgetWarnLimit
  const atHardLimit = totalSpend >= monthlyBudgetLimit

  const handleExportCsv = async () => {
    const rows = records.map((record) => ({
      id: record.id,
      date: record.date,
      model: record.model,
      amount: record.amount,
      conversationId: record.conversationId,
    }))
    const result = await window.electron.spendingExportCsv?.({ records: rows }).catch((error) => ({ success: false, error: String(error) }))
    if (result && !result.success) window.alert(`Spending was not exported: ${result.error ?? 'Unknown error'}`)
  }

  return (
    <div className="space-y-4">
      {(atWarnThreshold || atHardLimit) && (
        <div className={`flex items-start gap-1.5 rounded-lg border px-3 py-2.5 text-xs ${
          atHardLimit
            ? 'border-danger/40 bg-danger/10 text-danger'
            : 'border-warning/40 bg-warning/10 text-warning'
        }`}>
          <StatusMark state={atHardLimit ? 'failed' : 'warning'} label="" />
          <span>
            {atHardLimit
              ? `Monthly limit reached (${formatCurrency(monthlyBudgetLimit)}). Consider switching to local models.`
              : 'Approaching monthly budget.'}
          </span>
        </div>
      )}

      <div className="arcrelay-fit-grid gap-3 [--fit:10rem]">
        <Spend label="Today" amount={summary.today}>
          <Figure label="Today" value={formatCurrency(summary.today)} />
        </Spend>
        <Spend label="7 days" amount={summary.week} details={days.map(({ date, amount }) => `${dayName(date)} ${formatCurrencyExact(amount)}`)}>
          <Figure label="7 days" value={formatCurrency(summary.week)} />
          <div aria-hidden className="mt-2 flex h-8 items-end gap-1">
            {days.map(({ date, amount }) => (
              <div
                key={date}
                data-day={date}
                className={`flex-1 rounded-sm ${amount > 0 ? 'bg-accent' : 'bg-border'}`}
                style={{ height: amount > 0 ? `${Math.max(10, (amount / busiestDay) * 100)}%` : '2px' }}
              />
            ))}
          </div>
        </Spend>
        <Spend label="30 days" amount={totalSpend} details={models.length ? [models.map(([model, amount]) => `${model} ${formatCurrencyExact(amount)}`).join('; ')] : []}>
          <Gauge label="30 days" value={totalSpend} limit={monthlyBudgetLimit} format={formatCurrency} />
          {models.length > 0 && (
            <ul className="mt-2 space-y-1">
              {models.map(([model, amount]) => (
                <li key={model} className="flex items-center gap-2 text-xs">
                  <span className="shrink-0 text-text-muted">{model}</span>
                  <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-background">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${(amount / totalSpend) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Spend>
      </div>

      <div className="arcrelay-fit-grid gap-3 [--fit:7rem]">
        <MetricCard label="Conversations" value={String(conversations.length)} />
        <MetricCard label="Messages" value={String(totalMessages)} />
        <MetricCard label="Paid messages" value={String(paidMessages)} />
      </div>

      <div className="arcrelay-fit-grid gap-3 [--fit:7rem]">
        <MetricCard label="Fabric skills" value={String(fabricSkillsUsed)} />
        <MetricCard label="Time in app" value={formatDuration(totalAppSeconds)} />
        <MetricCard label="Local runs" value={String(localMessages)} />
      </div>

      {records.length > 0 && (
        <div className="flex items-center gap-2">
          <IconButton icon={Download} label="Export spending as CSV" onClick={() => void handleExportCsv()} />
          <Tooltip text="Deletes every spending record. This cannot be undone.">
            <button
              type="button"
              onClick={() => {
                if (!window.confirm('Clear all spending records? This cannot be undone.')) return
                void clearRecords().then(
                  (result) => { if (!result.success) window.alert(`Spending records were not cleared: ${result.error ?? 'Unknown error'}`) },
                  (error) => window.alert(`Spending records were not cleared: ${String(error)}`),
                )
              }}
              className="btn-danger flex-1 text-xs"
            >
              Clear records
            </button>
          </Tooltip>
        </div>
      )}
    </div>
  )
}

/** One spend window. Its tooltip holds the exact amounts, so the whole block is one tab stop. */
function Spend({ label, amount, details = [], children }: { label: string; amount: number; details?: string[]; children: ReactNode }) {
  return (
    <Tooltip text={[`Exact: ${formatCurrencyExact(amount)}`, details.join('; ')].filter(Boolean).join('. ')}>
      <div role="group" aria-label={label} tabIndex={0} className="min-w-0 rounded-lg border border-border bg-background px-3 py-2.5">
        {children}
      </div>
    </Tooltip>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
      <span className="text-text-muted">{label}</span>
      <span className="tabular-nums text-text">{value}</span>
    </div>
  )
}

function MetricCard({
  label,
  value,
}: {
  label: string
  value: string
}) {
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2.5 text-center">
      <p className="text-xs text-text-muted">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-text">{value}</p>
    </div>
  )
}
