import type { StatusState } from '../components/visual/statusState'
import { FlowStepId, StepResult, TraceEntry } from '../stores/traceStore'

const STEPS: Array<{ id: FlowStepId; name: string }> = [
  { id: 'plan', name: 'Plan' },
  { id: 'fabric', name: 'Fabric' },
  { id: 'model', name: 'Model' },
  { id: 'reply', name: 'Reply' },
]

/** Step results that are written out, not left in a tooltip. */
export const PROBLEMS: StatusState[] = ['warning', 'failed', 'off', 'setup']

export interface FlowStep {
  id: FlowStepId
  name: string
  state: StatusState
  detail: string
}

/** Which step failed, when a request stops: the model if it never answered, otherwise the reply. */
export function failedRequestSteps(modelAnswered: boolean, message: string): TraceEntry['steps'] {
  return modelAnswered
    ? { reply: { state: 'failed', detail: message } }
    : { model: { state: 'failed', detail: message }, reply: { state: 'skipped', detail: 'The model did not answer' } }
}

/** Which step failed when a request stops early. Before it reached the model, only the reply failed, so Model shows Not reached. */
export function stoppedRequestSteps(modelDispatched: boolean, modelAnswered: boolean, message: string): TraceEntry['steps'] {
  return modelDispatched ? failedRequestSteps(modelAnswered, message) : { reply: { state: 'failed', detail: message } }
}

/** Entries of the request that started last, newest first. A late report from an older request does not count. */
export function latestRequestEntries(entries: TraceEntry[]): TraceEntry[] {
  const seen = new Set<string>()
  for (const entry of entries) {
    if (entry.requestId) {
      // Deleting first keeps the id at its oldest entry, so the last started request ends up first.
      seen.delete(entry.requestId)
      seen.add(entry.requestId)
    }
  }
  const latest = seen.values().next().value
  return latest ? entries.filter((entry) => entry.requestId === latest) : []
}

/** What each step of the latest request did, as the request itself reported it. */
export function latestFlowSteps(entries: TraceEntry[]): FlowStep[] | null {
  const request = latestRequestEntries(entries)
  if (request.length === 0) return null
  const results: Partial<Record<FlowStepId, StepResult>> = Object.assign({}, ...request.map((entry) => entry.steps).reverse())
  const ended = results.reply && results.reply.state !== 'busy'
  return STEPS.map((step) => {
    const result = results[step.id] ?? { state: 'unknown', detail: ended ? 'Not reached' : 'Not started' }
    return ended && result.state === 'busy' ? { ...step, state: 'failed', detail: 'Stopped before it finished' } : { ...step, ...result }
  })
}
