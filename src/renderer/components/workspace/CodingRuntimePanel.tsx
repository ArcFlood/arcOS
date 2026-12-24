import { useEffect } from 'react'
import { useCodingRuntimeStore } from '../../stores/codingRuntimeStore'
import type { CodingRuntimeStatus } from '../../stores/types'
import IconButton from '../visual/IconButton'
import { ArrowDown, ArrowUp, ExternalLink, FolderOpen, GitBranch, Info, RefreshCw, Terminal } from '../visual/icons'
import StatusMark, { StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'
import AuditPanel from './AuditPanel'
import ErrorLogPanel from '../debug/ErrorLogPanel'
import PlatformUpdatesPanel from './PlatformUpdatesPanel'

const READINESS: Record<Exclude<CodingRuntimeStatus['mergeReadiness'], 'unknown'>, { state: StatusState; name: string }> = {
  ready: { state: 'working', name: 'Ready to merge' },
  needs_sync: { state: 'warning', name: 'Behind its upstream' },
  pending_local_changes: { state: 'warning', name: 'Has local changes' },
  conflicted: { state: 'failed', name: 'Has conflicts' },
}

const SEGMENTS = [
  ['stagedChanges', 'staged', 'bg-success'],
  ['unstagedChanges', 'unstaged', 'bg-warning'],
  ['untrackedFiles', 'untracked', 'bg-text-muted'],
  ['conflictCount', 'conflicts', 'bg-danger'],
] as const

export default function CodingRuntimePanel() {
  const status = useCodingRuntimeStore((s) => s.status)
  const loading = useCodingRuntimeStore((s) => s.loading)
  const error = useCodingRuntimeStore((s) => s.error)
  const refresh = useCodingRuntimeStore((s) => s.refresh)

  // Not after a failed refresh: retrying on its own would loop and hide the error behind "Loading".
  useEffect(() => {
    if (!status && !loading && !error) {
      refresh().catch(() => {})
    }
  }, [status, loading, error, refresh])

  return (
    <div className="space-y-3 p-3">
      <section className="rounded-xl border border-border bg-[#12161b] p-3">
        {/* The log draws its own "Error Log" title. */}
        <div className="mb-1 flex justify-end">
          <IconButton icon={Info} label="About the Error Log" tooltip="Main and renderer process logs, for troubleshooting arcRelay." />
        </div>
        <ErrorLogPanel embedded />
      </section>

      <section className="arcrelay-subpanel space-y-2 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="arcrelay-kicker">Repository</p>
          <div className="ml-auto flex gap-1">
            <IconButton
              icon={RefreshCw}
              label="Refresh Dev Tools"
              tooltip="Read the repository state from Git again. arcRelay asks Git directly, not the terminal."
              disabledReason={loading ? 'Refreshing' : undefined}
              onClick={() => void refresh()}
            />
            <IconButton
              icon={FolderOpen}
              label="Open the repository folder"
              tooltip={status?.activeRepositoryPath ?? undefined}
              disabledReason={status?.activeRepositoryPath ? undefined : 'No repository found'}
              onClick={() => status?.activeRepositoryPath && void window.electron.openPath(status.activeRepositoryPath)}
            />
            <IconButton
              icon={FolderOpen}
              label="Open the OpenClaw workspace"
              tooltip={status ? `Open the linked OpenClaw workspace: ${status.linkedWorkspacePath}` : undefined}
              disabledReason={status ? undefined : 'Not loaded yet'}
              onClick={() => status && void window.electron.openPath(status.linkedWorkspacePath)}
            />
            {status?.openClawControlUrl && (
              <IconButton icon={ExternalLink} label="Open OpenClaw" tooltip={status.openClawControlUrl} onClick={() => void window.electron.openExternal(status.openClawControlUrl!)} />
            )}
          </div>
        </div>

        {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}

        <RepositoryState status={status} loading={loading} error={error} />
      </section>

      <section className="rounded-xl border border-border bg-[#12161b]">
        <AuditPanel />
      </section>

      <PlatformUpdatesPanel />
    </div>
  )
}

function RepositoryState({ status, loading, error }: { status: CodingRuntimeStatus | null; loading: boolean; error: string | null }) {
  if (!status) {
    // The error above already says why there is no status.
    if (error) return null
    return (
      <p className="flex items-center gap-2 text-xs text-text-muted">
        <StatusMark state={loading ? 'busy' : 'unknown'} />
        {loading ? 'Loading' : 'Not checked yet'}
      </p>
    )
  }
  if (!status.activeRepositoryPath || status.mergeReadiness === 'unknown') {
    return (
      <>
        <p className="flex items-center gap-2 text-xs text-text-muted">
          <StatusMark state="unknown" />
          {status.activeRepositoryPath ? 'A git command failed, so this repository was not checked.' : 'No Git repository found, so nothing was checked.'}
        </p>
        {status.gitError && <p className="break-words font-mono text-xs text-warning">{status.gitError}</p>}
      </>
    )
  }
  return <Repository status={status} readiness={READINESS[status.mergeReadiness]} />
}

function Repository({ status, readiness }: { status: CodingRuntimeStatus; readiness: { state: StatusState; name: string } }) {
  const changed = SEGMENTS.reduce((sum, [key]) => sum + status[key], 0)
  const changes = `${changed} changed files: ${SEGMENTS.map(([key, word]) => `${status[key]} ${word}`).join(', ')}`
  const facts = [
    readiness.name,
    `HEAD ${status.headShortSha ?? 'unavailable'}`,
    status.upstream ? `${status.aheadCount} ahead, ${status.behindCount} behind ${status.upstream}` : 'No upstream configured',
    `${status.worktreeCount} worktree${status.worktreeCount === 1 ? '' : 's'}`,
    status.staleBranch ? null : 'Not stale',
    status.branchCollision ? null : 'No other worktree uses this branch, so parallel edits cannot collide',
    status.verificationCommands.length ? null : 'No verification commands found',
    `Environment: ${status.environment}`,
  ].filter(Boolean).join('. ')

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Tooltip text={facts}>
          <span role="img" tabIndex={0} aria-label={`Branch ${status.branch ?? 'detached'}: ${readiness.name}`} className="inline-flex min-w-0 items-center gap-1.5 rounded font-medium text-text">
            <StatusMark state={readiness.state} label="" />
            <GitBranch size={14} aria-hidden className="shrink-0 text-text-muted" />
            <span className="truncate">{status.branch ?? 'Detached'}</span>
          </span>
        </Tooltip>
        {status.staleBranch && (
          <Tooltip text="Stale: the branch is behind its upstream, detached or has conflicts. Pull or resolve before merging.">
            <span role="img" tabIndex={0} aria-label="Stale branch" className="inline-flex rounded"><StatusMark state="warning" label="" /></span>
          </Tooltip>
        )}
        {status.upstream && (
          <span className="inline-flex items-center gap-2 text-xs text-text-muted">
            <span role="img" aria-label={`${status.aheadCount} ahead`} className="inline-flex items-center"><ArrowUp size={12} aria-hidden />{status.aheadCount}</span>
            <span role="img" aria-label={`${status.behindCount} behind`} className="inline-flex items-center"><ArrowDown size={12} aria-hidden />{status.behindCount}</span>
          </span>
        )}
      </div>

      {changed === 0 ? (
        <p className="text-xs text-text-muted">No changed files</p>
      ) : (
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-text-muted">
            <Tooltip text={changes}>
              <span role="img" tabIndex={0} aria-label={changes} className="flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[#0f1318]">
                {SEGMENTS.map(([key, , color]) => status[key] > 0 && (
                  <span key={key} className={color} style={{ width: `${(status[key] / changed) * 100}%` }} />
                ))}
              </span>
            </Tooltip>
            <span aria-hidden>{changed}</span>
          </div>
          {/* The bar's name already reads these out; the legend is for sight, so colour is never the only cue. */}
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-hidden>
            {SEGMENTS.map(([key, word, color]) => status[key] > 0 && (
              <li key={key} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 shrink-0 rounded-sm ${color}`} />
                <span className="text-text-muted">{word}</span>
                <span className="tabular-nums text-text">{status[key]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {status.conflictCount > 0 && <p className="text-xs text-danger">{status.conflictCount} files have conflicts.</p>}

      {status.branchCollision && (
        <div className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
          <p className="font-semibold text-warning">This branch is open in more than one worktree. Avoid parallel edits until only one uses it.</p>
          {status.branchCollisionDetails.map((entry) => <p key={entry} className="break-all font-mono text-[11px] text-text">{entry}</p>)}
        </div>
      )}

      {status.verificationCommands.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Tooltip text="Verification commands found for this repository">
            <span tabIndex={0} role="img" aria-label="Verification commands" className="rounded text-text-muted"><Terminal size={14} aria-hidden /></span>
          </Tooltip>
          {status.verificationCommands.map((command) => (
            <code key={command} className="rounded border border-border bg-[#0f1318] px-1.5 py-0.5 text-[11px] text-text">{command}</code>
          ))}
        </div>
      )}
    </>
  )
}
