import { app, BrowserWindow, dialog } from 'electron'
import { createHash } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { getSetting, setSetting } from '../database/operations'
import { requireObject } from '../ipc/validation'
import { appendLog } from '../logger'

export const APP_SETTINGS_DB_KEY = 'app-settings'

export type PermissionPolicy = 'readonly' | 'workspace-only' | 'ask' | 'unrestricted'

const DEFAULT_POLICY: PermissionPolicy = 'workspace-only'
const STRICTEST_FIRST: PermissionPolicy[] = ['readonly', 'ask', 'workspace-only', 'unrestricted']
const POLICY_LABELS: Record<PermissionPolicy, string> = {
  readonly: 'Read Only',
  ask: 'Ask Each Time',
  'workspace-only': 'Workspace Only',
  unrestricted: 'Unrestricted',
}

type PermissionDeniedResult = {
  success: false
  permissionDenied: true
  action: string
  activePolicy: PermissionPolicy
  requiredPolicy: PermissionPolicy
  reason: string
  targetPath?: string
  error: string
}

let getMainWindow: () => BrowserWindow | null = () => null
let getExtraRoots: () => string[] = () => []

export function configurePermissionPolicy(options: {
  getMainWindow: () => BrowserWindow | null
  getExtraRoots?: () => string[]
}): void {
  getMainWindow = options.getMainWindow
  getExtraRoots = options.getExtraRoots ?? (() => [])
}

/** The policy is null when its value is unknown. Error messages never quote the stored text, which may hold secrets. */
function parseAppSettings(raw: string): { settings: Record<string, unknown>; policy: PermissionPolicy | null } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('The settings are not valid JSON.')
  }
  const settings = requireObject(parsed, 'settings')
  if (settings.permissionPolicy === undefined) return { settings, policy: DEFAULT_POLICY }
  return { settings, policy: STRICTEST_FIRST.find((policy) => policy === settings.permissionPolicy) ?? null }
}

/** Only a setting that was never saved gets the default policy. Anything unreadable is readonly. */
export function getPermissionPolicy(): PermissionPolicy {
  try {
    const raw = getSetting(APP_SETTINGS_DB_KEY)
    if (raw === null) return DEFAULT_POLICY
    const { policy } = parseAppSettings(raw)
    if (!policy) throw new Error('The permission policy is not a known value.')
    return policy
  } catch (error) {
    appendLog('error', 'main', `Could not read the saved permission policy, using readonly. ${String(error)}`, undefined, 'trust_gate')
    return 'readonly'
  }
}

/**
 * Saves settings sent by the renderer. The renderer may tighten the permission policy, but only
 * the user can loosen it, in a native dialog. Returns the policy that was saved.
 */
export function saveAppSettings(value: string): PermissionPolicy {
  const { settings, policy } = parseAppSettings(value)
  const current = getPermissionPolicy()
  const requested = policy ?? current
  const looser = STRICTEST_FIRST.indexOf(requested) > STRICTEST_FIRST.indexOf(current)
  const saved = looser && !confirmLooserPolicy(current, requested) ? current : requested
  setSetting(APP_SETTINGS_DB_KEY, JSON.stringify({ ...settings, permissionPolicy: saved }))
  if (saved !== current) forgetRunAnswers()
  return saved
}

function confirmLooserPolicy(current: PermissionPolicy, requested: PermissionPolicy): boolean {
  const options: Electron.MessageBoxSyncOptions = {
    type: 'warning',
    buttons: [`Keep ${POLICY_LABELS[current]}`, `Change to ${POLICY_LABELS[requested]}`],
    defaultId: 0,
    cancelId: 0,
    title: 'arcRelay Permission Policy',
    message: `Change the permission policy from ${POLICY_LABELS[current]} to ${POLICY_LABELS[requested]}?`,
    detail: 'This lets arcRelay do more without asking you. If you did not just change this setting, keep the current policy.',
  }
  const mainWindow = getMainWindow()
  const result = mainWindow ? dialog.showMessageBoxSync(mainWindow, options) : dialog.showMessageBoxSync(options)
  const approved = result === 1
  appendLog('warn', 'main', `User ${approved ? 'approved' : 'declined'} changing the permission policy from ${current} to ${requested}.`, undefined, 'trust_gate')
  return approved
}

function notifyPermissionEvent(payload: {
  action: string
  outcome: 'approved' | 'denied'
  activePolicy: PermissionPolicy
  requiredPolicy: PermissionPolicy
  reason: string
  targetPath?: string
}) {
  const mainWindow = getMainWindow()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('permission:event', {
      ...payload,
      timestamp: Date.now(),
    })
  }
}

function permissionDenied(
  action: string,
  policy = getPermissionPolicy(),
  requiredPolicy: PermissionPolicy = 'workspace-only',
  reason?: string,
  targetPath?: string,
): PermissionDeniedResult {
  const detail = reason ?? `Permission policy "${policy}" blocked ${action}.`
  const error = `${detail} Change Settings -> General -> Permission Policy if this action should be allowed.`
  appendLog('warn', 'main', error, undefined, 'trust_gate')
  notifyPermissionEvent({
    action,
    outcome: 'denied',
    activePolicy: policy,
    requiredPolicy,
    reason: detail,
    targetPath,
  })
  return {
    success: false,
    permissionDenied: true,
    action,
    activePolicy: policy,
    requiredPolicy,
    reason: detail,
    targetPath,
    error,
  }
}

function resolvePermissionRoots(): string[] {
  return [
    app.getAppPath(),
    app.getPath('userData'),
    path.join(os.homedir(), 'Documents', 'AI Project'),
    path.join(os.homedir(), '.noah-ai-hub', 'history', 'chains'),
    path.join(os.homedir(), '.noah-ai-hub', 'history', 'spending'),
    ...getExtraRoots(),
  ]
    .filter(Boolean)
    .map((root) => path.resolve(root))
}

export function isPathInside(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export function canonicalPathAllowMissing(targetPath: string): string {
  try {
    return fs.realpathSync.native(targetPath)
  } catch {
    const resolved = path.resolve(targetPath)
    const parent = path.dirname(resolved)
    return parent === resolved ? resolved : path.join(canonicalPathAllowMissing(parent), path.basename(resolved))
  }
}

/** Reads a file only if it really sits in root, after links are resolved. Use this for any path the renderer sends. */
export function readFileInside(root: string, filePath: string): string {
  const resolved = canonicalPathAllowMissing(filePath)
  if (!isPathInside(canonicalPathAllowMissing(root), resolved)) throw new Error(`Path is outside ${root}`)
  return fs.readFileSync(resolved, 'utf8')
}

function canonicalRoots(): string[] {
  return resolvePermissionRoots().map(canonicalPathAllowMissing)
}

/** Longest content a dialog shows. Longer content is refused, because the user could not check all of it. */
export const MAX_APPROVAL_CONTENT = 4000
const HIDDEN_CHARACTERS = /[^\n\t\P{Cc}]|\p{Cf}/gu

/** Shows control, zero-width and text-direction characters as \u{...}, so the dialog cannot hide or reorder text. */
export function visibleText(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, (char) => `\\u{${char.codePointAt(0)!.toString(16).toUpperCase()}}`)
}

type ApprovalRequest = {
  targetPath?: string
  untilQuit?: boolean
  /** Exactly what the action will send, save or delete. The caller must act on this same value after approval. */
  content?: string
}

function requestPermissionApproval(
  action: string,
  policy: PermissionPolicy,
  requiredPolicy: PermissionPolicy,
  { targetPath, untilQuit = false, content }: ApprovalRequest = {},
): boolean {
  if (policy !== 'ask') return false
  const mainWindow = getMainWindow()
  const options: Electron.MessageBoxSyncOptions = {
    type: 'warning',
    buttons: [untilQuit ? 'Allow Until arcRelay Quits' : 'Allow Once', 'Deny'],
    defaultId: 1,
    cancelId: 1,
    title: 'arcRelay Permission Approval',
    message: `Allow arcRelay to ${action}?`,
    detail: [
      `Active policy: ${policy}`,
      `Required policy: ${requiredPolicy}`,
      targetPath ? `Target: ${targetPath}` : null,
      untilQuit ? 'Either answer lasts until arcRelay quits or the permission policy changes.' : null,
      content !== undefined ? `\nExactly this will be used:\n${visibleText(content)}` : null,
    ].filter(Boolean).join('\n'),
  }
  const result = mainWindow ? dialog.showMessageBoxSync(mainWindow, options) : dialog.showMessageBoxSync(options)
  const approved = result === 0
  const reason = approved ? `User approved this action ${untilQuit ? 'until arcRelay quits' : 'once'}.` : 'User denied this action.'
  const digest = content !== undefined ? ` Content sha256: ${createHash('sha256').update(content).digest('hex')}` : ''
  if (approved) appendLog('info', 'main', `${reason} Action: ${action}${digest}`, targetPath, 'trust_gate')
  notifyPermissionEvent({
    action,
    outcome: approved ? 'approved' : 'denied',
    activePolicy: policy,
    requiredPolicy,
    reason,
    targetPath,
  })
  return approved
}

/** Asks in ask mode. Content too long to show in full is refused, because the user could not check all of it. */
function askOrDeny(action: string, policy: PermissionPolicy, requiredPolicy: PermissionPolicy, request: ApprovalRequest): PermissionDeniedResult | null {
  const { content, targetPath } = request
  if (content !== undefined && content.length > MAX_APPROVAL_CONTENT) {
    return permissionDenied(action, policy, requiredPolicy, `Its content is ${content.length} characters, more than the ${MAX_APPROVAL_CONTENT} a permission dialog can show.`, targetPath)
  }
  return requestPermissionApproval(action, policy, requiredPolicy, request)
    ? null
    : permissionDenied(action, policy, requiredPolicy, 'User denied this action.', targetPath)
}

/** Pass `content` when the action sends, saves or deletes something the user should see before approving it. */
export function enforceWritePermission(action: string, targetPath?: string, { content }: { content?: string } = {}): PermissionDeniedResult | null {
  const policy = getPermissionPolicy()
  if (policy === 'unrestricted') return null
  if (policy === 'readonly') {
    return permissionDenied(action, policy, 'workspace-only', `Writes are not allowed in ${policy} mode.`, targetPath)
  }
  if (policy === 'ask') {
    return askOrDeny(action, policy, targetPath ? 'unrestricted' : 'workspace-only', { targetPath, content })
  }
  return targetPath ? checkApprovedRoots(action, targetPath, policy) : null
}

function checkApprovedRoots(action: string, targetPath: string, policy: PermissionPolicy): PermissionDeniedResult | null {
  const resolved = canonicalPathAllowMissing(targetPath)
  const allowed = canonicalRoots().some((root) => isPathInside(root, resolved))
  return allowed ? null : permissionDenied(`${action} outside approved workspace roots`, policy, 'unrestricted', `Path is outside approved workspace roots: ${resolved}`, targetPath)
}

/** For records arcRelay keeps by itself on every message. Read Only keeps them off disk without logging a refusal for each one. */
export function allowsAutomaticRecords(): boolean {
  return getPermissionPolicy() !== 'readonly'
}

/** For records arcRelay saves by itself after each reply, at a path it built. Like workspace-only, ask mode does not prompt. */
export function enforceAutomaticWritePermission(action: string, targetPath: string): PermissionDeniedResult | null {
  const policy = getPermissionPolicy()
  return policy === 'ask' ? checkApprovedRoots(action, targetPath, policy) : enforceWritePermission(action, targetPath)
}

const runAnswers = new Map<string, boolean>()

/** Call this when the permission policy changes. */
export function forgetRunAnswers(): void {
  runAnswers.clear()
}

/** For steps that run on most chat messages. Ask mode prompts once for each action and keeps the answer until arcRelay quits. */
export function enforceRunPermission(action: string): PermissionDeniedResult | null {
  const policy = getPermissionPolicy()
  if (policy !== 'ask') return enforceExecutePermission(action)
  const approved = runAnswers.get(action) ?? requestPermissionApproval(action, policy, 'workspace-only', { untilQuit: true })
  runAnswers.set(action, approved)
  return approved
    ? null
    : permissionDenied(action, policy, 'workspace-only', `User denied this action: ${action}. arcRelay asks again after it restarts or the permission policy changes.`)
}

/**
 * Pass `unattended` when no person started the action: ask mode then refuses instead of showing a dialog that blocks the app.
 * Pass `content` when the action sends something the user should see before approving it.
 */
export function enforceExecutePermission(action: string, { unattended = false, content }: { unattended?: boolean; content?: string } = {}): PermissionDeniedResult | null {
  const policy = getPermissionPolicy()
  if (policy === 'unrestricted' || policy === 'workspace-only') return null
  if (policy === 'ask') {
    if (unattended) {
      return permissionDenied(action, policy, 'workspace-only', `Automatically ${action} needs your approval in ${policy} mode.`)
    }
    return askOrDeny(action, policy, 'workspace-only', { content })
  }
  return permissionDenied(action, policy, 'workspace-only', `Execute actions are not allowed in ${policy} mode.`)
}
