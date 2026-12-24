/**
 * AuditPanel.tsx — Workspace audit viewer and manual trigger, shown inside Dev Tools.
 *
 * Shows the latest audit report, status per check, and allows
 * the user to trigger a manual audit run or open the audit directory.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import IconButton from '../visual/IconButton'
import { FolderOpen } from '../visual/icons'
import StatusMark, { STATE_NAMES, StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type AuditReport = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['auditRead']>>>['report']>
type AuditReportMeta = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['auditList']>>>['reports']>[number]
type AuditStatus = AuditReport['overall']

const MARKS: Record<AuditStatus, StatusState> = { pass: 'working', warn: 'warning', fail: 'failed', skip: 'skipped' }

function age(runAt: string): string {
  const runMs = Date.parse(runAt)
  if (Number.isNaN(runMs)) return 'Age unknown'
  const minutes = Math.max(0, Math.round((Date.now() - runMs) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min old`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} h old` : `${Math.round(hours / 24)} days old`
}

export default function AuditPanel() {
  const [report, setReport] = useState<AuditReport | null>(null)
  const [reports, setReports] = useState<AuditReportMeta[] | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  /** Counts report reads, so only the newest one may change the screen. */
  const lastRead = useRef(0)

  const read = useCallback(async (filePath: string) => {
    const id = ++lastRead.current
    try {
      const result = await window.electron.auditRead?.(filePath)
      if (id !== lastRead.current) return
      if (result?.success && result.report) {
        setReport(result.report)
        setError(null)
        return
      }
      setError(result?.error ?? 'Could not read the audit report.')
    } catch (e) {
      if (id !== lastRead.current) return
      setError(String(e))
    }
    // An old report left on screen would read as the one that failed.
    setReport(null)
  }, [])

  const loadLatest = useCallback(async () => {
    try {
      const listResult = await window.electron.auditList?.(5)
      if (!listResult?.success) {
        setError(listResult?.error ?? 'Audits are unavailable in this build.')
        return
      }
      setReports(listResult.reports ?? [])
      if (listResult.reports?.length) await read(listResult.reports[0].filePath)
    } catch (e) {
      setError(String(e))
    }
  }, [read])

  useEffect(() => {
    void loadLatest()
  }, [loadLatest])

  const handleRunAudit = async () => {
    if (running) return
    setRunning(true)
    setError(null)
    try {
      const result = await window.electron.auditRun?.()
      if (result?.success && result.report) {
        setReport(result.report)
        void loadLatest()
      } else {
        setError(result?.error ?? 'Audit failed')
      }
    } catch (e) {
      setError(String(e))
    } finally {
      // A read still in flight is older than this run, however the run ended.
      lastRead.current++
      setRunning(false)
    }
  }

  return (
    <div className="flex flex-col text-xs text-text">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <h3 className="text-sm font-semibold">Audit</h3>
        {report && <StatusMark state={MARKS[report.overall]} label={`Overall: ${STATE_NAMES[MARKS[report.overall]]}`} />}
        {report && (
          <Tooltip text={`${Number.isNaN(Date.parse(report.runAt)) ? 'Run time not recorded' : `Run at ${new Date(report.runAt).toLocaleString()}`}, took ${report.durationMs} ms`}>
            <span tabIndex={0} className="rounded text-text-muted">{age(report.runAt)}</span>
          </Tooltip>
        )}
        <div className="ml-auto flex gap-1.5">
          <IconButton icon={FolderOpen} label="Open the audit folder" onClick={() => void window.electron.auditOpenDir?.()} />
          <Tooltip text={running ? 'Already running' : 'Run the workspace integrity and chain quality checks now'}>
            <button
              type="button"
              onClick={() => void handleRunAudit()}
              aria-disabled={running || undefined}
              className={`arcrelay-action-primary rounded px-2 py-0.5 text-xs ${running ? 'cursor-not-allowed opacity-50' : ''}`}
            >
              {running ? 'Running…' : 'Run audit'}
            </button>
          </Tooltip>
        </div>
      </div>

      {error && (
        <p role="alert" className="mx-3 mt-2 rounded border border-danger/30 bg-danger/10 px-2 py-1.5 text-danger">{error}</p>
      )}

      {reports && reports.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto border-b border-border px-3 py-2">
          {reports.map((r) => (
            <Tooltip key={r.filePath} text={`Show the report of ${r.date}`}>
              <button
                type="button"
                aria-pressed={report?.date === r.date}
                aria-label={`Report of ${r.date}${r.overall ? `: ${STATE_NAMES[MARKS[r.overall]]}` : ''}`}
                onClick={() => void read(r.filePath)}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 ${
                  report?.date === r.date ? 'border-text-muted bg-[#1c232b]' : 'border-border text-text-muted'
                }`}
              >
                {r.overall && <StatusMark state={MARKS[r.overall]} size={11} label="" />}
                {r.date}
              </button>
            </Tooltip>
          ))}
        </div>
      )}

      <div className="space-y-1.5 px-3 py-2">
        {running && <p className="flex items-center gap-2 text-text-muted"><StatusMark state="busy" label="" />Running checks</p>}
        {!running && reports === null && !error && <p className="flex items-center gap-2 text-text-muted"><StatusMark state="busy" label="" />Loading</p>}
        {!running && !report && reports?.length === 0 && <p className="text-text-muted">No reports yet</p>}
        {!running && report?.checks.map((check) => {
          const problem = check.status === 'warn' || check.status === 'fail'
          const expanded = open === check.name
          return (
            <div key={check.name}>
              <Tooltip text={check.summary}>
                <button
                  aria-label={`${check.name}: ${STATE_NAMES[MARKS[check.status]]}`}
                  aria-expanded={check.details ? expanded : undefined}
                  onClick={() => setOpen(expanded ? null : check.name)}
                  className="inline-flex max-w-full items-center gap-2 rounded font-mono text-[11px]"
                >
                  <StatusMark state={MARKS[check.status]} label="" />
                  <span className="truncate">{check.name}</span>
                </button>
              </Tooltip>
              {problem && <p className={`ml-6 ${check.status === 'fail' ? 'text-danger' : 'text-text-muted'}`}>{check.summary}</p>}
              {check.status !== 'pass' && check.recommendation && <p className="ml-6 text-warning">{check.recommendation}</p>}
              {expanded && check.details && <p className="ml-6 text-text-muted">{check.details}</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
