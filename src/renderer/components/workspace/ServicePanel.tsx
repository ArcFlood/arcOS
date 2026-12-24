import { useEffect } from 'react'
import ServiceCard from '../services/ServiceCard'
import { useServiceStore, useServiceViews } from '../../stores/serviceStore'
import { ToolRun, useToolExecutionStore } from '../../stores/toolExecutionStore'
import IconButton from '../visual/IconButton'
import { RefreshCw, Square, Trash2 } from '../visual/icons'
import StatusMark, { StatusState } from '../visual/StatusMark'

const RUN_STATES: Record<ToolRun['status'], StatusState> = { running: 'busy', completed: 'working', error: 'failed', aborted: 'skipped' }
const RUN_NAMES: Record<ToolRun['status'], string> = { running: 'Running', completed: 'Finished', error: 'Failed', aborted: 'Stopped' }

export default function ServicePanel({ onOpenSettings }: { onOpenSettings: () => void }) {
  const services = useServiceStore((s) => s.services)
  const checkAllServices = useServiceStore((s) => s.checkAllServices)
  const checkNow = useServiceStore((s) => s.checkNow)
  const checking = useServiceStore((s) => s.checking)
  const checkError = useServiceStore((s) => s.checkError)
  const monitor = useServiceStore((s) => s.monitor)
  const views = useServiceViews()
  const runs = useToolExecutionStore((s) => s.runs)
  const abortRun = useToolExecutionStore((s) => s.abortRun)
  const clearRuns = useToolExecutionStore((s) => s.clearRuns)

  useEffect(() => {
    checkAllServices().catch(() => {})
  }, [checkAllServices])

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-text-muted">{monitor?.running === false && 'Automatic checks are off'}</p>
        <IconButton
          icon={RefreshCw}
          label="Check all services now"
          tooltip={`Check all services now. arcRelay also checks every 30 seconds.${monitor?.lastSweep ? ` Last monitor check: ${new Date(monitor.lastSweep).toLocaleTimeString()}.` : ''}`}
          disabledReason={checking ? 'Already checking' : undefined}
          onClick={() => void checkNow()}
        />
      </div>
      {checkError && (
        <p className="flex items-start gap-1.5 break-words text-xs text-danger">
          <StatusMark state="failed" />
          <span>{checkError}</span>
        </p>
      )}

      <div className="arcrelay-fit-grid gap-2 [--fit:12rem]">
        {views.map((view) => (
          <ServiceCard key={view.id} view={view} service={services.find(({ name }) => name === view.id)} onOpenSettings={onOpenSettings} />
        ))}
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-text">Recent tool runs</p>
          <IconButton icon={Trash2} label="Clear recent tool runs" disabledReason={runs.length === 0 ? 'No runs to clear' : undefined} onClick={clearRuns} />
        </div>
        {runs.length === 0 && <p className="text-xs text-text-muted">None yet</p>}
        {runs.map((run) => (
          <div key={run.id} className="arcrelay-subpanel rounded-lg p-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="inline-flex min-w-0 items-center gap-2 text-sm text-text">
                <StatusMark state={RUN_STATES[run.status]} label={RUN_NAMES[run.status]} />
                <span className="break-words">{run.title}</span>
              </p>
              {run.status === 'running' && <IconButton icon={Square} label={`Stop ${run.title}`} onClick={() => abortRun(run.id)} />}
            </div>
            <p className="mt-1 text-xs text-text-muted">
              {new Date(run.startedAt).toLocaleTimeString()}
              {run.stageLabel && ` · ${run.stageLabel}`}
            </p>
            <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-text-muted">{run.output || run.error || 'Waiting for output'}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
