/**
 * DiscordPanel.tsx — Discord server integration panel.
 *
 * Connects to Discord via bot token, displays channel history + live
 * messages, supports channel-to-project mapping, and shows auto-respond status.
 *
 * Design constraints:
 *   - Channel-based project mapping (one channel per project)
 *   - Full chain auto-respond (lightweight — skip memory/Fabric)
 *   - History + live messages
 */

import { useEffect, useId, useState, useRef, useCallback } from 'react'
import { scrollBehavior } from '../../utils/motion'
import IconButton from '../visual/IconButton'
import { Bot, Eye, EyeOff, MessageSquare, Server, Settings } from '../visual/icons'
import StatusMark, { STATE_NAMES, StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type DiscordConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'
interface DiscordMessage {
  id: string
  channelId: string
  authorId: string
  authorName: string
  content: string
  timestamp: string
  isBot: boolean
}
interface DiscordChannel {
  id: string
  name: string
  type: number
  guildId: string
}
interface DiscordGuild {
  id: string
  name: string
}
interface DiscordGatewayStatus {
  state: DiscordConnectionState
  botUserId: string | null
  guilds: DiscordGuild[]
  channels: DiscordChannel[]
  projectMapping: Record<string, string>
  monitoredChannels: string[]
  autoRespond: boolean
  error: string | null
}

const SIGN_IN: Record<DiscordConnectionState, { state: StatusState; name: string }> = {
  disconnected: { state: 'off', name: 'Not connected' },
  connecting: { state: 'busy', name: 'Connecting' },
  connected: { state: 'working', name: 'Connected' },
  error: { state: 'failed', name: STATE_NAMES.failed },
}

const errorClass = 'break-words rounded border border-danger/40 px-2 py-1.5 text-text'
const tabClass = (on: boolean) => (on ? 'arcrelay-action-primary arcrelay-tab-active' : '')

export default function DiscordPanel() {
  const [status, setStatus] = useState<DiscordGatewayStatus | null>(null)
  const [token, setToken] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null)
  const [messages, setMessages] = useState<DiscordMessage[]>([])
  const [history, setHistory] = useState<{ state: 'loading' | 'failed' | 'ok'; error?: string }>({ state: 'ok' })
  const [compose, setCompose] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [tab, setTab] = useState<'messages' | 'config'>('messages')
  const messagesEndRef = useRef<HTMLDivElement>(null)
  // The last channel asked for: the live listener and history answers check it, since they outlive renders.
  const channelRef = useRef<string | null>(null)

  const loadStatus = useCallback(async () => {
    try {
      const result = await window.electron.discordStatus?.()
      if (result?.success && result.status) setStatus(result.status)
    } catch { /* not available */ }
  }, [])

  useEffect(() => {
    void loadStatus()
    void window.electron.discordSubscribe?.()

    const statusCleanup = window.electron.discordOnStatus?.((s: DiscordGatewayStatus) => setStatus(s))
    const messageCleanup = window.electron.discordOnMessage?.((data: { message: DiscordMessage; projectName: string }) => {
      if (data.message.channelId !== channelRef.current) return
      setMessages((prev) => {
        const exists = prev.some((m) => m.id === data.message.id)
        if (exists) return prev
        return [...prev, data.message]
      })
    })

    return () => {
      statusCleanup?.()
      messageCleanup?.()
      void window.electron.discordUnsubscribe?.()
    }
  }, [loadStatus])

  // Auto-scroll messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: scrollBehavior() })
  }, [messages.length])

  const handleConnect = async () => {
    if (!token.trim() || connecting) return
    setConnecting(true)
    setConnectError(null)
    try {
      const result = await window.electron.discordConnect?.(token.trim())
      if (!result?.success) {
        setConnectError(result?.error ?? 'Connection failed')
      } else {
        setToken('') // Don't persist token in UI state
      }
    } catch (e) {
      setConnectError(String(e))
    } finally {
      setConnecting(false)
    }
  }

  const handleLoadHistory = async (channelId: string) => {
    channelRef.current = channelId
    setActiveChannelId(channelId)
    setMessages([])
    setSendError(null)
    setHistory({ state: 'loading' })
    try {
      const result = await window.electron.discordChannelHistory?.(channelId, 50)
      if (channelRef.current !== channelId) return
      if (!result?.success) return setHistory({ state: 'failed', error: result?.error ?? 'No answer' })
      setMessages((result.messages ?? []).sort((a, b) => a.id < b.id ? -1 : 1))
      setHistory({ state: 'ok' })
    } catch (e) {
      if (channelRef.current === channelId) setHistory({ state: 'failed', error: String(e) })
    }
  }

  const handleSend = async () => {
    if (!activeChannelId || !compose.trim() || sending) return
    setSending(true)
    setSendError(null)
    try {
      const result = await window.electron.discordSend?.(activeChannelId, compose.trim())
      if (result?.success) setCompose('')
      else setSendError(result?.error ?? 'No answer')
    } catch (e) {
      setSendError(String(e))
    } finally {
      setSending(false)
    }
  }

  const isConnected = status?.state === 'connected'
  const signIn = status ? SIGN_IN[status.state] : { state: 'unknown' as const, name: STATE_NAMES.unknown }
  const servers = isConnected && status.guilds.length > 0 ? `. Servers: ${status.guilds.map((g) => g.name).join(', ')}` : ''
  const activeChannel = status?.channels.find((c) => c.id === activeChannelId)
  const connectOff = !token.trim() || connecting
  const sendOff = !compose.trim() || sending

  return (
    <div className="flex h-full flex-col text-xs text-text">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-3 py-1.5">
        <Tooltip text={`${signIn.name}${servers}`}>
          <span role="img" tabIndex={0} aria-label={`Discord: ${signIn.name}`} className="inline-flex rounded">
            <StatusMark state={signIn.state} label="" />
          </span>
        </Tooltip>
        {isConnected && (
          <>
            <IconButton icon={MessageSquare} label="Messages" aria-pressed={tab === 'messages'} onClick={() => setTab('messages')} className={tabClass(tab === 'messages')} />
            <IconButton icon={Settings} label="Settings" tooltip="Channels, projects and auto-respond" aria-pressed={tab === 'config'} onClick={() => setTab('config')} className={tabClass(tab === 'config')} />
            <Tooltip text="Disconnect the bot from Discord">
              <button type="button" onClick={() => void window.electron.discordDisconnect?.()} className="arcrelay-action ml-auto rounded px-2 py-0.5">
                Disconnect
              </button>
            </Tooltip>
          </>
        )}
      </div>

      {!isConnected && (
        <div className="flex flex-col gap-2 px-3 py-3">
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              aria-label="Discord bot token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleConnect()}
              placeholder="Bot token…"
              className="min-w-0 flex-[1_1_9rem] rounded border border-border bg-background px-2 py-1.5 text-sm text-text placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
            <Tooltip text={!token.trim() ? 'Enter a bot token first' : 'Connect a Discord bot to watch channels and auto-respond'}>
              <button
                type="button"
                onClick={() => void handleConnect()}
                aria-disabled={connectOff || undefined}
                className={`arcrelay-action-primary rounded px-3 py-1.5 text-sm ${connectOff ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                {connecting ? 'Connecting…' : 'Connect'}
              </button>
            </Tooltip>
          </div>
          {connectError && <p role="alert" className={errorClass}>{connectError}</p>}
          {status?.state === 'error' && status.error && <p className={errorClass}>{status.error}</p>}
        </div>
      )}

      {isConnected && tab === 'messages' && (
        <>
          <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-3 py-1.5">
            {status.channels.filter((c) => status.monitoredChannels.includes(c.id) || status.channels.length <= 6).slice(0, 8).map((ch) => {
              const watched = status.monitoredChannels.includes(ch.id)
              const project = status.projectMapping[ch.id]
              return (
                <Tooltip key={ch.id} text={[`Show messages in #${ch.name}`, project && `Project: ${project}`, watched && 'Watched: arcRelay checks it for new messages'].filter(Boolean).join('. ')}>
                  <button
                    type="button"
                    onClick={() => void handleLoadHistory(ch.id)}
                    aria-pressed={activeChannelId === ch.id}
                    className={`arcrelay-action inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 ${tabClass(activeChannelId === ch.id)}`}
                  >
                    #{ch.name}
                    {project && <span className="text-accent">{project}</span>}
                    {watched && <Eye size={12} role="img" aria-label="Watched" className="text-text-muted" />}
                  </button>
                </Tooltip>
              )
            })}
          </div>

          <div className="flex-1 space-y-1.5 overflow-y-auto px-3 py-2">
            {!activeChannelId && <p className="text-text-muted">Pick a channel</p>}
            {activeChannelId && history.state === 'loading' && <p className="text-text-muted">Loading</p>}
            {activeChannelId && history.state === 'failed' && <p className={errorClass}>Could not load messages: {history.error}</p>}
            {activeChannelId && history.state === 'ok' && messages.length === 0 && <p className="text-text-muted">No messages</p>}
            {messages.map((msg) => (
              <div key={msg.id} className={`rounded border px-2.5 py-1.5 ${msg.isBot ? 'border-accent/40 bg-accent/10' : 'border-border'}`}>
                <div className="flex items-center gap-2">
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium">
                    {msg.authorName}
                    {msg.isBot && <Bot size={12} role="img" aria-label="Bot" className="text-accent" />}
                  </span>
                  <span className="text-[10px] tabular-nums text-text-muted">{new Date(msg.timestamp).toLocaleTimeString()}</span>
                </div>
                <div className="mt-0.5 break-words">{msg.content}</div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {activeChannelId && (
            <div className="shrink-0 space-y-1.5 border-t border-border px-3 py-2">
              {sendError && <p role="alert" className={errorClass}>Not sent: {sendError}</p>}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={compose}
                  onChange={(e) => setCompose(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && void handleSend()}
                  placeholder="Send a message…"
                  aria-label="Discord message"
                  disabled={sending}
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1.5 text-text placeholder:text-text-muted focus:border-accent focus:outline-none disabled:opacity-60"
                />
                <Tooltip text={compose.trim() ? `Send to #${activeChannel?.name ?? 'this channel'}` : 'Write a message first'}>
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    aria-disabled={sendOff || undefined}
                    className={`arcrelay-action-primary rounded px-3 py-1 ${sendOff ? 'cursor-not-allowed opacity-50' : ''}`}
                  >
                    {sending ? 'Sending…' : 'Send'}
                  </button>
                </Tooltip>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'config' && isConnected && <DiscordConfigTab status={status} />}
    </div>
  )
}

// ── Config Tab ────────────────────────────────────────────────────

type DiscordConfig = { projectMapping: Record<string, string>; monitoredChannels: string[]; autoRespond: boolean }

function DiscordConfigTab({ status }: { status: DiscordGatewayStatus }) {
  const [saved, setSaved] = useState<DiscordConfig>(() => ({ projectMapping: status.projectMapping, monitoredChannels: status.monitoredChannels, autoRespond: status.autoRespond }))
  const [mapping, setMapping] = useState<Record<string, string>>(status.projectMapping)
  const [monitored, setMonitored] = useState<string[]>(status.monitoredChannels)
  const [autoRespond, setAutoRespond] = useState(status.autoRespond)
  const [saveError, setSaveError] = useState<string | null>(null)
  const autoRespondLabel = useId()
  const config: DiscordConfig = { projectMapping: mapping, monitoredChannels: monitored, autoRespond }
  const sameMapping = (a: Record<string, string>, b: Record<string, string>) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])].every((id) => (a[id] ?? '') === (b[id] ?? ''))
  const unsaved = autoRespond !== saved.autoRespond || !sameMapping(mapping, saved.projectMapping)
    || monitored.length !== saved.monitoredChannels.length || monitored.some((id) => !saved.monitoredChannels.includes(id))

  const handleSave = async () => {
    setSaveError(null)
    try {
      const result = await window.electron.discordSaveConfig?.(config)
      if (result?.success) setSaved(config)
      else setSaveError(result?.error ?? 'No answer')
    } catch (e) {
      setSaveError(String(e))
    }
  }

  const toggleMonitor = (channelId: string) =>
    setMonitored((prev) => (prev.includes(channelId) ? prev.filter((id) => id !== channelId) : [...prev, channelId]))

  return (
    <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
      {status.guilds.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <Server size={12} role="img" aria-label="Servers" className="text-text-muted" />
          {status.guilds.map((g) => <span key={g.id} className="rounded border border-border px-2 py-0.5">{g.name}</span>)}
        </div>
      )}

      <ul aria-label="Channels" className="space-y-1">
        {status.channels.map((ch) => {
          const watched = monitored.includes(ch.id)
          return (
            <li key={ch.id} className="flex items-center gap-2">
              <IconButton
                icon={watched ? Eye : EyeOff}
                label={`Watch #${ch.name}`}
                tooltip={`${watched ? 'Watched' : 'Not watched'}. Watch #${ch.name}: arcRelay checks it for new messages`}
                aria-pressed={watched}
                onClick={() => toggleMonitor(ch.id)}
                className={watched ? 'arcrelay-action-primary' : 'text-text-muted'}
              />
              <span className="w-24 truncate">#{ch.name}</span>
              <input
                type="text"
                value={mapping[ch.id] ?? ''}
                onChange={(e) => setMapping((m) => ({ ...m, [ch.id]: e.target.value }))}
                placeholder="project name…"
                aria-label={`Project for #${ch.name}`}
                className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-0.5 text-text placeholder:text-text-muted focus:border-accent focus:outline-none"
              />
            </li>
          )
        })}
      </ul>

      <div className="flex items-center gap-2">
        <Tooltip text="Replies to new messages in watched channels with a short local-model chain that skips memory and Fabric. Paused in Read Only and Ask Each Time.">
          <button
            type="button"
            onClick={() => setAutoRespond((v) => !v)}
            role="switch"
            aria-checked={autoRespond}
            aria-labelledby={autoRespondLabel}
            className={`relative h-4 w-8 shrink-0 rounded-full transition-colors ${autoRespond ? 'bg-accent' : 'bg-slate-700'}`}
          >
            <span className={`absolute top-0.5 h-3 w-3 rounded-full transition-transform ${autoRespond ? 'translate-x-4 bg-background' : 'translate-x-0.5 bg-white'}`} />
          </button>
        </Tooltip>
        <span id={autoRespondLabel}>Auto-respond, local model only</span>
      </div>

      {saveError && <p role="alert" className={errorClass}>Not saved: {saveError}</p>}
      <div className="flex items-center gap-2">
        <Tooltip text={unsaved ? 'Save channels, projects and auto-respond' : 'No unsaved changes'}>
          <button
            type="button"
            onClick={() => { if (unsaved) void handleSave() }}
            aria-disabled={!unsaved || undefined}
            className={`arcrelay-action-primary rounded px-3 py-1.5 ${unsaved ? '' : 'cursor-not-allowed opacity-50'}`}
          >
            Save
          </button>
        </Tooltip>
        {unsaved && <span className="inline-flex items-center gap-1 text-text-muted"><span aria-hidden className="h-2 w-2 rounded-full border border-current" />Unsaved</span>}
      </div>
    </div>
  )
}
