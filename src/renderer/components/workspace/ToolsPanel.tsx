import { useEffect, useMemo, useState } from 'react'
import { usePluginStore } from '../../stores/pluginStore'
import { useToolExecutionStore } from '../../stores/toolExecutionStore'
import { patternDescription, patternLabel } from '../../services/fabricService'
import { useConversationStore } from '../../stores/conversationStore'
import { useServiceStore, useServiceViews } from '../../stores/serviceStore'
import IconButton from '../visual/IconButton'
import { Check, FolderOpen, Info, MessageSquare, RefreshCw, Square, Upload } from '../visual/icons'
import StatusMark, { STATE_NAMES } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

const CONTEXT_MESSAGES = 6

export default function ToolsPanel() {
  const plugins = usePluginStore((s) => s.plugins)
  const activePlugin = usePluginStore((s) => s.activePlugin)
  const activatePlugin = usePluginStore((s) => s.activatePlugin)
  const deactivatePlugin = usePluginStore((s) => s.deactivatePlugin)
  const openPluginsDir = usePluginStore((s) => s.openPluginsDir)
  const installFromFile = usePluginStore((s) => s.installFromFile)

  const patterns = useToolExecutionStore((s) => s.patterns)
  const patternsAreSample = useToolExecutionStore((s) => s.patternsAreSample)
  const loadingPatterns = useToolExecutionStore((s) => s.loadingPatterns)
  const loadPatterns = useToolExecutionStore((s) => s.loadPatterns)
  const runPattern = useToolExecutionStore((s) => s.runPattern)
  const abortRun = useToolExecutionStore((s) => s.abortRun)

  const activeConversation = useConversationStore((s) => s.activeConversation())
  const fabricRunning = useServiceStore((s) => s.getService('fabric')?.running === true)
  const fabric = useServiceViews().find((view) => view.id === 'fabric')
  const fabricState = !fabric || fabric.state === 'key-saved' ? 'unknown' : fabric.state
  const fabricDetail = fabric?.detail ?? 'Not checked yet'

  const [selectedPattern, setSelectedPattern] = useState<string | null>(null)
  const [selectedPluginId, setSelectedPluginId] = useState<string>('')
  const [search, setSearch] = useState('')
  const [input, setInput] = useState('')
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)

  useEffect(() => {
    loadPatterns().catch(() => {})
  }, [loadPatterns])

  useEffect(() => {
    if (!selectedPattern && patterns.length > 0) {
      setSelectedPattern(patterns[0])
    }
  }, [patterns, selectedPattern])

  useEffect(() => {
    if (!selectedPluginId && plugins.length > 0) {
      setSelectedPluginId(plugins[0].id)
    }
    if (selectedPluginId && !plugins.some((plugin) => plugin.id === selectedPluginId)) {
      setSelectedPluginId(plugins[0]?.id ?? '')
    }
  }, [plugins, selectedPluginId])

  const filteredPatterns = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return patterns
    return patterns.filter((pattern) => (
      pattern.toLowerCase().includes(q) || patternDescription(pattern).toLowerCase().includes(q)
    ))
  }, [patterns, search])

  const runningRun = useToolExecutionStore((s) => s.runs.find((run) => run.status === 'running'))
  const selectedPlugin = plugins.find((plugin) => plugin.id === selectedPluginId) ?? null

  const runBlocked = !fabricRunning ? 'Fabric is not working'
    : !selectedPattern ? 'Choose a pattern first'
    : !input.trim() ? 'Add input first'
    : runningRun ? `${runningRun.title} is still running`
    : undefined
  const runTooltip = runBlocked ?? `Run ${patternLabel(selectedPattern ?? '')} on the input.${activeConversation ? '' : ' No active thread, so the result shows only in Services, under recent tool runs.'}`

  const handleRun = () => {
    if (runBlocked || !selectedPattern) return
    runPattern(selectedPattern, input, activeConversation?.id)
  }

  const handleInstall = async () => {
    setInstallError(null)
    setInstalling(true)
    try {
      const res = await installFromFile()
      if (!res.success && res.error) setInstallError(res.error)
    } catch (error) {
      setInstallError(error instanceof Error ? error.message : String(error))
    } finally {
      setInstalling(false)
    }
  }

  return (
    <div className="space-y-3 p-3">
      <section className="arcrelay-subpanel space-y-2 rounded-xl p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-text">
            <StatusMark state={fabricState} label={`${STATE_NAMES[fabricState]}: ${fabricDetail}`} />
            Fabric
          </p>
          <IconButton
            icon={RefreshCw}
            label="Reload patterns"
            tooltip="Ask Fabric for its pattern list again"
            disabledReason={loadingPatterns ? 'Already loading' : undefined}
            onClick={() => void loadPatterns()}
          />
        </div>
        {fabricState !== 'working' && <p className="break-words text-xs text-text-muted">{fabricDetail}</p>}
        {patternsAreSample && !loadingPatterns && (
          <p className="break-words text-xs text-warning">Sample list: Fabric did not return its patterns</p>
        )}

        <div className="arcrelay-fit-grid gap-3 [--fit:16rem]">
          <div className="space-y-2">
            <Tooltip text="Search pattern names and descriptions">
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search patterns"
                placeholder="Search"
                className="arcrelay-input w-full rounded-md px-3 py-2 text-sm"
              />
            </Tooltip>
            <div className="max-h-[280px] space-y-1 overflow-y-auto pr-1">
              {loadingPatterns ? (
                <p className="inline-flex items-center gap-2 px-1 py-3 text-xs text-text-muted">
                  <StatusMark state="busy" label="" />
                  Loading patterns
                </p>
              ) : filteredPatterns.length === 0 ? (
                <p className="px-1 py-3 text-xs text-text-muted">{search.trim() ? 'No pattern matches' : 'No patterns'}</p>
              ) : (
                filteredPatterns.map((pattern) => {
                  const selected = selectedPattern === pattern
                  return (
                    <Tooltip key={pattern} text={patternDescription(pattern)}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedPattern(pattern)}
                        className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm text-text transition-colors motion-reduce:transition-none ${
                          selected
                            ? 'border-success/60 bg-[#1b2027]'
                            : 'border-border bg-[#12161b] hover:border-[#93a5b8]/30 hover:bg-[#171c22]'
                        }`}
                      >
                        <span className="min-w-0 flex-1 break-words">{patternLabel(pattern)}</span>
                        {selected && <Check size={14} aria-hidden className="shrink-0 text-success" />}
                      </button>
                    </Tooltip>
                  )
                })
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Tooltip text={selectedPattern ? `Input for ${patternLabel(selectedPattern)}` : 'Choose a pattern, then add its input'}>
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                aria-label="Pattern input"
                placeholder={selectedPattern ? patternLabel(selectedPattern) : ''}
                rows={7}
                className="arcrelay-input min-h-[160px] w-full rounded-md px-3 py-3 text-sm"
              />
            </Tooltip>

            <div className="flex flex-wrap items-center gap-2">
              <Tooltip text={runTooltip}>
                <button
                  type="button"
                  aria-disabled={runBlocked ? true : undefined}
                  onClick={handleRun}
                  className={`arcrelay-action-primary rounded px-3 py-1.5 text-xs font-semibold ${runBlocked ? 'cursor-not-allowed opacity-40' : ''}`}
                >
                  Run
                </button>
              </Tooltip>
              <IconButton
                icon={MessageSquare}
                label="Use the active thread as input"
                tooltip={activeConversation ? `Put the last ${CONTEXT_MESSAGES} messages of ${activeConversation.title} in the input` : undefined}
                disabledReason={activeConversation ? undefined : 'No active thread'}
                onClick={() => activeConversation && setInput(activeConversation.messages.slice(-CONTEXT_MESSAGES).map((message) => `${message.role}: ${message.content}`).join('\n\n'))}
              />
              {runningRun && (
                <>
                  <StatusMark state="busy" label={`${runningRun.title} running`} />
                  <IconButton icon={Square} label={`Stop ${runningRun.title}`} onClick={() => abortRun(runningRun.id)} />
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="arcrelay-subpanel space-y-2 rounded-xl p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-text">Plugins</h3>
          <div className="flex items-center gap-1">
            <IconButton
              icon={Upload}
              label="Install plugin"
              tooltip="Install a plugin from a .json file"
              disabledReason={installing ? 'Installing' : undefined}
              onClick={() => void handleInstall()}
            />
            <IconButton
              icon={FolderOpen}
              label="Open plugins folder"
              tooltip="Open the plugins folder. arcRelay finds plugins there by itself and keeps them between launches."
              onClick={openPluginsDir}
            />
          </div>
        </div>
        {installError && (
          <p role="alert" className="flex items-start gap-2 break-words text-xs text-danger">
            <StatusMark state="failed" label="Install failed" />
            {installError}
          </p>
        )}

        {plugins.length === 0 ? (
          <p className="text-xs text-text-muted">None installed</p>
        ) : (
          <>
            <Tooltip text="Choose a plugin to see it">
              <select
                value={selectedPluginId}
                onChange={(event) => setSelectedPluginId(event.target.value)}
                aria-label="Plugin"
                className="arcrelay-input w-full rounded-md px-3 py-2 text-sm"
              >
                {plugins.map((plugin) => (
                  <option key={plugin.id} value={plugin.id}>
                    {plugin.name}
                  </option>
                ))}
              </select>
            </Tooltip>

            {selectedPlugin && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  {selectedPlugin.icon && <span aria-hidden className="text-base">{selectedPlugin.icon}</span>}
                  <div className="min-w-0 flex-1 space-y-1">
                    {[selectedPlugin.commands, selectedPlugin.targetStages].map((tags, row) => tags.length > 0 && (
                      <div key={row} className="flex flex-wrap gap-1">
                        {tags.map((tag) => (
                          <span key={tag} className="rounded border border-border px-1.5 py-0.5 text-[10px] text-text-muted">{tag}</span>
                        ))}
                      </div>
                    ))}
                  </div>
                  <IconButton
                    icon={Info}
                    label={`About ${selectedPlugin.name}`}
                    tooltip={`${selectedPlugin.description} Role: ${selectedPlugin.architectureRole}. Boundary: ${selectedPlugin.executionBoundary}. Entry surfaces: ${selectedPlugin.entrySurfaces.join(', ')}. Stability: ${selectedPlugin.stability}.`}
                  />
                </div>
                <div className="flex items-center gap-2">
                  {activePlugin?.id === selectedPlugin.id ? (
                    <>
                      <StatusMark state="working" label={`${selectedPlugin.name} is active`} />
                      <Tooltip text={`Stop using ${selectedPlugin.name} in the chain`}>
                        <button type="button" onClick={() => deactivatePlugin()} className="arcrelay-action rounded px-3 py-1.5 text-xs font-semibold">
                          Deactivate
                        </button>
                      </Tooltip>
                    </>
                  ) : (
                    <Tooltip text={`Use ${selectedPlugin.name}'s commands, prompt override and stage behaviour in the chain`}>
                      <button type="button" onClick={() => activatePlugin(selectedPlugin.id)} className="arcrelay-action-primary rounded px-3 py-1.5 text-xs font-semibold">
                        Activate
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
