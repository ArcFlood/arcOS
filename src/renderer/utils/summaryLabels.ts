import type { ExecutionSummary } from '../stores/traceStore'

function words(value: string): string {
  const text = value.replace(/[-_]/g, ' ').replace('openclaw', 'OpenClaw').replace('fabric', 'Fabric')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function chainPathLabel(path: ExecutionSummary['chainPath']): string {
  return path === 'unknown' ? 'Not recorded' : words(path)
}

export function lifecycleLabel(state: ExecutionSummary['lifecycleState']): string {
  return words(state)
}

export function requestTokensLabel(tokens?: { used: number; max: number; remaining: number }): string {
  if (!tokens) return 'No request yet'
  return `${tokens.used.toLocaleString()}/${tokens.max.toLocaleString()} · ${Math.max(0, tokens.remaining).toLocaleString()} left`
}
