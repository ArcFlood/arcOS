import { useState } from 'react'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

/** Shown instead of the grid when the saved workspace cannot be read. Nothing is saved until one button is picked. */
export default function LayoutRecovery() {
  const reason = useWorkspaceStore((s) => s.unreadable)
  const hydrate = useWorkspaceStore((s) => s.hydrate)
  const startEmpty = useWorkspaceStore((s) => s.startEmpty)
  const [tries, setTries] = useState(0)
  const tryAgain = () => {
    setTries((count) => count + 1)
    hydrate()
  }
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md space-y-3 text-sm text-text">
        {/* A new key on each try re-mounts the alert, so a screen reader announces it again. */}
        <div key={tries} role="alert" className="space-y-1">
          <p className="flex items-center gap-2 font-medium">
            <StatusMark state="failed" label="Error" />
            arcRelay could not read your saved pages and layouts.
          </p>
          <p className="text-xs text-text-muted">{reason}</p>
          {tries > 0 && <p className="text-xs text-text-muted">Still could not read it.</p>}
        </div>
        <p className="text-xs text-text-muted">Nothing is saved until you pick one.</p>
        <div className="flex gap-2">
          <Tooltip text="Read the saved pages again">
            <button onClick={tryAgain} className="arcrelay-action-primary rounded px-2.5 py-1.5 text-xs">Try again</button>
          </Tooltip>
          <Tooltip text="Replace the saved pages and layouts with one empty page">
            <button onClick={startEmpty} className="arcrelay-action rounded px-2.5 py-1.5 text-xs">Start empty</button>
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
