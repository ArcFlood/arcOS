import { Plugin, ModelTier, RoutingAggressiveness, RoutingMode, TaskArea } from '../stores/types'

export type RoutingDecision = {
  tier: ModelTier
  reason: string
}

export function classifyTaskArea(text: string): TaskArea {
  const normalized = text.toLowerCase()
  const hasCodeSignal = /```|function |const |let |class |import |export |def |interface |type |tsx|jsx|typescript|javascript|python|react|component|hook|lint|tsc|bug|debug|refactor|stack trace|compile|runtime error/.test(normalized)
  return hasCodeSignal ? 'coding' : 'general'
}

export function modelForTaskArea(assignments: Partial<Record<TaskArea, string>> | undefined, taskArea: TaskArea, fallbackModel: string): string {
  return assignments?.[taskArea]?.trim() || fallbackModel
}

export function routeQuery(
  text: string,
  mode: RoutingMode,
  aggressiveness: RoutingAggressiveness,
  ollamaRunning: boolean,
  spendingToday: number,
  dailyLimit: number
): RoutingDecision {
  if (spendingToday >= dailyLimit) {
    return { tier: 'ollama', reason: `Daily budget ($${dailyLimit}) reached — local model` }
  }

  if (mode !== 'auto') return { tier: mode as ModelTier, reason: 'Manual override' }

  const words = text.trim().split(/\s+/).length
  const hasCode = /```|function |const |let |class |import |def |debug|error|refactor/.test(text)
  const isComplex = /analyze|research|synthesize|multi.?step|orchestrat|architecture|evaluate|comprehensive/.test(text.toLowerCase())
  const isSimple = words < 50 && !hasCode && !isComplex
  const isMid = words >= 50 && words < 300 && !hasCode && !isComplex

  if (aggressiveness === 'cost-first') {
    if (isSimple && ollamaRunning) return { tier: 'ollama', reason: 'Simple query → local (cost-first)' }
    if (isMid && ollamaRunning) return { tier: 'ollama', reason: 'Moderate query → local (cost-first)' }
    return { tier: 'haiku', reason: 'Cost-first → Haiku' }
  }

  if (aggressiveness === 'quality-first') {
    if (isSimple && ollamaRunning) return { tier: 'ollama', reason: 'Simple → local' }
    return { tier: 'arc-sonnet', reason: 'Quality-first → A.R.C.' }
  }

  if (isSimple && ollamaRunning) return { tier: 'ollama', reason: 'Short & simple → local model' }
  if (hasCode || isComplex) return { tier: 'arc-sonnet', reason: hasCode ? 'Code detected → A.R.C.' : 'Complex reasoning → A.R.C.' }
  if (isMid) return { tier: 'haiku', reason: 'Moderate complexity → Haiku' }
  if (!ollamaRunning) return { tier: 'haiku', reason: 'Ollama offline → Haiku' }
  return { tier: 'arc-sonnet', reason: 'Long query → A.R.C.' }
}

export interface ModelRoute extends RoutingDecision {
  initialTier: ModelTier
  initialReason: string
  fallbackToLocal: boolean
}

/** The one place that decides which model answers a request. */
export function chooseModel(opts: {
  prompt: string
  mode: RoutingMode
  aggressiveness: RoutingAggressiveness
  ollamaRunning: boolean
  spendingToday: number
  dailyLimit: number
  hasApiKey: boolean
  plugin?: Pick<Plugin, 'name' | 'tier'> | null
  openClawTier?: ModelTier
}): ModelRoute {
  const { plugin, openClawTier } = opts
  const openClawMayChoose = opts.mode === 'auto' && opts.spendingToday < opts.dailyLimit

  let decision: RoutingDecision
  if (plugin) {
    decision = { tier: plugin.tier, reason: `Plugin: ${plugin.name} → ${TIER_DISPLAY_LABELS[plugin.tier]}` }
  } else if (openClawTier && openClawMayChoose) {
    decision = { tier: openClawTier, reason: `OpenClaw gateway → ${TIER_DISPLAY_LABELS[openClawTier]}` }
  } else {
    decision = routeQuery(opts.prompt, opts.mode, opts.aggressiveness, opts.ollamaRunning, opts.spendingToday, opts.dailyLimit)
  }

  const fallbackToLocal = decision.tier !== 'ollama' && !opts.hasApiKey && opts.ollamaRunning
  return {
    tier: fallbackToLocal ? 'ollama' : decision.tier,
    reason: fallbackToLocal
      ? `${decision.reason} · Claude API key missing, falling back to ${TIER_DISPLAY_LABELS.ollama}.`
      : decision.reason,
    initialTier: decision.tier,
    initialReason: decision.reason,
    fallbackToLocal,
  }
}

export const TIER_LABELS: Record<ModelTier, string> = {
  ollama: 'Local',
  haiku: 'Haiku',
  'arc-sonnet': 'A.R.C.',
  'arc-opus': 'Opus',
}

export const TIER_DISPLAY_LABELS: Record<ModelTier, string> = {
  ollama: '💻 Local',
  haiku: '⚡ Haiku',
  'arc-sonnet': '🧠 A.R.C.',
  'arc-opus': '🔮 Opus',
}
