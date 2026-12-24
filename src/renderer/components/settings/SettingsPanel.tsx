import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { useSettingsStore } from '../../stores/settingsStore'
import { useServiceStore } from '../../stores/serviceStore'
import ApiKeyInput from './ApiKeyInput'
import ModelManager from '../models/ModelManager'
import AnalyticsPanel from '../cost/AnalyticsPanel'
import versionHistory from '../../data/versionHistory.json'
import type { PaiVoiceSection, PermissionPolicy } from '../../stores/types'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import type { WorkspacePanelId } from '../../workspace/types'
import { shortcutKey } from '../../utils/shortcutKey'
import { contrast } from '../../utils/contrast'
import IconButton from '../visual/IconButton'
import { ChartColumn, Cpu, ExternalLink, Info, KeyRound, MessageSquare, Palette, Pencil, Plug, SlidersHorizontal, TriangleAlert, X, type LucideIcon } from '../visual/icons'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type Tab = 'general' | 'response_tuner' | 'appearance' | 'connections' | 'models' | 'analytics' | 'about'

const TAB_LABELS: Array<{ id: Tab; label: string; kicker: string; icon: LucideIcon }> = [
  { id: 'general', label: 'General', kicker: 'Routing and defaults', icon: SlidersHorizontal },
  { id: 'response_tuner', label: 'Response Tuner', kicker: 'arcRelay identity and reply shaping', icon: MessageSquare },
  { id: 'appearance', label: 'Appearance', kicker: 'Theme and typography', icon: Palette },
  { id: 'connections', label: 'Connections', kicker: 'Claude and budget', icon: Plug },
  { id: 'models', label: 'Models', kicker: 'Local runtime inventory', icon: Cpu },
  { id: 'analytics', label: 'Analytics', kicker: 'Spend and usage', icon: ChartColumn },
  { id: 'about', label: 'About', kicker: 'Version and reference', icon: Info },
]

const ROUTING_ABOUT = 'Auto picks a model for each request from its length and content. Cost first leans on the local model and Haiku, Quality first on Sonnet. An active plugin\'s own model comes first. Otherwise, once the daily budget is reached, every mode uses the local model.'

const PERMISSION_TEXT: Record<PermissionPolicy, string> = {
  readonly: 'Read Only blocks arcRelay write-back/export actions.',
  'workspace-only': 'Workspace Only allows managed writes inside arcRelay project, app data, and configured vault roots.',
  ask: 'Ask Each Time prompts before write/execute actions.',
  unrestricted: 'Unrestricted allows user-selected export paths.',
}

const PAI_VOICE_SECTIONS: Array<{ id: PaiVoiceSection; label: string; description: string }> = [
  { id: 'ANSWER', label: 'Answer', description: 'Full direct answer and details.' },
  { id: 'SUMMARY', label: 'Summary', description: 'High-level response overview.' },
  { id: 'ANALYSIS', label: 'Analysis', description: 'Reasoning and evaluation details.' },
  { id: 'ACTIONS', label: 'Actions', description: 'What arcRelay did or recommends doing.' },
  { id: 'RESULTS', label: 'Results', description: 'The concrete output or answer.' },
  { id: 'STATUS', label: 'Status', description: 'Current state after the response.' },
  { id: 'CAPTURE', label: 'Capture', description: 'What should be retained or noted.' },
  { id: 'NEXT', label: 'Next', description: 'Next steps and follow-up guidance.' },
  { id: 'COMPLETED', label: 'Completed', description: 'Completion summary.' },
]

/** Label, keys as shown, and the module shortcut ids they take, so Settings can refuse a shortcut arcRelay already uses. */
const SHORTCUT_ROWS: Array<[string, string, string[]]> = [
  ['New Terminal Session', '⌘K', ['mod+k']],
  ['New Terminal Session', '⌘T', ['mod+t']],
  ['Next page', '⌘E', ['mod+e']],
  ['Settings', '⌘,', ['mod+,']],
  ['Error Log', '⌘⇧L', ['mod+shift+l']],
  ['History', '⌘⇧H', ['mod+shift+h']],
  ['Memory', '⌘⇧M', ['mod+shift+m']],
  ['Export Conversation', '⌘⇧E', ['mod+shift+e']],
  ['Report a Bug', '⌘⇧B', ['mod+shift+b']],
  ['Undo layout change', '⌥⌘Z', ['mod+alt+z']],
  ['Undo and redo typing', '⌘Z ⌘⇧Z', ['mod+z', 'mod+shift+z']],
  ['Cut', '⌘X', ['mod+x']],
  ['Copy', '⌘C', ['mod+c']],
  ['Paste', '⌘V', ['mod+v']],
  ['Select all', '⌘A', ['mod+a']],
  ['Close, hide, minimise or quit', '⌘W ⌘H ⌘M ⌘Q', ['mod+w', 'mod+h', 'mod+m', 'mod+q', 'mod+alt+h']],
  ['Full screen', '⌃⌘F', ['mod+f']],
  ['Zoom', '⌘0 ⌘+ ⌘-', ['mod+0', 'mod+=', 'mod++', 'mod+-', 'mod+shift+=', 'mod+shift++']],
  ['Close current overlay', 'Esc', []],
  ['Send Prompt', 'Enter', []],
  ['New Line', '⇧Enter', ['shift+enter']],
  ['Terminal close: Save', '⌘S', ['mod+s']],
  ['Terminal close: Archive', '⌘↩', ['mod+enter']],
  ['Terminal close: Don’t Save', '⌘⌫', ['mod+backspace']],
  ['Menu navigation', '↑ ↓ ← →', []],
  ['Activate focused button', 'Enter', []],
  ['Arrange a module from its name', 'Enter, then ↑ ↓ ← →', []],
  ['Resize while arranging', '⇧↑ ↓ ← →', ['shift+arrowup', 'shift+arrowdown', 'shift+arrowleft', 'shift+arrowright']],
]
/** Splits '⌘⇧L' or 'Enter, then ↑ ↓' into one key cap per key; 'then' stays a word. */
function KeyCaps({ keys }: { keys: string }) {
  return (
    <span className="flex flex-wrap justify-end gap-1">
      {keys.split(' ').map((group, index) => group === 'then'
        ? <span key={index}>then</span>
        : group.replace(/,$/, '').match(/[⌘⌥⇧⌃]|[^⌘⌥⇧⌃]+/g)!.map((key, part) => (
          <kbd key={`${index}-${part}`} className="min-w-[1.5rem] rounded border border-border border-b-2 bg-surface-elevated px-1.5 py-0.5 text-center text-text">{key}</kbd>
        )))}
    </span>
  )
}

/** Shades every panel can use as its background, as in the default theme, for when the page has no styles. */
const PANEL_BACKGROUNDS: Array<[string, string]> = [['--arcrelay-bg-0', '#0f1114'], ['--arcrelay-bg-1', '#15191e'], ['--arcrelay-bg-2', '#1b2128'], ['--arcrelay-bg-3', '#232a33']]

/** The worst contrast of a colour on the panel backgrounds, when it is below what it needs, else null. */
// shortcut: measures against the theme on screen, not one picked but not yet saved; pass the picked theme's colours when themes move into TypeScript.
function faintRatio(color: string, needs: number): number | null {
  if (!/^#[\da-f]{6}$/i.test(color)) return null
  const styles = getComputedStyle(document.documentElement)
  const ratio = Math.min(...PANEL_BACKGROUNDS.map(([name, fallback]) => contrast(color, styles.getPropertyValue(name).trim() || fallback)))
  return ratio < needs ? ratio : null
}

const TAKEN_SHORTCUTS = new Map(SHORTCUT_ROWS.flatMap(([label, , ids]) => ids.map((id) => [id, label] as const)))

const SHORTCUT_ASSIGNABLE_PANELS = WORKSPACE_PANELS.filter((panel) => panel.id !== 'chat')

function shortcutFromKeyboardEvent(event: ReactKeyboardEvent<HTMLInputElement>): string | null {
  const key = shortcutKey(event)
  if (['meta', 'control', 'shift', 'alt', 'escape', 'tab'].includes(key)) return null
  if (!(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)) return null
  const parts = [
    event.metaKey || event.ctrlKey ? 'mod' : null,
    event.altKey ? 'alt' : null,
    event.shiftKey ? 'shift' : null,
    key,
  ].filter(Boolean)
  return parts.join('+')
}

function shortcutLabel(shortcut?: string): string {
  if (!shortcut || shortcut === 'none') return 'None'
  return shortcut
    .split('+')
    .map((part) => {
      if (part === 'mod') return '⌘'
      if (part === 'alt') return '⌥'
      if (part === 'shift') return '⇧'
      if (part === 'enter') return '↩'
      if (part === 'backspace') return '⌫'
      if (part === 'delete') return '⌦'
      if (part === 'arrowup') return '↑'
      if (part === 'arrowdown') return '↓'
      if (part === 'arrowleft') return '←'
      if (part === 'arrowright') return '→'
      return part.toUpperCase()
    })
    .join('')
}

/** `covered` is true while another overlay is open over Settings, so its Escape is left to that overlay. */
export default function SettingsPanel({ covered = false }: { covered?: boolean }) {
  const { settings, updateSettings, closeSettingsPanel, resetToDefaults } = useSettingsStore()
  const availableModels = useServiceStore((s) => s.availableOllamaModels)
  const fetchOllamaModels = useServiceStore((s) => s.fetchOllamaModels)
  const fetchOllamaModelDetails = useServiceStore((s) => s.fetchOllamaModelDetails)
  const [local, setLocal] = useState({ ...settings })
  const [activeTab, setActiveTab] = useState<Tab>('general')
  const [shortcutRefusal, setShortcutRefusal] = useState('')
  const [escapeWarned, setEscapeWarned] = useState(false)
  /** undefined while arcRelay asks, null when it could not tell */
  const [voiceStatus, setVoiceStatus] = useState<{
    healthy: boolean
    port: number
    apiKeyConfigured?: boolean
    defaultVoiceId?: string
    modelId?: string
    error?: string
  } | null | undefined>(undefined)
  const dirty = JSON.stringify(local) !== JSON.stringify(settings)

  useEffect(() => {
    setLocal({ ...settings })
  }, [settings])

  useEffect(() => {
    if (!dirty) setEscapeWarned(false)
  }, [dirty])

  // Unsaved edits survive one Escape. On document and bubbling, so an open tooltip (window, capturing) and a shortcut
  // field take Escape first, and the Escape that closes Settings (window, bubbling) comes after this.
  useEffect(() => {
    if (!dirty || escapeWarned || covered) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setEscapeWarned(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [dirty, escapeWarned, covered])

  useEffect(() => {
    if (activeTab !== 'models') return
    fetchOllamaModels().catch(() => {})
    fetchOllamaModelDetails().catch(() => {})
  }, [activeTab, fetchOllamaModels, fetchOllamaModelDetails])

  useEffect(() => {
    if (activeTab !== 'connections') return
    setVoiceStatus(undefined)
    window.electron.voiceStatus()
      .then((status) => setVoiceStatus(status))
      .catch(() => setVoiceStatus(null))
  }, [activeTab])

  const save = () => {
    updateSettings(local)
  }

  const revert = () => {
    setLocal({ ...settings })
  }

  const toggleVoiceSection = (section: PaiVoiceSection) => {
    setLocal((current) => {
      const selected = new Set(current.voiceReadSections)
      if (selected.has(section)) {
        selected.delete(section)
      } else {
        selected.add(section)
      }
      return {
        ...current,
        voiceReadSections: PAI_VOICE_SECTIONS
          .map((entry) => entry.id)
          .filter((entry) => selected.has(entry)),
      }
    })
  }

  const assignModuleShortcut = (panelId: WorkspacePanelId, shortcut: string) => {
    setLocal((current) => {
      const moduleShortcuts = { ...current.moduleShortcuts }
      for (const key of Object.keys(moduleShortcuts) as WorkspacePanelId[]) {
        if (key !== panelId && shortcut !== 'none' && moduleShortcuts[key] === shortcut) {
          delete moduleShortcuts[key]
        }
      }
      if (shortcut === 'none') {
        delete moduleShortcuts[panelId]
      } else {
        moduleShortcuts[panelId] = shortcut
      }
      return { ...current, moduleShortcuts }
    })
  }

  const captureModuleShortcut = (panelId: WorkspacePanelId, event: ReactKeyboardEvent<HTMLInputElement>) => {
    // Tab and Shift+Tab move focus as usual, so the field is no keyboard trap.
    if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    // Escape leaves the field and keeps its shortcut. Stopped here, so it neither closes Settings nor spends the unsaved-edit warning.
    if (event.key === 'Escape') {
      event.currentTarget.blur()
      return
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      assignModuleShortcut(panelId, 'none')
      setShortcutRefusal('')
      return
    }
    const shortcut = shortcutFromKeyboardEvent(event)
    if (!shortcut) return
    const takenBy = TAKEN_SHORTCUTS.get(shortcut)
    setShortcutRefusal(takenBy ? `${shortcutLabel(shortcut)} is already used by ${takenBy}` : '')
    if (!takenBy) assignModuleShortcut(panelId, shortcut)
  }

  const resetAll = () => {
    if (window.confirm('Reset every setting to its default? Your theme, routing, budgets and shortcuts go back to the defaults. Saved API keys are kept.')) resetToDefaults()
  }

  const dialogRef = useRef<HTMLDivElement>(null)

  // Focus the first tab on open, and give focus back to what opened Settings when it closes.
  useEffect(() => {
    const opener = document.activeElement
    dialogRef.current?.querySelector<HTMLElement>('nav button')?.focus()
    return () => { if (opener instanceof HTMLElement) opener.focus() }
  }, [])

  /** Keeps Tab inside Settings: from the last control to the first, and back. */
  const trapTab = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // While another overlay covers Settings, Tab must be free to reach it.
    if (event.key !== 'Tab' || covered) return
    const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
    )]
    const edge = event.shiftKey ? focusable[0] : focusable[focusable.length - 1]
    if (event.target !== edge) return
    event.preventDefault()
    ;(event.shiftKey ? focusable[focusable.length - 1] : focusable[0])?.focus()
  }

  const activeLabel = TAB_LABELS.find((tab) => tab.id === activeTab)?.label
  const voiceReady = Boolean(voiceStatus?.apiKeyConfigured && voiceStatus.defaultVoiceId)

  return (
    <MotionConfig reducedMotion="user">
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center"
      >
        <div className="absolute inset-0 bg-black/55" onClick={closeSettingsPanel} />
        <motion.div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-title"
          onKeyDown={trapTab}
          initial={{ scale: 0.98, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.98, opacity: 0 }}
          className="relative flex h-[680px] max-h-[90vh] w-[920px] max-w-[94vw] overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
        >
          <aside className="flex w-[200px] shrink-0 flex-col border-r border-border bg-[#11161b]">
            <h2 id="settings-title" className="border-b border-border px-5 py-4 text-base font-semibold text-text">Settings</h2>

            <nav className="flex-1 overflow-y-auto px-3 py-3">
              <div className="space-y-1">
                {TAB_LABELS.map(({ id, label, kicker, icon: Icon }) => (
                  <Tooltip key={id} text={kicker}>
                    <button
                      type="button"
                      onClick={() => setActiveTab(id)}
                      aria-current={activeTab === id ? 'page' : undefined}
                      className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors ${
                        activeTab === id
                          ? 'border-[#93a5b8]/35 bg-[#1b2128] text-text'
                          : 'border-transparent text-text-muted hover:border-border hover:bg-[#171c22] hover:text-text'
                      }`}
                    >
                      <Icon size={16} aria-hidden className="shrink-0" />
                      {label}
                    </button>
                  </Tooltip>
                ))}
              </div>
            </nav>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
              <h3 className="text-sm font-semibold text-text">{activeLabel}</h3>
              <IconButton icon={X} label="Close settings" tooltip="Close settings. Unsaved changes are lost." onClick={closeSettingsPanel} />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              {activeTab === 'general' && (
                <div className="space-y-6">
                  <Section title="Routing Policy" about={ROUTING_ABOUT}>
                    <div className="arcrelay-fit-grid gap-4 [--fit:14rem]">
                      <Field label="Mode" tip="Which model answers. Auto chooses for each request.">
                        <select
                          value={local.routingMode}
                          onChange={(e) => setLocal((s) => ({ ...s, routingMode: e.target.value as typeof s.routingMode }))}
                          className="input-base w-full"
                        >
                          <option value="ollama">Always Local (Ollama)</option>
                          <option value="auto">Auto</option>
                          <option value="haiku">Always Haiku</option>
                          <option value="arc-sonnet">Always Sonnet</option>
                          <option value="arc-opus">Always Opus</option>
                        </select>
                      </Field>
                      {local.routingMode === 'auto' && (
                        <Field label="Routing style" tip="How Auto weighs cost against quality">
                          <select
                            value={local.routingAggressiveness}
                            onChange={(e) => setLocal((s) => ({ ...s, routingAggressiveness: e.target.value as typeof s.routingAggressiveness }))}
                            className="input-base w-full"
                          >
                            <option value="cost-first">Cost first</option>
                            <option value="balanced">Balanced</option>
                            <option value="quality-first">Quality first</option>
                          </select>
                        </Field>
                      )}
                    </div>
                  </Section>

                  <Section title="Keyboard Shortcuts">
                    <div className="arcrelay-fit-grid gap-2 text-xs [--fit:14rem]">
                      {SHORTCUT_ROWS.map(([label, shortcut]) => (
                        <div key={`${label} ${shortcut}`} className="flex items-center justify-between gap-4 rounded-lg border border-border bg-[#0f1318] px-3 py-2">
                          <span>{label}</span>
                          <KeyCaps keys={shortcut} />
                        </div>
                      ))}
                    </div>
                  </Section>

                  <Section title="Module Shortcuts" about="Terminal uses ⌘T because more than one Terminal can be open at once.">
                    <p className="mb-3 text-xs text-text-muted">Click a field and press the keys. Backspace clears.</p>
                    <div className="arcrelay-fit-grid gap-3 [--fit:14rem]">
                      {SHORTCUT_ASSIGNABLE_PANELS.map((panel) => (
                        <Field key={panel.id} label={panel.title} tip="Press a shortcut with ⌘, ⌥ or ⇧. Backspace or Delete clears it. Escape leaves the field.">
                          <input
                            value={shortcutLabel(local.moduleShortcuts[panel.id])}
                            onKeyDown={(event) => captureModuleShortcut(panel.id, event)}
                            onChange={() => {}}
                            readOnly
                            className="input-base w-full cursor-pointer"
                            aria-label={`${panel.title} module shortcut`}
                          />
                        </Field>
                      ))}
                    </div>
                    <p role="status" className="mt-2 text-xs text-warning empty:hidden">{shortcutRefusal}</p>
                  </Section>

                  <Section title="Permission Policy" about={Object.values(PERMISSION_TEXT).join(' ')}>
                    <Field label="Current Mode" tip="What arcRelay may write or run without asking">
                      <select
                        value={local.permissionPolicy}
                        onChange={(e) => setLocal((s) => ({ ...s, permissionPolicy: e.target.value as PermissionPolicy }))}
                        className="input-base w-full"
                      >
                        <option value="readonly">Read Only</option>
                        <option value="workspace-only">Workspace Only</option>
                        <option value="ask">Ask Each Time</option>
                        <option value="unrestricted">Unrestricted</option>
                      </select>
                    </Field>
                    <p className="mt-2 text-xs leading-5 text-text-muted">{PERMISSION_TEXT[local.permissionPolicy]}</p>
                  </Section>
                </div>
              )}

              {activeTab === 'appearance' && (
                <div className="space-y-6">
                  <Section>
                    <div className="arcrelay-fit-grid gap-4 [--fit:14rem]">
                      <Field label="Theme" tip="Colours for the whole app">
                        <select
                          value={local.appearanceTheme}
                          onChange={(e) => setLocal((s) => ({ ...s, appearanceTheme: e.target.value as typeof s.appearanceTheme }))}
                          className="input-base w-full"
                        >
                          <option value="default">Default</option>
                          <option value="star-wars">Star Wars</option>
                          <option value="lord-of-the-rings">Lord of the Rings</option>
                          <option value="matrix">Matrix</option>
                          <option value="deep-sea">Deep Sea</option>
                          <option value="solar-forge">Solar Forge</option>
                          <option value="paper-trail">Paper Trail</option>
                          <option value="arctic-glass">Arctic Glass</option>
                        </select>
                      </Field>
                      <Field label="Typeface" tip="Font for the whole app">
                        <select
                          value={local.appearanceFont}
                          onChange={(e) => setLocal((s) => ({ ...s, appearanceFont: e.target.value }))}
                          className="input-base w-full"
                          style={{ fontFamily: local.appearanceFont }}
                        >
                          {['IBM Plex Sans', 'Arial', 'Menlo', 'Futura', 'Papyrus'].map((font) => (
                            <option key={font} value={font}>{font}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  </Section>

                  <Section title="Color Controls">
                    <div className="arcrelay-fit-grid gap-4 [--fit:10rem]">
                      <ColorField
                        label="Text Color"
                        value={local.appearanceTextColor}
                        needs={4.5}
                        onChange={(value) => setLocal((s) => ({ ...s, appearanceTextColor: value }))}
                      />
                      <ColorField
                        label="Accent Color"
                        value={local.appearanceAccentColor}
                        needs={3}
                        onChange={(value) => setLocal((s) => ({ ...s, appearanceAccentColor: value }))}
                      />
                      <ColorField
                        label="Secondary Accent"
                        value={local.appearanceAccentSecondaryColor}
                        needs={3}
                        onChange={(value) => setLocal((s) => ({ ...s, appearanceAccentSecondaryColor: value }))}
                      />
                    </div>
                  </Section>
                </div>
              )}

              {activeTab === 'response_tuner' && (
                <div className="space-y-6">
                  <Section about="Response Tuner sits at the arcRelay layer. It shapes how arcRelay presents and formats responses without replacing PAI CORE, OpenClaw rules, or Fabric patterns.">
                    <Field label="arcRelay Identity" tip="How arcRelay names and describes itself">
                      <textarea
                        value={local.responseTunerIdentity}
                        onChange={(e) => setLocal((s) => ({ ...s, responseTunerIdentity: e.target.value }))}
                        className="input-base min-h-[110px] w-full resize-y"
                        placeholder="Describe how arcRelay should identify itself at the app layer."
                      />
                    </Field>
                  </Section>

                  <Section>
                    <Field label="Response Style" tip="Tone and length of replies">
                      <textarea
                        value={local.responseTunerStyle}
                        onChange={(e) => setLocal((s) => ({ ...s, responseTunerStyle: e.target.value }))}
                        className="input-base min-h-[110px] w-full resize-y"
                        placeholder="Describe tone, density, and response behavior."
                      />
                    </Field>
                  </Section>

                  <Section>
                    <Field label="Additional arcRelay Instructions" tip="Added to every reply arcRelay composes">
                      <textarea
                        value={local.responseTunerInstructions}
                        onChange={(e) => setLocal((s) => ({ ...s, responseTunerInstructions: e.target.value }))}
                        className="input-base min-h-[140px] w-full resize-y"
                        placeholder="Optional arcRelay-specific instructions that should apply at the response-composition layer."
                      />
                    </Field>
                  </Section>
                </div>
              )}

              {activeTab === 'connections' && (
                <div className="space-y-6">
                  <Section title="Claude">
                    <ApiKeyInput />
                    <Tooltip text="Opens console.anthropic.com in your browser">
                      <button
                        type="button"
                        onClick={() => window.electron.openExternal('https://console.anthropic.com/settings/keys')}
                        className="mt-3 inline-flex items-center gap-1.5 text-xs text-accent underline hover:opacity-80"
                      >
                        Open Anthropic key page
                        <ExternalLink size={12} aria-hidden />
                      </button>
                    </Tooltip>
                  </Section>

                  <Section title="ElevenLabs">
                    <div className="space-y-1.5 rounded-lg border border-border bg-[#0f1318] px-4 py-3 text-xs leading-5 text-text-muted">
                      <VoiceRow name="arcRelay Playback">
                        <StatusMark state={voiceStatus ? (voiceReady ? 'working' : 'setup') : 'unknown'} label={voiceStatus ? (voiceReady ? 'Ready' : 'Not ready') : undefined} />
                      </VoiceRow>
                      <VoiceRow name="Legacy Voice Server">
                        {voiceStatus?.healthy
                          ? <><StatusMark state="working" label="Connected" /><span className="text-text">port {voiceStatus.port}</span></>
                          : <StatusMark state={voiceStatus ? 'off' : 'unknown'} label={voiceStatus ? 'Not running, not required' : undefined} />}
                      </VoiceRow>
                      <VoiceRow name="API Key">
                        {voiceStatus?.apiKeyConfigured
                          ? <KeyRound size={14} role="img" aria-label="Saved, not tested" />
                          : <StatusMark state={voiceStatus ? 'setup' : 'unknown'} label={voiceStatus ? 'Missing' : undefined} />}
                      </VoiceRow>
                      <VoiceRow name="Default Voice ID">
                        <span className="max-w-[260px] truncate text-text">{voiceStatus?.defaultVoiceId ?? (voiceStatus ? 'Not reported' : '')}</span>
                      </VoiceRow>
                      <VoiceRow name="Model">
                        <span className="max-w-[260px] truncate text-text">{voiceStatus?.modelId ?? (voiceStatus ? 'Not reported' : '')}</span>
                      </VoiceRow>
                      {voiceStatus === null && (
                        <p className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-danger">Could not read the voice status.</p>
                      )}
                      {voiceStatus?.error && (
                        <p className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-danger">{voiceStatus.error}</p>
                      )}
                      <Tooltip text="Opens elevenlabs.io in your browser">
                        <button
                          type="button"
                          onClick={() => window.electron.openExternal('https://elevenlabs.io/app/settings/api-keys')}
                          className="inline-flex items-center gap-1.5 text-accent underline hover:opacity-80"
                        >
                          Open ElevenLabs
                          <ExternalLink size={12} aria-hidden />
                        </button>
                      </Tooltip>
                    </div>

                    <div className="mt-4 rounded-lg border border-border bg-[#0f1318] px-4 py-3">
                      <SectionTitle title="Read Aloud Sections" about="Choose which PAI response sections ElevenLabs reads after the response is visible in Terminal." />
                      <div className="arcrelay-fit-grid gap-2 [--fit:11rem]">
                        {PAI_VOICE_SECTIONS.map((section) => (
                          <label
                            key={section.id}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold text-text transition-colors ${
                              local.voiceReadSections.includes(section.id)
                                ? 'border-success/40 bg-success/10'
                                : 'border-border bg-[#12161b] hover:border-[#8fa1b3]/35'
                            }`}
                          >
                            <Tooltip text={section.description}>
                              <input
                                type="checkbox"
                                checked={local.voiceReadSections.includes(section.id)}
                                onChange={() => toggleVoiceSection(section.id)}
                                className="h-4 w-4 accent-[var(--accent)]"
                              />
                            </Tooltip>
                            {section.label}
                          </label>
                        ))}
                      </div>
                      {local.voiceReadSections.length === 0 && (
                        <p className="mt-3 text-[11px] leading-5 text-text-muted">
                          If every box is unchecked, arcRelay falls back to Results + Next.
                        </p>
                      )}
                    </div>
                  </Section>

                  <Section title="Budget Policy" about="arcRelay uses these limits to bias routing and to raise warnings inside Analytics when tracked spend approaches or exceeds your configured thresholds.">
                    <div className="arcrelay-fit-grid gap-4 [--fit:10rem]">
                      <Field label="Daily Limit ($)" tip="At this spend in a day, every request goes to the local model">
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={local.dailyBudgetLimit}
                          onChange={(e) => setLocal((s) => ({ ...s, dailyBudgetLimit: Number.parseFloat(e.target.value || '0') }))}
                          className="input-base w-full"
                        />
                      </Field>
                      <Field label="Monthly Limit ($)" tip="The monthly budget Analytics measures against">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={local.monthlyBudgetLimit}
                          onChange={(e) => setLocal((s) => ({ ...s, monthlyBudgetLimit: Number.parseFloat(e.target.value || '0') }))}
                          className="input-base w-full"
                        />
                      </Field>
                      <Field label="Monthly Warning Threshold ($)" tip="Analytics warns once monthly spend passes this">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={local.budgetWarnLimit}
                          onChange={(e) => setLocal((s) => ({ ...s, budgetWarnLimit: Number.parseFloat(e.target.value || '0') }))}
                          className="input-base w-full"
                        />
                      </Field>
                    </div>
                    <p className="mt-3 text-xs leading-5 text-text-muted">These limits are local arcRelay policy. They do not get sent to Claude.</p>
                  </Section>
                </div>
              )}

              {activeTab === 'models' && (
                <div className="space-y-6">
                  <Section>
                    <Field label="Active Ollama Model" tip="The local model arcRelay uses">
                      <select
                        value={availableModels.includes(local.ollamaModel) ? local.ollamaModel : ''}
                        onChange={(e) => setLocal((s) => ({ ...s, ollamaModel: e.target.value }))}
                        className="input-base w-full"
                        disabled={availableModels.length === 0}
                      >
                        {availableModels.length === 0 ? (
                          <option value="">No installed models detected</option>
                        ) : (
                          availableModels.map((model) => (
                            <option key={model} value={model}>{model}</option>
                          ))
                        )}
                      </select>
                    </Field>
                  </Section>
                  <ModelManager />
                </div>
              )}

              {activeTab === 'analytics' && (
                <div className="space-y-4">
                  <SectionTitle about="Analytics is driven by local conversation-store and spending-store data. If values are unexpectedly zero, the issue is in local hydration or event recording, not in the settings UI itself." />
                  <AnalyticsPanel />
                </div>
              )}

              {activeTab === 'about' && (
                <div className="space-y-4 text-sm text-text-muted">
                  <SectionTitle
                    title={`arcRelay v${versionHistory.currentVersion}`}
                    about="arcRelay is the desktop control surface for PAI: the place where services, orchestration, memory, and live task sessions stay visible together."
                  />
                  <div className="space-y-2">
                    <p className="font-medium text-text-muted uppercase tracking-wider text-xs">Version History</p>
                    <div className="space-y-2">
                      {versionHistory.entries.map((entry) => (
                        <div key={entry.version} className="rounded-lg border border-border bg-[#12161b] px-4 py-3 text-xs leading-5">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="font-semibold text-text">v{entry.version} · {entry.title}</p>
                              <p className="mt-1 text-[11px] uppercase tracking-wider text-text-muted">{entry.date}</p>
                            </div>
                            <span className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-wider ${
                              entry.status === 'current'
                                ? 'bg-success/10 text-success'
                                : entry.status === 'major'
                                  ? 'bg-accent/10 text-accent'
                                  : 'bg-surface-elevated text-text-muted'
                            }`}>
                              {entry.status}
                            </span>
                          </div>
                          <ul className="mt-3 space-y-1.5 text-text-muted">
                            {entry.highlights.map((highlight) => (
                              <li key={highlight}>• {highlight}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="pt-2">
                    <Tooltip text="Puts every setting back to its default, after you confirm">
                      <button type="button" onClick={resetAll} className="btn-danger text-xs">Reset all settings</button>
                    </Tooltip>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
              <Tooltip text="Discards unsaved changes">
                <button type="button" onClick={revert} className="btn-ghost">Cancel</button>
              </Tooltip>
              <div className="flex min-w-0 items-center gap-3">
                {escapeWarned && (
                  <p role="alert" className="flex items-center gap-1.5 text-xs text-warning">
                    <TriangleAlert size={14} aria-hidden className="shrink-0" />
                    Unsaved changes. Escape again discards them.
                  </p>
                )}
                {dirty && !escapeWarned && (
                  <span className="flex items-center gap-1.5 text-xs text-warning">
                    <Pencil size={12} aria-hidden />
                    Unsaved
                  </span>
                )}
                <Tooltip text="Saves and applies every change">
                  <button type="button" onClick={save} className="btn-primary">Save Changes</button>
                </Tooltip>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
    </MotionConfig>
  )
}

/** A section's heading, with one info button that holds its explanation. */
function SectionTitle({ title, about }: { title?: string; about?: string }) {
  if (!title && !about) return null
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      {title ? <p className="arcrelay-kicker">{title}</p> : <span />}
      {about && <IconButton icon={Info} label={`About ${title ?? 'this section'}`} tooltip={about} />}
    </div>
  )
}

function Section({ title, about, children }: { title?: string; about?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-[#12161b] px-4 py-4">
      <SectionTitle title={title} about={about} />
      {children}
    </section>
  )
}

function Field({ label, tip, children }: {
  label: string
  /** The control's tooltip */
  tip: string
  children: ReactElement
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-text-muted">{label}</span>
      <Tooltip text={tip}>{children}</Tooltip>
    </label>
  )
}

function VoiceRow({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{name}</span>
      <span className="flex min-w-0 items-center gap-2">{children}</span>
    </div>
  )
}

function ColorField({
  label,
  value,
  needs,
  onChange,
}: {
  label: string
  value: string
  /** Contrast it needs on the panel backgrounds: 4.5 for text, 3 for marks and accents */
  needs: number
  onChange: (value: string) => void
}) {
  const faint = faintRatio(value, needs)
  return (
    <div className="space-y-1.5">
      <span className="text-xs text-text-muted">{label}</span>
      <div className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-surface-elevated px-2 py-1.5">
        <Tooltip text={`Pick the ${label.toLowerCase()}`}>
          <input
            type="color"
            aria-label={`${label} swatch`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-7 w-7 shrink-0 cursor-pointer overflow-hidden rounded-full border border-border bg-transparent p-0"
          />
        </Tooltip>
        <Tooltip text="Hex value, such as #e6edf5">
          <input
            type="text"
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="min-w-0 flex-1 border-0 bg-transparent px-0 py-0 font-mono text-sm text-text"
          />
        </Tooltip>
      </div>
      {faint !== null && (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-warning">
          <TriangleAlert size={14} aria-hidden className="mt-0.5 shrink-0" />
          Too faint to read: {faint.toFixed(1)}:1, needs {needs}:1
        </p>
      )}
    </div>
  )
}
