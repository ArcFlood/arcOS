import MemoryWorkspacePanel from '../workspace/MemoryWorkspacePanel'
import IconButton from '../visual/IconButton'
import { X } from '../visual/icons'

interface Props {
  open: boolean
  onClose: () => void
}

/** The Memory module in a drawer, so both say the same thing. Escape is handled by Layout. */
export default function MemoryPanel({ open, onClose }: Props) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="memory-drawer-title"
        className="relative ml-auto flex h-full w-[480px] max-w-full flex-col border-l border-border bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 id="memory-drawer-title" className="text-sm font-semibold text-text">ARC-Memory</h2>
          <IconButton icon={X} label="Close memory" onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <MemoryWorkspacePanel />
        </div>
      </div>
    </div>
  )
}
