import { estimateTokens } from '../stores/costStore'

/** Keep the newest messages that fit in the token budget. */
export function trimHistory<T extends { role: string; content: string }>(history: T[], tokenBudget: number): T[] {
  let remaining = tokenBudget
  let start = history.length
  while (start > 0) {
    remaining -= estimateTokens(history[start - 1].content)
    if (remaining < 0) break
    start -= 1
  }
  // Claude requires the first message to come from the user.
  if (start > 0 && history[start]?.role === 'assistant') start += 1
  return history.slice(start)
}
