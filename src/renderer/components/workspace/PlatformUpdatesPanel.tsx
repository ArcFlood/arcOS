import { useEffect, useState } from 'react'
import IconButton from '../visual/IconButton'
import { Download, Package, RefreshCw, Search } from '../visual/icons'
import StatusMark, { STATE_NAMES, StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type PlatformUpdateCheck = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['platformUpdatesCheck']>>>>
type PlatformUpdateTarget = PlatformUpdateCheck['targets'][number]

/** arcRelay only finds what is installed; it never compares it with the latest release, so "ok" is never drawn as working. */
const INSTALLED = 'Installed, not compared with the latest version'
// "ok" without installed should not happen; it reads as not checked rather than as working.
const MARKS: Record<PlatformUpdateTarget['status'], StatusState> = { ok: 'unknown', warning: 'warning', error: 'failed', unknown: 'unknown' }

export default function PlatformUpdatesPanel() {
  const [result, setResult] = useState<PlatformUpdateCheck | null>(null)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState({ text: '', failed: false })

  const runCheck = async () => {
    setLoading(true)
    const failed = (error: string): PlatformUpdateCheck => ({ success: false, checkedAt: new Date().toISOString(), policy: 'check-only-manual-approval', targets: [], error })
    try {
      const next = await window.electron.platformUpdatesCheck?.()
      setResult(next ?? failed('Platform update checks are unavailable in this build.'))
    } catch (e) {
      setResult(failed(String(e)))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void runCheck()
  }, [])

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied({ text: `Copied the ${what}`, failed: false })
      window.setTimeout(() => setCopied({ text: '', failed: false }), 1200)
    } catch {
      // Stays until the next copy, so the failure is not missed.
      setCopied({ text: `Could not copy the ${what}`, failed: true })
    }
  }

  return (
    <section className="rounded-xl border border-border bg-[#12161b] p-3">
      <span role="status" className={copied.failed ? 'mb-2 block text-xs text-danger' : 'sr-only'}>{copied.text}</span>
      <div className="flex items-center justify-between gap-3">
        <p className="arcrelay-kicker">Platform Updates</p>
        <IconButton
          icon={RefreshCw}
          label="Check platform updates"
          tooltip={`Check OpenClaw, Fabric, PAI and Claude parity again.${result ? ` Last checked ${new Date(result.checkedAt).toLocaleString()}.` : ''}`}
          disabledReason={loading ? 'Checking' : undefined}
          onClick={() => void runCheck()}
        />
      </div>

      {!result && loading && (
        <p className="mt-2 flex items-center gap-2 text-xs text-text-muted"><StatusMark state="busy" label="" />Checking</p>
      )}

      {result?.error && (
        <p className="mt-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">{result.error}</p>
      )}

      <ul className="mt-2 space-y-1.5">
        {(result?.targets ?? []).map((target) => {
          const ok = target.status === 'ok' && target.installed
          const stateName = ok ? INSTALLED : STATE_NAMES[MARKS[target.status]]
          const facts = [target.version, ok ? target.detail : null, target.localPath].filter(Boolean).join('. ')
          return (
            <li key={target.id} className="rounded-lg border border-border bg-[#0f1318] px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <Tooltip text={facts || target.name}>
                  <span role="img" tabIndex={0} aria-label={`${target.name}: ${stateName}`} className="inline-flex min-w-0 items-center gap-2 rounded text-sm font-medium text-text">
                    {ok ? <Package size={14} aria-hidden className="shrink-0 text-text-muted" /> : <StatusMark state={MARKS[target.status]} label="" />}
                    <span className="truncate">{target.name}</span>
                  </span>
                </Tooltip>
                <div className="flex gap-1">
                  <IconButton icon={Search} label={`Copy the ${target.name} check command`} tooltip={target.manualCheck} onClick={() => void copy(target.manualCheck, 'check command')} />
                  <IconButton icon={Download} label={`Copy the ${target.name} update command`} tooltip={target.manualUpdate} onClick={() => void copy(target.manualUpdate, 'update command')} />
                </div>
              </div>
              <p className={`mt-1 break-words text-xs ${target.status === 'error' ? 'text-danger' : 'text-text-muted'}`}>
                {ok ? INSTALLED : target.detail}
              </p>
            </li>
          )
        })}
      </ul>

      <p className="mt-2 text-xs text-text-muted">Check only: arcRelay never runs update commands.</p>
    </section>
  )
}
