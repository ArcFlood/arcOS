/**
 * logger.ts — File-based logger for arcRelay main process.
 *
 * Writes structured log entries to ~/.noah-ai-hub/logs/arcrelay.log
 * and keeps the last MAX_ENTRIES in memory for the ErrorLog panel.
 * IPC handlers: log:append, log:get-entries, log:clear
 */

import fs from 'fs'
import path from 'path'
import os from 'os'

export type LogLevel = 'info' | 'warn' | 'error'

/**
 * Failure category taxonomy (Item 17).
 * Enables targeted recovery suggestions in ErrorLogPanel.
 */
export type LogCategory =
  | 'prompt_delivery'   // failure sending or streaming a prompt to a model
  | 'trust_gate'        // blocked by budget, permission, or policy
  | 'compile'           // TypeScript / build / schema parse error
  | 'plugin_startup'    // plugin failed to load or activate
  | 'mcp_startup'       // MCP server failed to start
  | 'mcp_handshake'     // MCP server connected but tool negotiation failed
  | 'tool_runtime'      // tool called but execution failed at runtime
  | 'infra'             // disk I/O, network, process crash, or OS-level error

export interface LogEntry {
  id: string
  level: LogLevel
  source: 'main' | 'renderer'
  message: string
  detail?: string
  timestamp: number // unix ms
  category?: LogCategory
}

const MAX_ENTRIES = 500
const LOG_DIR = path.join(os.homedir(), '.noah-ai-hub', 'logs')
const LOG_FILE = path.join(LOG_DIR, 'arcrelay.log')

/** The log before the last rotation, so the two files together stay near twice MAX_LOG_BYTES. */
const PREVIOUS_LOG_FILE = `${LOG_FILE}.1`
export const MAX_LOG_BYTES = 5_000_000

const memoryLog: LogEntry[] = []

/** What the main process logged about the permission policy. The renderer cannot write these. */
function isSecurityEntry(entry: LogEntry): boolean {
  return entry.source === 'main' && entry.category === 'trust_gate'
}

function ensureLogDir(): void {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true })
  }
  // The log was arcos.log before the rename. It holds the record of blocked actions, so carry it over.
  const oldLog = path.join(LOG_DIR, 'arcos.log')
  if (fs.existsSync(LOG_FILE) || !fs.existsSync(oldLog)) return
  if (fs.existsSync(`${oldLog}.1`)) fs.renameSync(`${oldLog}.1`, PREVIOUS_LOG_FILE)
  fs.renameSync(oldLog, LOG_FILE)
}

function formatLine(entry: LogEntry): string {
  const ts = new Date(entry.timestamp).toISOString()
  const oneLine = (text: string) => text.replace(/[\r\n]+/g, ' ↵ ')
  const detail = entry.detail ? ` | ${oneLine(entry.detail)}` : ''
  const cat = entry.category ? ` [${entry.category}]` : ''
  return `[${ts}] [${entry.level.toUpperCase()}]${cat} [${entry.source}] ${oneLine(entry.message)}${detail}\n`
}

export function appendLog(
  level: LogLevel,
  source: LogEntry['source'],
  message: string,
  detail?: string,
  category?: LogCategory
): LogEntry {
  const entry: LogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    level,
    source,
    message,
    detail,
    timestamp: Date.now(),
    category,
  }

  // Keep in memory (cap at MAX_ENTRIES). Evict the oldest entry that is not a security entry, so a flood from the renderer cannot push those out.
  memoryLog.push(entry)
  if (memoryLog.length > MAX_ENTRIES) {
    // shortcut: repeated refusals are each kept, so 500 of them still push out older security entries; merge repeats if that happens.
    const oldest = memoryLog.findIndex((e) => !isSecurityEntry(e))
    memoryLog.splice(oldest === -1 ? 0 : oldest, 1)
  }

  // Write to file (best-effort — never crash the app over logging)
  try {
    ensureLogDir()
    rotateLog()
    fs.appendFileSync(LOG_FILE, formatLine(entry), 'utf8')
  } catch (_) {
    // intentionally silent
  }

  return entry
}

export function getLogEntries(): LogEntry[] {
  return [...memoryLog]
}

const SECURITY_LINE = /^\[[^\]]+\] \[[A-Z]+\] \[trust_gate\] \[main\] /

// shortcut: rotation keeps the newest 5,000 security lines of the file it replaces; archive them if a longer record is needed.
const MAX_CARRIED_LINES = 5_000

function securityLines(file: string): string {
  if (!fs.existsSync(file)) return ''
  return fs.readFileSync(file, 'utf8').split('\n').filter((line) => SECURITY_LINE.test(line)).map((line) => `${line}\n`).join('')
}

/** Starts a new file when the log is full. Security lines of the file this replaces move on, so renderer entries cannot push them out. */
function rotateLog(): void {
  const size = fs.statSync(LOG_FILE, { throwIfNoEntry: false })?.size ?? 0
  if (size < MAX_LOG_BYTES) return
  const carried = securityLines(PREVIOUS_LOG_FILE).split('\n').slice(-MAX_CARRIED_LINES - 1).join('\n')
  fs.renameSync(LOG_FILE, PREVIOUS_LOG_FILE)
  fs.writeFileSync(LOG_FILE, carried, 'utf8')
}

/** Keeps what the main process logged as trust_gate, so the renderer cannot erase the record of blocked actions. */
export function clearLog(): void {
  memoryLog.splice(0, memoryLog.length, ...memoryLog.filter(isSecurityEntry))
  try {
    fs.writeFileSync(LOG_FILE, securityLines(PREVIOUS_LOG_FILE) + securityLines(LOG_FILE), 'utf8')
    fs.rmSync(PREVIOUS_LOG_FILE, { force: true })
  } catch {
    // Best-effort log truncation only.
  }
}

export function getLogFilePath(): string {
  return LOG_FILE
}

// Convenience helpers used throughout main.ts
export const log = {
  info:  (msg: string, detail?: string, category?: LogCategory) => appendLog('info',  'main', msg, detail, category),
  warn:  (msg: string, detail?: string, category?: LogCategory) => appendLog('warn',  'main', msg, detail, category),
  error: (msg: string, detail?: string, category?: LogCategory) => appendLog('error', 'main', msg, detail, category),
}
