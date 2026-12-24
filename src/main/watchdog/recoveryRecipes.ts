/**
 * recoveryRecipes.ts — Recovery action maps for known service failures.
 *
 * Each recipe describes what arcRelay should attempt when a service transitions
 * to the 'failed' state and the service name matches.
 */

import { spawn } from 'child_process'
import { log } from '../logger'
import { enforceExecutePermission } from '../permissions/policy'

export type RecoveryAction = 'restart_service' | 'start_service' | 'reload_config' | 'notify_only' | 'noop'

export interface RecoveryRecipe {
  serviceName: string
  action: RecoveryAction
  /** Run this shell command to attempt recovery */
  command?: string
  /** Human-readable hint shown in the watchdog status */
  hint: string
  /** Maximum consecutive auto-recovery attempts before giving up */
  maxAttempts: number
}

// ── Recovery recipes per service ──────────────────────────────────

export const RECOVERY_RECIPES: RecoveryRecipe[] = [
  {
    serviceName: 'ollama',
    action: 'start_service',
    command: 'ollama serve',
    hint: 'Start Ollama from Services, or run ollama serve. The ollama command must be on the PATH.',
    maxAttempts: 1,
  },
  {
    serviceName: 'arc-memory',
    action: 'start_service',
    // arcRelay starts it with `uv run arc-serve` in its bundled memory-service folder (see serviceControl.ts).
    command: undefined,
    hint: 'ARC-Memory is down. Start it from the Services panel. arcRelay runs uv run arc-serve in its memory-service folder.',
    maxAttempts: 1, // don't auto-start — requires uv environment
  },
  {
    serviceName: 'openclaw',
    action: 'notify_only',
    command: undefined,
    // serviceControl.ts cannot start OpenClaw, so the hint names no Start button and no command.
    hint: 'The OpenClaw gateway does not answer. arcRelay does not start it: start it from your OpenClaw install in ~/.openclaw.',
    maxAttempts: 0,
  },
]

export function getRecipeForService(serviceName: string): RecoveryRecipe | undefined {
  return RECOVERY_RECIPES.find((r) => r.serviceName === serviceName)
}

/**
 * Execute a recovery attempt for the given service.
 * `launched` means a command was started (not necessarily successful).
 * `refusal` is set when the permission policy blocked the command, so nothing was attempted.
 */
export function executeRecovery(recipe: RecoveryRecipe): { launched: boolean; refusal?: string } {
  if (!recipe.command || recipe.action === 'notify_only' || recipe.action === 'noop') {
    log.warn(`[watchdog] Recovery for ${recipe.serviceName}: ${recipe.hint}`)
    return { launched: false }
  }

  const denied = enforceExecutePermission(`starting service ${recipe.serviceName}`, { unattended: true })
  if (denied) return { launched: false, refusal: `${denied.reason} Start it yourself outside arcRelay.` }

  try {
    log.info(`[watchdog] Attempting recovery for ${recipe.serviceName}: ${recipe.command}`)
    const child = spawn(recipe.command, {
      shell: true,
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        PATH: [
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          '/bin',
          process.env.PATH ?? '',
        ].join(':'),
      },
    })
    child.unref()
    return { launched: true }
  } catch (e) {
    log.error(`[watchdog] Recovery command failed for ${recipe.serviceName}`, String(e))
    return { launched: false }
  }
}
