# ARCOS

ARCOS is a local-first desktop control surface for a PAI-based workflow. It is not a generic chat shell. It is the operating layer that coordinates prompt composition, routing, observability, memory, and local model execution.

Core request path:

`ARCOS -> PAI core context + memory -> OpenClaw -> model choice -> Fabric -> Response Composer -> model`

The model is chosen once, before Fabric, so Fabric and the final answer use the same model.
OpenClaw can suggest a model only in `auto` routing mode and within the daily budget.
When Claude is chosen, Fabric calls it with Fabric's own Anthropic setup (`fabric --setup`).

Test path:

`ARCOS -> model`

The test path is available from the Terminal `T` toggle when you need to bypass PAI/OpenClaw/Fabric and send directly to the model.

## Current Scope

ARCOS currently includes:
- modular grid workspace with saved layouts and multi-page workspaces
- Terminal module with queued sends, visible thinking state, model indicator, and optional voice playback
- Routing, Services, Transparency, History, Memory Search, Dev Tools, Automation, and Hestia modules
- ARC-Memory integration, archive-to-memory flow, and memory hygiene scanning
- OpenClaw-aware request composition with runtime files kept internal to the OpenClaw stage
- Fabric integration for prompt-pattern routing
- local Ollama execution with request token tracking
- ElevenLabs playback inside ARCOS
- startup overlay and bundled greeting audio
- a 4-mode permission policy (`readonly` / `workspace-only` / `ask` / `unrestricted`) gating write/execute IPC; loosening it needs a yes in a native dialog
- Electron hardening in place: `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webSecurity`, allowlisted preload, validated IPC channels

> Hardening backlog (none structural) is tracked in
> [docs/ARCHITECTURE_REVIEW.md](docs/ARCHITECTURE_REVIEW.md), reconciled from
> [issue #1](https://github.com/ArcFlood/arcOS/issues/1). The Claude API key (C1) is now
> encrypted at rest.

## Runtime Dependencies

Required for the intended local stack:
- Node.js 20+
- Ollama
- OpenClaw
- Fabric

Optional but expected for the fuller ARCOS experience:
- ARC-Memory
- Obsidian vault for memory ingestion and write-back
- ElevenLabs API key for voice playback
- iSMC for local sensor telemetry in Hestia

Important architectural note:

If ARCOS is run without OpenClaw and Fabric, the app still functions, but it is not running the intended full orchestration path.

Roles:
- ARCOS: UI, orchestration surface, observability, and operator controls
- PAI core: base identity and response contract
- OpenClaw: gateway/orchestration analysis layer
- Fabric: prompt-skill / pattern layer
- Ollama: default local inference layer
- ARC-Memory: memory storage and retrieval layer

## Quick Start

```bash
git clone <repo-url>
cd arcos
npm install
```

Complete setup for the local sidecar stack:
- [docs/OPENCLAW_SETUP.md](docs/OPENCLAW_SETUP.md)

Then run:

```bash
# terminal 1
ollama serve

# terminal 2
npm run dev
```

Build the packaged app:

```bash
npm run build:dir
```

## OpenClaw Setup Assets

This repo includes safe template files for the OpenClaw sidecar workspace under:
- [openclaw-template](openclaw-template)

Included templates:
- [openclaw-template/openclaw.example.json](openclaw-template/openclaw.example.json)
- [openclaw-template/workspace/BOOTSTRAP.md](openclaw-template/workspace/BOOTSTRAP.md)
- [openclaw-template/workspace/ARCOS_RUNTIME.md](openclaw-template/workspace/ARCOS_RUNTIME.md)
- [openclaw-template/workspace/HOOKS.md](openclaw-template/workspace/HOOKS.md)
- [openclaw-template/workspace/AGENTS.md](openclaw-template/workspace/AGENTS.md)
- [openclaw-template/workspace/TOOLS.md](openclaw-template/workspace/TOOLS.md)
- [openclaw-template/workspace/IDENTITY.example.md](openclaw-template/workspace/IDENTITY.example.md)
- [openclaw-template/workspace/USER.example.md](openclaw-template/workspace/USER.example.md)
- [openclaw-template/workspace/SOUL.example.md](openclaw-template/workspace/SOUL.example.md)

Validation helper:
- [scripts/openclaw-boot.sh](scripts/openclaw-boot.sh)

Do not commit your real `~/.openclaw/openclaw.json`.

## Development Notes

Useful commands:

```bash
npm run dev
npm run demo
npm run build:dir
npm run typecheck
npm test
npm run lint
npm run test:demo
npm run format:check
npm run test:memory
npm run check:bundle
```

`npm install` copies a pre-push hook into `.git/hooks`, shared by every worktree. It runs lint, typecheck, `npm test`, the format check, the bundle check and `npm run test:memory`. Run `npm run prepare` after editing `.githooks/pre-push`. It needs [uv](https://docs.astral.sh/uv/). It checks the files on disk, so commit or set aside unfinished edits first. `git push --no-verify` skips it.

`npm run demo` opens the real interface in a browser with sample data, so no local service or API key is needed. Start a prompt with `demo:nofabric`, `demo:degraded` or `demo:error` to see those paths. Open the demo with `?demo=unknown`, `?demo=degraded` or `?demo=failed` in the address to see services in those states. Chats reset on reload. `npm run test:demo` needs Node 22.18 or later.

## Project Status

Implemented and usable:
- modular workspace pages and module presets
- Terminal rebuild around core chat flow
- request token tracking in Terminal and Routing
- Transparency event feed with lifecycle metadata
- Hestia local system telemetry module
- Dev Tools with error log, audit, repo state, and platform update checks
- Automation module with Hooks and Log tabs
- session history export and archive-to-memory flow
- memory hygiene scan for short/duplicate/low-value memory files
- startup greeting overlay
- direct ARCOS-hosted ElevenLabs playback
- main-process refactor out of a single `main.ts` god file
- canonical execution chain with degraded-with-warning per stage
- service watchdog with recovery recipes; daily audit engine
- Discord gateway integration with channel mapping
- detached panels and multi-window workspace transfer
- service monitor recovery obeys the permission policy; Ask mode refuses unattended starts
- one service state per service, shared by every screen; an unchecked service shows as unknown
- status marks that work without colour, status colour tokens readable in all eight themes, tooltips and icon buttons
- workspace notices with a severity (information, warning, error), errors first
- Services panel as one tile per service, with one button that checks every service
- per-request step results (Plan, Fabric, Model, Reply), taken from what that request reported
- a 24-column snap grid: drag any title bar to move or swap modules, drag any edge or corner (also past the opposite edge) to resize, or click a module's name for move and resize buttons; arrange by keyboard, undo with Option+Cmd+Z, Add and Tidy from the top bar, and older saved layouts converted on first open

Still under active refinement:
- visual workspace V1: the rest of the visual pass after the new grid ([capability map](spec/capability-map.md), [task list](tasks/todo.md))
- Terminal edge cases and queue behavior under heavy use
- Hestia widget polish and telemetry coverage
- the hardening backlog in [docs/ARCHITECTURE_REVIEW.md](docs/ARCHITECTURE_REVIEW.md) (C12, permission dialogs that name the action but not its content, is the highest open item)
- MCP server expansion
- automation workflow depth
- Learnings / CAPTURE system

See [PROGRESS.md](PROGRESS.md) for the full build log (phases P0–P23) and
[docs/ARCHITECTURE_REVIEW.md](docs/ARCHITECTURE_REVIEW.md) for the architecture
evaluation and open defect list.
