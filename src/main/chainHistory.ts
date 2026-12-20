import fs from 'fs'
import os from 'os'
import path from 'path'

const HISTORY_ROOT = path.join(os.homedir(), '.noah-ai-hub', 'history', 'chains')

export interface ChainArtifact {
  savedAt: string
  conversationId: string
  messageId: string
  userPrompt: string
  displayedUserPrompt?: string
  conversationHistoryCount: number
  memoryCitationCount: number
  activePlugin?: {
    id: string
    name: string
    tier: string
  } | null
  routing: {
    initialTier: string
    initialReason: string
    effectiveTier: string
    effectiveReason: string
    fallbackToLocal: boolean
    estimatedCost: number
  }
  chain: {
    path: string
    composerStage?: {
      canonicalName: 'Response Composer'
      legacyName: 'prompt rebuilder'
    }
    usesPaiSystemPrompt?: boolean
    openClawTierOverride?: string
    openClawAnalysis?: unknown
    openClawRaw?: string
    openClawError?: string | null
    openClawContextFiles?: string[]
    fabric?: {
      requestedPattern: string | null
      requestedIntent: string | null
      resolvedPattern: string | null
      strategy: string
      reason: string
      executed: boolean
      mode?: string
      stage?: string
      output?: string
      error?: string | null
    }
    rebuiltSystemPrompt: string
    rebuiltUserPrompt: string
    composedSystemPrompt?: string
    composedUserPrompt?: string
  }
  dispatch: {
    modelTier: string
    modelId: string
    status: 'completed' | 'failed'
    response?: string
    error?: string
    cost: number
  }
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

/** The renderer sends both values, so each must match its exact format before it goes in a path. */
export function chainArtifactPath({ savedAt, messageId }: ChainArtifact): string {
  if (typeof savedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(savedAt)) {
    throw new Error('savedAt must be an ISO 8601 UTC time')
  }
  if (typeof messageId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(messageId)) {
    throw new Error('messageId must be a UUID')
  }
  return path.join(HISTORY_ROOT, savedAt.slice(0, 7), `${savedAt.slice(0, 10)}_${messageId}_chain.json`)
}

export function writeChainArtifact(artifact: ChainArtifact): string {
  const filePath = chainArtifactPath(artifact)
  ensureDir(path.dirname(filePath))
  fs.writeFileSync(filePath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8')
  return filePath
}
