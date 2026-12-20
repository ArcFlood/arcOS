import { runCommandAsync } from '../../services/commandRunner'

const FABRIC_PATTERN_CACHE_TTL_MS = 60_000
let cachedFabricPatterns: { patterns: string[]; sampledAt: number } | null = null

/** Child process output can be a whole traceback. Keep the first line, at most 300 characters. */
export function shortProblem(text: string): string {
  return text.trim().split('\n')[0].slice(0, 300)
}

export function parseFabricPatternList(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .sort()
}

export async function listFabricPatternsCli(): Promise<string[]> {
  if (cachedFabricPatterns && Date.now() - cachedFabricPatterns.sampledAt < FABRIC_PATTERN_CACHE_TTL_MS) {
    return cachedFabricPatterns.patterns
  }

  const result = await runCommandAsync('fabric', ['--listpatterns', '--shell-complete-list'], {
    timeoutMs: 5000,
    maxOutputBytes: 512_000,
  })
  if (!result.success) {
    throw Object.assign(new Error(shortProblem(result.error || result.stderr || 'Fabric pattern listing failed')), { code: result.code })
  }

  const patterns = parseFabricPatternList(result.stdout)
  cachedFabricPatterns = { patterns, sampledAt: Date.now() }
  return patterns
}
