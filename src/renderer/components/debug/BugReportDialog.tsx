/**
 * BugReportDialog.tsx — Lightweight bug report submission dialog.
 *
 * Collects a title and description from the user, then calls
 * window.electron.bugReportSubmit() which assembles environment metadata,
 * recent errors and service health, saves the report on this computer, and posts it with the gh CLI when it can.
 *
 * Never includes conversation content or API keys.
 */

import { useEffect, useRef, useState } from 'react'
import IconButton from '../visual/IconButton'
import { X } from '../visual/icons'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

interface Props {
  open: boolean
  onClose: () => void
}

type SubmitState = 'idle' | 'submitting' | 'success' | 'error'
type Saved = Awaited<ReturnType<Window['electron']['bugReportSubmit']>>

export default function BugReportDialog({ open, onClose }: Props) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [submitState, setSubmitState] = useState<SubmitState>('idle')
  const [resultMessage, setResultMessage] = useState('')
  const [saved, setSaved] = useState<Saved | null>(null)
  const resultRef = useRef<HTMLHeadingElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  // Escape closes only when nothing typed would be lost. With unsent text it keeps the dialog open: Cancel discards.
  const escapeCloses = Boolean(saved) || (submitState !== 'submitting' && !title.trim() && !description.trim())

  const handleSubmit = async () => {
    if (!title.trim() || submitState === 'submitting') return
    setSubmitState('submitting')
    try {
      const result = await window.electron.bugReportSubmit({ title: title.trim(), description: description.trim() })
      if (result.success) {
        setSaved(result)
        setSubmitState('success')
      } else {
        setResultMessage(result.error ?? 'The report could not be saved.')
        setSubmitState('error')
      }
    } catch (e) {
      setResultMessage(String(e))
      setSubmitState('error')
    }
  }

  const handleClose = () => {
    setTitle('')
    setDescription('')
    setSubmitState('idle')
    setResultMessage('')
    setSaved(null)
    onClose()
  }

  // A modal dialog takes focus when it opens, so the keyboard starts inside it.
  useEffect(() => {
    if (open) titleRef.current?.focus()
  }, [open])

  // The footer with Send goes once the report is saved, so focus moves to the result and it is read out.
  useEffect(() => {
    if (saved) resultRef.current?.focus()
  }, [saved])

  // On document and bubbling, so an open tooltip (window, capturing) takes Escape first, and nothing behind gets it.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (escapeCloses) handleClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="bug-report-heading" className="relative flex flex-col bg-[#111318] border border-slate-700/60 rounded-xl shadow-2xl w-[540px] max-w-[95vw]">

        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-700/50 shrink-0">
          <h2 id="bug-report-heading" className="text-base font-semibold text-slate-100">Report a Bug</h2>
          <IconButton icon={X} label="Close" onClick={handleClose} className="ml-auto" />
        </div>

        {/* Body */}
        <div className="flex flex-col gap-4 px-4 py-4">

          {saved ? (
            <div className="flex flex-col gap-3">
              {/* The report is always saved on this computer first. Only a GitHub issue link means it was sent. */}
              <h3 ref={resultRef} tabIndex={-1} className="flex items-center gap-2 text-sm font-medium text-text">
                <StatusMark state={saved.error && !saved.issueUrl ? 'warning' : 'working'} label="" />
                {saved.issueUrl ? 'Posted to GitHub' : 'Saved on this computer'}
              </h3>
              <div className="text-slate-400 text-xs break-all bg-slate-800 rounded px-3 py-2 border border-slate-600">
                {saved.issueUrl ?? saved.filePath ?? 'The file path was not reported.'}
              </div>
              {!saved.issueUrl && saved.error && (
                <p className="text-xs text-warning break-all">Not posted to GitHub: {saved.error}</p>
              )}
              <p className="text-xs text-text-muted">
                Environment metadata and recent error logs were included. No conversation content or API keys were attached.
              </p>
            </div>
          ) : (
            <>
              <div className="text-xs text-slate-400">
                Automatically attaches environment info and recent error logs.
                <span className="text-text-muted"> No conversation content or API keys are included.</span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-300" htmlFor="bug-report-title">Title *</label>
                <input
                  ref={titleRef}
                  id="bug-report-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Brief description of the issue…"
                  disabled={submitState === 'submitting'}
                  className="bg-slate-800 border border-slate-600 rounded px-3 py-2 text-sm text-slate-200 placeholder:text-text-muted focus:outline-none focus:border-accent disabled:opacity-60"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-300" htmlFor="bug-report-details">Details <span className="text-text-muted">(optional)</span></label>
                <textarea
                  id="bug-report-details"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Steps to reproduce, what you expected, what actually happened…"
                  disabled={submitState === 'submitting'}
                  rows={5}
                  className="bg-slate-800 border border-slate-600 rounded px-3 py-2 text-sm text-slate-200 placeholder:text-text-muted focus:outline-none focus:border-accent resize-none disabled:opacity-60"
                />
              </div>

              {submitState === 'error' && (
                <div role="alert" className="text-red-400 text-xs bg-red-950/30 border border-red-800/40 rounded px-3 py-2">
                  {resultMessage}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!saved && (
          <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-700/40 shrink-0">
            <Tooltip text="Close without sending">
              <button
                onClick={handleClose}
                className="px-4 py-1.5 text-sm rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 transition-colors"
                disabled={submitState === 'submitting'}
              >
                Cancel
              </button>
            </Tooltip>
            <Tooltip text={title.trim() ? 'Saves the report on this computer, then posts it to GitHub if the gh command can' : 'Add a title first'}>
              <button
                onClick={handleSubmit}
                aria-disabled={!title.trim() || submitState === 'submitting' || undefined}
                className="px-4 py-1.5 text-sm rounded arcrelay-action-primary transition-colors aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
              >
                {submitState === 'submitting' ? 'Sending…' : 'Send report'}
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    </div>
  )
}
