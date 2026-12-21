import { useState } from 'react'
import { useSettingsStore } from '../../stores/settingsStore'
import { useServiceViews } from '../../stores/serviceStore'
import IconButton from '../visual/IconButton'
import { Eye, EyeOff, KeyRound } from '../visual/icons'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

/**
 * Write-only API key input.
 * The raw key is sent directly to the main process for DB storage via IPC.
 * It is NEVER stored in renderer state or Zustand — only existence (hasApiKey: boolean) is known.
 */
export default function ApiKeyInput() {
  const hasApiKey = useSettingsStore((s) => s.hasApiKey)
  const setApiKey = useSettingsStore((s) => s.setApiKey)
  const claude = useServiceViews().find((view) => view.id === 'claude')

  const [draft, setDraft] = useState('')
  const [visible, setVisible] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  const handleSave = async () => {
    if (!draft.trim()) return
    setStatus('saving')
    const ok = await setApiKey(draft.trim())
    setStatus(ok ? 'saved' : 'error')
    if (ok) setDraft('')
    setTimeout(() => setStatus('idle'), 2500)
  }

  const handleClear = async () => {
    if (!window.confirm('Clear the saved Claude API key? Claude stops answering until you save a key again.')) return
    setStatus('saving')
    const ok = await setApiKey('')
    setStatus(ok ? 'saved' : 'error')
    setTimeout(() => setStatus('idle'), 1500)
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-text-muted uppercase tracking-wider">Claude API Key</p>
      {/* Write-only input for setting a new key */}
      <div className="relative">
        <Tooltip text="Paste a key and press Enter or Save Key. ARCOS never shows a saved key.">
          <input
            type={visible ? 'text' : 'password'}
            aria-label="Claude API Key"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
            placeholder={hasApiKey ? 'Enter new key to replace…' : 'sk-ant-api03-…'}
            className="input-base w-full pr-10"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </Tooltip>
        <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
          <IconButton icon={visible ? EyeOff : Eye} label={visible ? 'Hide key' : 'Show key'} onClick={() => setVisible((v) => !v)} />
        </span>
      </div>

      <div className="flex items-center gap-2 text-xs text-text-muted">
        {claude?.state === 'key-saved'
          ? <KeyRound size={14} aria-hidden className="shrink-0" />
          : claude && <StatusMark state={claude.state} label="" />}
        <span>{claude?.detail}</span>
        {hasApiKey && (
          <Tooltip text="Deletes the saved key, after you confirm">
            <button type="button" onClick={handleClear} className="ml-auto text-text-muted hover:text-danger text-xs transition-colors">
              Clear
            </button>
          </Tooltip>
        )}
      </div>

      <Tooltip text="Saves the key on this computer">
        <button
          type="button"
          onClick={handleSave}
          disabled={!draft.trim() || status === 'saving'}
          className="btn-primary text-xs w-full disabled:opacity-40"
        >
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved!' : status === 'error' ? 'Error — try again' : 'Save Key'}
        </button>
      </Tooltip>

      <p className="text-[11px] text-text-muted">
        Key is stored securely in the app — never sent to any server other than Anthropic.
      </p>
    </div>
  )
}
