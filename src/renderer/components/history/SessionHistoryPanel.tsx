import HistoryPanel from '../workspace/HistoryPanel'
import IconButton from '../visual/IconButton'
import { X } from '../visual/icons'

interface Props {
  open: boolean
  onClose: () => void
}

/** The History module in a dialog, so both say the same thing. Escape is handled by Layout. */
export default function SessionHistoryPanel({ open, onClose }: Props) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-history-title"
        className="flex h-[80vh] w-[860px] max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <h2 id="session-history-title" className="text-sm font-semibold text-text">Session History</h2>
          <IconButton icon={X} label="Close session history" onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1">
          <HistoryPanel />
        </div>
      </div>
    </div>
  )
}
