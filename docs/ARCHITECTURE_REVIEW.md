# ARCOS Architecture Review & Hardening Backlog

**Source:** [Architecture Evaluation — ARCOS (#1)](https://github.com/ArcFlood/arcOS/issues/1)
**Issue opened:** 2026-06-19
**This doc last reconciled against code:** 2026-06-23

This file is the tracked, code-verified version of the architecture evaluation
filed in issue #1. The issue combined two passes — a debug pass anchored on the
issue's own risk list, and an independent cold scan of the source — and produced
one prioritized defect list. Each item below has been re-checked against the
current source so the backlog reflects reality, not just the original report.

---

## Architectural assessment

ARCOS is a local-first Electron PAI control surface. There are five sequential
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
3. **ARC-Memory write timing.** Resolved as a non-issue for the response path:
   vault writes are **export-time only** (`memory:vault-write`), not in the
   streaming path, so a slow/failed write cannot block or corrupt a response.
   (The remaining concern is that the write is synchronous on the main thread —
   see **C6**.)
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
| **OpenClaw** | Skip live analysis, warn, continue to Fabric. ARCOS still loads workspace context files. `chainPath → degraded-fallback`. |
| **Fabric** | Skip pattern routing, warn, send composed prompt direct. `chainPath → openclaw-only` or `degraded-fallback`. |
| **Response Composer** | Pass raw model output, flag "uncomposed". |
| **ARC-Memory** | Queue/skip the write, never block the response (writes are export-time). |
| **Ollama** | Only true hard-fail point for local inference; surfaced clearly. |

Chain paths emitted by `canonicalChainService.ts`:
`direct-pass-through`, `openclaw-only`, `openclaw-plus-fabric`, `degraded-fallback`.

---

## Consolidated defect list (code-verified)

Severity and IDs preserved from issue #1. "Verified" = re-checked against the
current source on 2026-06-23.

> **Status (2026-06-23):** all eight defects + the portability finding are
> implemented on branch `agent/architecture-hardening` (tsc + eslint clean).
> Awaiting human review/merge. Per-item notes below.

| ID | Defect | Severity | File | Status |
|----|--------|----------|------|--------|
| **C1** | Claude API key stored plaintext in SQLite | Medium-High (secret-at-rest) | `services/apiKeyStore.ts` → `database/operations.ts` | **Fixed** — safeStorage + plaintext migration |
| **C2** | `open-path` IPC has no policy gate / containment check | Medium (security) | `ipc/runtimeStatusIpc.ts` | **Fixed** — execute gate + `isPathInsideApprovedRoots` |
| **C3** | Model stream fetch has no connect/idle timeout | Medium (reliability) | `ipc/modelStreamingIpc.ts` | **Fixed** — connect + idle timeouts |
| **C4** | Close handler can deadlock on unresponsive renderer | Medium (reliability) | `windows/windowManager.ts` | **Fixed** — fallback timer + gone/unresponsive |
| **C5** | OpenClaw gateway default timeout is 5 minutes | Low-Medium (UX) | `integrations/openclaw/runtime.ts` | **Fixed** — 45s interactive default |
| **C6** | Export vault write is synchronous on the main thread | Low (polish) | `ipc/memoryIpc.ts` | **Fixed** — `fs.promises` |
| **C7** | DB multi-statement writes not wrapped in a transaction | Low (durability) | `database/operations.ts` | **Fixed** — `saveConversationWithMessages` transaction + new IPC |
| **C8** | No persistent degraded-stage indicator in the UI | Low (UX) | `RoutingPanel.tsx` | **Fixed** — persistent badge (see review note) |

### Details and proposed fixes

**C1 — API key plaintext in SQLite.** `apiKeyStore.ts` writes the raw key via
`setSetting('claude-api-key', …)` straight into `~/.noah-ai-hub/conversations.db`
through `better-sqlite3`, unencrypted. The renderer flow is otherwise correct
(renderer only sees `hasApiKey: boolean`). Fix: encrypt with Electron
`safeStorage.encryptString` (or OS keychain) before write; decrypt in main at use.
Highest-ranked because it is a standing secret exposure, not a triggered condition.

**C2 — `open-path` no policy gate.** The `open-path` handler validates only
type/length, then calls `shell.openPath(targetPath)`. The sibling `open-external`
handler is correctly gated with `requireHttpUrl` — use it as the template. Fix:
call `enforceExecutePermission` + `isPathInside(known roots)` before `openPath`.
`enforceExecutePermission` is already injected into this module but is not applied
on this path.

**C3 — Model stream missing timeout.** Both `ollama-stream-start` and
`claude-stream-start` rely only on a manual `AbortController`; a stalled socket
hangs the stream. The memory/service calls already use `AbortSignal.timeout`; the
model path is the inconsistent one. Fix: add a connect timeout + idle-token timer;
always clear `activeStreams` on exit (the `finally` already deletes — keep that).

**C4 — Close handler deadlock.** `windowManager.ts` `win.on('close')`
`preventDefault()`s and waits for the renderer to call `continueClose()` /
`cancelClose()` with no timeout and no `render-process-gone` / `unresponsive`
handling. Fix: 3–5s fallback timer → force `continueClose()`; auto-continue on
`render-process-gone` / `unresponsive`.

**C5 — OpenClaw 5-minute default timeout.** `runOpenClawGatewayCall(method,
params, timeoutMs = 300000)` defaults to 300000 ms; under the serial chain + voice
a stuck call reads as a freeze. Fix: 30–60s interactive default; long ceiling only
for explicit long ops; show elapsed time in the trace.

**C6 — Synchronous vault write.** `memory:vault-write` uses `fs.mkdirSync` +
`fs.writeFileSync` inline on the main thread. User-triggered and not in the stream,
so low impact, but large exports cause UI jank. Fix: `fs.promises.writeFile` /
`mkdir`.

**C7 — DB write transactions.** `operations.ts` writes a conversation and its
messages as separate prepared statements with no enclosing transaction. WAL +
NORMAL is fine, but a crash mid-write can orphan a conversation row. Fix: wrap
the conversation + messages inserts in a single `better-sqlite3` transaction.

**C8 — Persistent degraded-stage indicator.** Degradation is tracked in
`traceStore` (`degraded`, `chainPath`). Confirm the Routing/Trace panels render a
persistent badge rather than only a transient notice. Needs a visual check.

---

## Cleared risks (do not re-open)

Both the issue's hypotheses and the cold scan agree these are **not** problems:

- Memory write does not block or corrupt the response path (it is export-time).
- Per-stage "degraded with warning" is implemented in `canonicalChainService.ts`.
- OpenClaw runs as a spawned subprocess; its failure cannot crash the app.
- Electron is hardened (`contextIsolation` / `sandbox` / `nodeIntegration:false` /
  `webSecurity`; allowlisted preload; filtered/validated channels).
- No command injection (argv-array `spawn`, no `shell: true`).
- Service control is allowlisted and permission-gated.
- Plugins are JSON manifests, not executed code (loader validates + sanitizes).
- Watchdog caps recovery attempts (no restart loop).
- Discord token is in-memory only.

---

## Recommended execution order

Security first, then reliability, then UX, then polish, then the open checks.

1. **C1** — encrypt API key at rest → `services/apiKeyStore.ts`
2. **C2** — policy-gate `open-path` → `ipc/runtimeStatusIpc.ts` (+ `permissions/policy.ts`)
3. **C3** — model stream connect/idle timeout → `ipc/modelStreamingIpc.ts`
4. **C4** — close-handler timeout + gone/unresponsive → `windows/windowManager.ts`
5. **C5** — lower OpenClaw interactive timeout → `integrations/openclaw/runtime.ts`
6. **C6** — async vault write → `ipc/memoryIpc.ts`
7. **C7** — verify/add DB write transactions → `database/operations.ts`
8. **C8** — confirm persistent degraded-stage UI → renderer Routing/Trace panels

> Net from the original review: 0 critical, 1 medium-high (secret-at-rest),
> 4 medium, 3 low/open. The defensive baseline is strong; the remaining work is
> hardening edges, not structural rework.

---

## Additional finding (not in issue #1)

**Portability: hardcoded workspace root.** `permissions/policy.ts`
`resolvePermissionRoots()` includes `~/Documents/AI Project` as an approved root.
That is the original author's path and does not exist on a fresh clone, so
write-permission checks for the intended workspace will fail off that machine.
Consider deriving the workspace root from config/env (e.g. `VAULT_PATH` is already
added via `getExtraRoots`) rather than a hardcoded absolute path.
