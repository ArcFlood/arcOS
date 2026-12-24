# arcRelay Architecture Review & Hardening Backlog

**Source:** [Architecture Evaluation — arcRelay (#1)](https://github.com/ArcFlood/arcOS/issues/1)
**Issue opened:** 2026-06-19
**Full reconciliation against code:** 2026-06-23
**Partial update:** 2026-12-20 (C1 to C4, vault write timing and `shell: true` only)
**Backlog closed:** 2026-12-22 (C5 to C8 and C13)

This file is the tracked, code-verified version of the architecture evaluation
filed in issue #1. The issue combined two passes — a debug pass anchored on the
issue's own risk list, and an independent cold scan of the source — and produced
one prioritized defect list. Each item below has been re-checked against the
current source so the backlog reflects reality, not just the original report.

---

## Architectural assessment

arcRelay is a local-first Electron PAI control surface. There are five sequential
stages between user input and model output, plus async-capable subsystems
(memory, voice, telemetry). Single operator. Stated failure policy:
**degraded-with-warning**.

### Strengths (keep these)

- **Explicit pipeline with a test bypass.** The Terminal `T` toggle direct path
  isolates "is the model fine" from "is my orchestration fine." Keep it as a
  permanent diagnostic, not a temporary one.
- **Transparency / Trace event feed with lifecycle metadata.** Per-stage
  observability is the correct design for a multi-hop pipeline. It is what makes
  the chain debuggable. Implemented in `traceStore` + the Transparency module.
- **Local-first inference.** No external dependency on the critical path for the
  core function. Good for reliability and privacy.

### Risks called out, and where they landed

1. **Serial 5-stage path = compounding latency and SPOF surface.** Mitigation is
   per-stage timing + skippable non-transforming stages. Partly addressed: the
   chain already degrades stage-by-stage (`canonicalChainService.ts`) and skips
   OpenClaw/Fabric when offline.
2. **"Degraded with warning" needs a defined contract.** See the failure-mode
   matrix below — now documented here rather than living as tribal knowledge.
3. **ARC-Memory write timing.** Not a risk to the response itself: the vault
   write (`memory:vault-write`) starts after the answer has finished streaming,
   so a failed write cannot corrupt it. But the write is **automatic**: the whole
   conversation is written to the vault after every successful answer
   (`MessageInput.tsx`), not only on export, when `VAULT_PATH` is set and the
   permission policy allows it. That is an open privacy concern, not yet in the
   defect list below.
   The write no longer blocks the main thread — see **C6**.
4. **OpenClaw process model.** Confirmed: OpenClaw runs as a **spawned
   subprocess** (`integrations/openclaw/runtime.ts`, `child_process.spawn`), so
   its failure cannot crash the app — consistent with degraded-with-warning.
5. **Electron security posture.** Now closed: the main window uses
   `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`,
   `webSecurity: true` (`windows/windowManager.ts`), an allowlisted preload, and
   validated/filtered IPC channels. README language about hardening being
   "in progress" is stale and has been corrected.

---

## Failure-mode matrix (the degradation contract)

| Stage down | Behavior |
|---|---|
| **OpenClaw** | Skip live analysis, warn, continue to Fabric. arcRelay still loads workspace context files. `chainPath → degraded-fallback`. |
| **Fabric** | Skip pattern routing, warn, send composed prompt direct. `chainPath → openclaw-only` or `degraded-fallback`. |
| **Response Composer** | Pass raw model output, flag "uncomposed". |
| **ARC-Memory** | Queue/skip the write, never block the response (the write runs after each successful answer). |
| **Ollama** | Only true hard-fail point for local inference; surfaced clearly. |

Chain paths emitted by `canonicalChainService.ts`:
`direct-pass-through`, `openclaw-only`, `openclaw-plus-fabric`, `degraded-fallback`.

---

## Consolidated defect list (code-verified)

Severity and IDs preserved from issue #1. "Verified" = re-checked against the
current source on 2026-06-23, unless the status gives a later date.

| ID | Defect | Severity | File | Status |
|----|--------|----------|------|--------|
| **C1** | Claude API key stored plaintext in SQLite | Medium-High (secret-at-rest) | `services/apiKeyStore.ts` → `database/operations.ts` | **Fixed 2026-12-19** (Electron `safeStorage`). Keys saved by older versions are encrypted on first read; rotate them, since old bytes may remain in the database file |
| **C2** | `open-path` IPC has no policy gate / containment check | Medium (security) | `ipc/runtimeStatusIpc.ts` | **Fixed 2026-12-20** |
| **C3** | Model stream fetch has no connect/idle timeout | Medium (reliability) | `renderer/services/ollamaService.ts`, `ipc/modelStreamingIpc.ts` (Claude) | **Fixed 2026-12-20** (both stop after 90 seconds without data) |
| **C4** | Close handler can deadlock on unresponsive renderer | Medium (reliability) | `windows/windowManager.ts` | **Fixed 2026-12-20** |
| **C5** | OpenClaw gateway default timeout is 5 minutes | Low-Medium (UX) | `integrations/openclaw/runtime.ts` | **Fixed 2026-12-22** (60 seconds for the whole plan) |
| **C6** | Vault write is synchronous on the main thread | Low (polish) | `ipc/memoryIpc.ts` | **Fixed 2026-12-22** |
| **C7** | DB multi-statement writes not wrapped in a transaction | Low (durability) | `database/operations.ts` | **Fixed 2026-12-22** |
| **C8** | No persistent degraded-stage indicator in the UI | Low (UX) | renderer Routing/Trace panels | **Closed 2026-12-22** (already shown; checked in the running demo) |
| **C9** | `session:read`, `learnings:read` and `audit:read` returned any file the app could read | High, if the renderer is compromised | `sessionHistory.ts`, `audit/auditEngine.ts` | **Fixed 2026-12-20** (each reads only its own folder, through `readFileInside`) |
| **C10** | The renderer can change its own permission policy through `db:settings:set` | Medium, if the renderer is compromised | `ipc/databaseIpc.ts` | **Fixed 2026-12-20** |
| **C11** | Permanent deletes, Discord settings and sending, Run Audit and automatic records ignored the permission policy | Medium, if the renderer is compromised | `ipc/databaseIpc.ts`, `ipc/discordIpc.ts`, `ipc/auditIpc.ts`, `ipc/hookIpc.ts`, `ipc/pluginIpc.ts`, `ipc/logRoutingIpc.ts`, `discord/discordGateway.ts` | **Fixed 2026-12-20** |
| **C12** | Permission dialogs name the action but not its content (Discord message text, chat title, settings change), so a compromised renderer can swap the content behind an approval | Medium, if the renderer is compromised | `permissions/policy.ts`, `ipc/discordIpc.ts`, `ipc/databaseIpc.ts`, `bugReport.ts` | **Fixed 2026-12-20** |
| **C13** | `hook:emit` accepts any object shape and shows it in every window; `discord:connect` has no policy check; `arcrelay.log` is never rotated | Low | `ipc/hookIpc.ts`, `ipc/discordIpc.ts`, `logger.ts` | **Fixed 2026-12-22** |

### Details

**C13 — Hook events, Discord connect and log size (fixed).** Nothing in the renderer ever sent
`hook:emit`, so the channel is gone: only the main process (watchdog and plugin records) creates
hook events. `discord:connect` follows the policy like the other Discord actions. `arcrelay.log`
moves to `arcrelay.log.1` at 5 MB, and one previous file is kept. Rotation and Clear both keep the
main process's `trust_gate` lines, so renderer entries cannot push them out.

**C12 — Approval dialogs show the content (fixed).** In ask mode, `enforceWritePermission` and
`enforceExecutePermission` take a `content` option. The dialog shows it under "Exactly this will
be used", and the handler then acts on that same validated value in the main process, so the
renderer cannot change it after the user approves. What each dialog shows:

| Action | Content shown |
|---|---|
| Connect to Discord | The last 4 characters of the bot token |
| Send a Discord message | Channel id and the exact text (now capped at Discord's 2000 characters, so nothing is cut after approval) |
| Save Discord settings | Every setting being saved, as JSON |
| Delete a conversation | The title read from the database, not one the renderer sends |
| Clear spending records | How many records will be deleted |
| Post a bug report to GitHub | The issue title, labels and the whole body passed to `gh` |

Control, zero-width and text-direction characters are shown as `\u{...}`, so they cannot hide
or reorder text. Content over 4000 characters is refused without a dialog, because the user could
not check all of it. The log records a SHA-256 of approved content, not the content itself.

**C11 — Remaining IPC handlers (fixed).** The owner chose these rules:

| Action | Read Only | Ask Each Time | Workspace Only, Unrestricted |
|---|---|---|---|
| Delete a conversation, clear spending records | Blocked | Dialog | Allowed |
| Connect to Discord, save Discord settings (one dialog per save), send a Discord message | Blocked | Dialog | Allowed |
| Discord auto-respond | Paused | Paused | Sends |
| Run Audit button (the 3 AM audit runs in every mode) | Blocked | Dialog | Allowed |
| Hook, plugin and routing records | Not saved to disk | Saved, no dialog | Saved |
| Error log, saving chats and spending | Saved | Saved, no dialog | Saved |

Discord channel ids must be 17 to 20 digits, and `routing:get-entries` accepts only
`YYYY-MM-DD`. When the in-memory log is full, it drops the oldest entry that is not a
main-process `trust_gate` entry, so renderer messages cannot push security entries out.

**C10 — Permission policy (fixed).** Every save of `app-settings` goes through
`saveAppSettings` in `permissions/policy.ts`. A looser policy needs the user's yes in a
native dialog; if the user declines, the other settings are saved and the policy stays.
Saved settings that cannot be read count as `readonly`. Only settings that were never
saved get the `workspace-only` default.

**C2 — `open-path` (fixed).** The handler opens only the exact paths the UI links to
(OpenClaw workspace, logs and config, the active repository, and hook source files),
and then applies `enforceExecutePermission`. It does not accept every path inside those
folders, because opening a file there could run it. To link a new path from the UI, add
it to `isLinkedPath`.

**C3 — Claude stream timeout (fixed).** `claude-stream-start` aborts after 90 seconds
without data, including while it waits for the first byte, and reports an error.

**C4 — Close handler deadlock (fixed).** The window closes after 5 seconds if the page
does not answer, or as soon as Electron reports that the page crashed or hung. The countdown
stops when the save dialog opens, so a slow decision never discards a conversation.
A close that fails in the page is cancelled, so the user can try again.

**C5 — OpenClaw timeout (fixed).** All gateway calls for one plan share 60 seconds
(`ANALYSIS_TIMEOUT_MS` in `integrations/openclaw/analysis.ts`). After that, the request continues
without a plan and is marked degraded. A command line tool that hangs is stopped 5 seconds after
its own limit. `runOpenClawGatewayCall` has no default timeout, so each caller must choose one.
The trace says how long the plan took.

**C6 — Vault write (fixed).** `memory:vault-write` writes in the background, one conversation at a
time, to a `.tmp` file that is then renamed. The newest copy always wins, and quitting mid-write
leaves the previous copy whole.

**C7 — Database writes (fixed).** `db:conversations:save` takes an optional message and saves both
in one transaction. The separate `db:messages:save` channel is gone, so a message cannot be saved
apart from its conversation.

**C8 — Degraded status (closed, no change needed).** After a degraded request, the Terminal shows
"Done, with problems" and the reason, Routing marks the failed step and gives the reason, and
Transparency shows "Degraded". All three stay until the next request. To see it, run
`npm run demo` and send `demo:degraded hello`.

---

## Cleared risks (do not re-open)

Both the issue's hypotheses and the cold scan agree these are **not** problems:

- Memory write does not corrupt the response (it starts after the answer finishes).
  This does not clear the automatic write itself; see risk 3 above.
- Per-stage "degraded with warning" is implemented in `canonicalChainService.ts`.
- OpenClaw runs as a spawned subprocess; its failure cannot crash the app.
- Electron is hardened (`contextIsolation` / `sandbox` / `nodeIntegration:false` /
  `webSecurity`; allowlisted preload; filtered/validated channels).
- No command injection. One `spawn` uses `shell: true` (`watchdog/recoveryRecipes.ts`),
  but it only runs fixed commands from `RECOVERY_RECIPES`. Never pass input into it.
- Service control is allowlisted and permission-gated.
- Plugins are JSON manifests, not executed code (loader validates + sanitizes).
- Watchdog caps recovery attempts (no restart loop).
- Discord token is in-memory only.

---

## Backlog status

Every item from C1 to C13 is closed. Two notes in this file have no C number and are still open:
the automatic vault write (risk 3 above) and the hardcoded workspace root (below).

---

## Additional finding (not in issue #1)

**Portability: hardcoded workspace root.** `permissions/policy.ts`
`resolvePermissionRoots()` includes `~/Documents/AI Project` as an approved root.
That is the original author's path and does not exist on a fresh clone, so
write-permission checks for the intended workspace will fail off that machine.
Consider deriving the workspace root from config/env (e.g. `VAULT_PATH` is already
added via `getExtraRoots`) rather than a hardcoded absolute path.
