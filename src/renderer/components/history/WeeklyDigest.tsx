import { useState, useEffect } from 'react'
import { thisWeek, useCostStore } from '../../stores/costStore'
import { useConversationStore } from '../../stores/conversationStore'
import { formatCurrency, formatCurrencyExact } from '../../utils/formatCurrency'
import IconButton from '../visual/IconButton'
import { X } from '../visual/icons'
import Tooltip from '../visual/Tooltip'

interface Props {
  onDismiss: () => void
}

export default function WeeklyDigest({ onDismiss }: Props) {
  const records = useCostStore((s) => s.records)
  const conversations = useConversationStore((s) => s.conversations)
  /** null until read, and when the read fails */
  const [sessionCount, setSessionCount] = useState<number | null>(null)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const week = thisWeek()

  const spent = records.filter((r) => r.date >= week.day).reduce((sum, r) => sum + r.amount, 0)
  const isThisWeek = (m: { role: string; timestamp: number }) => m.role !== 'system' && m.timestamp >= week.start
  const totalMessages = conversations.reduce((s, c) => s + c.messages.filter(isThisWeek).length, 0)
  const activeConversations = conversations.filter((c) => c.messages.some(isThisWeek)).length

  useEffect(() => {
    // The list is newest first. 500 is the most the main process returns.
    const failed = (reason: string) => {
      setSessionCount(null)
      setSessionError(reason)
    }
    window.electron.sessionList?.(500).then((r) => {
      if (!r?.success) return failed(r?.error ?? 'no reason given')
      setSessionCount(r.sessions.filter((session) => session.date >= week.day).length)
      setSessionError(null)
    }, (error) => failed(String(error)))
  }, [week.day])

  return (
    <div className="fixed inset-x-0 bottom-6 flex justify-center z-40 pointer-events-none px-4">
      <div className="pointer-events-auto bg-surface border border-border rounded-2xl shadow-2xl p-5 w-full max-w-sm">
        <div className="flex items-start justify-between mb-3">
          <div>
            <p className="text-sm font-semibold text-text">Weekly Digest</p>
            <p className="text-xs text-text-muted mt-0.5">This week</p>
          </div>
          <IconButton icon={X} label="Close weekly digest" onClick={onDismiss} className="ml-4" />
        </div>

        <div className="grid grid-cols-2 gap-2 mb-3">
          {[
            {
              label: 'Spent',
              value: (
                <Tooltip text={`Exact: ${formatCurrencyExact(spent)}`}>
                  <span tabIndex={0} className="rounded">{formatCurrency(spent)}</span>
                </Tooltip>
              ),
            },
            { label: 'Sessions', value: sessionCount ?? '—' },
            { label: 'Conversations', value: activeConversations },
            { label: 'Messages', value: totalMessages },
          ].map(({ label, value }) => (
            <div key={label} className="bg-background rounded-lg border border-border px-3 py-2 text-center">
              <p className="text-[11px] text-text-muted">{label}</p>
              <p className="text-sm font-semibold text-text mt-0.5">{value}</p>
            </div>
          ))}
        </div>

        {sessionError && <p className="text-xs text-text-muted mb-3">Sessions could not be read: {sessionError}</p>}

        {spent === 0 && (
          <p className="text-xs text-text-muted italic text-center mb-3">No API spending this week — all local!</p>
        )}

        <Tooltip text="Close the digest">
          <button type="button" onClick={onDismiss} className="btn-primary w-full text-xs py-2">Got it</button>
        </Tooltip>
      </div>
    </div>
  )
}
