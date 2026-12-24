import { useEffect, useMemo, useState } from 'react'
import { useConversationStore } from '../../stores/conversationStore'
import { loadArcPrompt } from '../../services/arcLoader'
import { usePluginStore } from '../../stores/pluginStore'
import IconButton from '../visual/IconButton'
import StatusMark from '../visual/StatusMark'
import { FoldVertical, Info, UnfoldVertical } from '../visual/icons'

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

const RECENT_WINDOW = 6

export default function PromptInspectorPanel() {
  const activeConversation = useConversationStore((s) => s.activeConversation())
  const activePlugin = usePluginStore((s) => s.activePlugin)
  const [systemPrompt, setSystemPrompt] = useState('')
  const [promptSource, setPromptSource] = useState('loading')
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const load = async () => {
      const { prompt, source } = await loadArcPrompt()
      setSystemPrompt(prompt)
      setPromptSource(source)
    }
    load().catch(() => {
      setPromptSource('fallback')
    })
  }, [])

  const chatMessages = useMemo(
    () => (activeConversation?.messages ?? []).filter((message) => message.role === 'user' || message.role === 'assistant'),
    [activeConversation?.messages]
  )

  const recentWindow = chatMessages.slice(-RECENT_WINDOW)
  const latestUserMessage = [...recentWindow].reverse().find((message) => message.role === 'user')
  const recentMessages = recentWindow.filter((message) => message !== latestUserMessage)
  const fromYou = recentMessages.filter((message) => message.role === 'user').length

  const activeSystemPrompt = activePlugin?.systemPrompt ?? systemPrompt
  const activeSystemSource = activePlugin ? `plugin:${activePlugin.name}` : promptSource
  const loading = !activePlugin && promptSource === 'loading'
  const fallback = !activePlugin && promptSource === 'fallback'

  const parts = [
    { name: 'System prompt', tokens: estimateTokens(activeSystemPrompt), color: 'bg-accent' },
    { name: 'Recent messages', tokens: estimateTokens(recentMessages.map((message) => message.content).join('\n\n')), color: 'bg-haiku-accent' },
    { name: 'Latest message', tokens: estimateTokens(latestUserMessage?.content ?? ''), color: 'bg-text-muted' },
  ]
  const total = parts.reduce((sum, part) => sum + part.tokens, 0)
  const about = `Estimated at four characters per token. The system prompt is the arcRelay core prompt from its source, or the active plugin's. Recent messages are the others among the last ${RECENT_WINDOW} of this chat: ${fromYou} from you and ${recentMessages.length - fromYou} from the model, of ${chatMessages.length} in this chat.`

  return (
    <div className="space-y-3 p-3">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <p className="font-medium text-text">Prompt size, estimate</p>
          <span className="ml-auto tabular-nums text-text">{loading ? 'Loading' : `~${total.toLocaleString('en-US')} tokens`}</span>
          <IconButton icon={Info} label="About these numbers" tooltip={about} />
        </div>
        {!loading && (
          <>
            <div
              role="img"
              aria-label={`Prompt size, estimate: ${parts.map((part) => `${part.name.toLowerCase()} ${part.tokens}`).join(', ')} tokens`}
              className="flex h-2.5 overflow-hidden rounded-full border border-border bg-background"
            >
              {parts.map((part) => part.tokens > 0 && (
                <div key={part.name} className={`h-full ${part.color}`} style={{ width: `${(part.tokens / total) * 100}%` }} />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-hidden>
              {parts.map((part) => (
                <li key={part.name} className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 shrink-0 rounded-sm ${part.color}`} />
                  <span className="text-text-muted">{part.name}</span>
                  <span className="tabular-nums text-text">{part.tokens.toLocaleString('en-US')}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <p className="min-w-0 break-words text-text-muted">
            {!loading && <>Source <span className="text-text">{activeSystemSource}</span></>}
          </p>
          <IconButton
            icon={expanded ? FoldVertical : UnfoldVertical}
            label={expanded ? 'Fold the system prompt' : 'Show the whole system prompt'}
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          />
        </div>
        {fallback && (
          <p className="flex items-start gap-1.5 break-words text-xs text-text">
            <StatusMark state="warning" />
            <span>Real prompt not found. Using the built-in fallback. Put it at ~/.claude/Skills/CORE/SKILL.md.</span>
          </p>
        )}
        <div
          className={`rounded-lg border border-border bg-[#12161b] px-3 py-3 whitespace-pre-wrap break-words text-xs leading-6 text-text-muted ${expanded ? '' : 'overflow-hidden'}`}
          style={!expanded ? {
            display: '-webkit-box',
            WebkitLineClamp: 7,
            WebkitBoxOrient: 'vertical',
          } : undefined}
        >
          {activeSystemPrompt}
        </div>
      </section>
    </div>
  )
}
