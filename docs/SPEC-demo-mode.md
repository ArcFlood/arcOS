# Spec: Demo Mode — V1

Status: implemented

## Objective

`npm run demo` opens the real arcRelay interface in a normal browser with fake data.
It is for developing the UI without Electron, Ollama, OpenClaw, Fabric or an API key.

V1 makes three modules work fully: **Terminal**, **Routing** and **Transparency**.

## How it works

The renderer reaches the outside world only through `window.electron`. Demo mode
replaces that one object. No component, store or service changes.

```mermaid
flowchart LR
  UI[Real arcRelay renderer] --> API[window.electron]
  API -->|npm run dev| P[preload and main process] --> S[Ollama, OpenClaw, Fabric]
  API -->|npm run demo| F[fake API] --> D[sample data in memory]
```

In demo mode, Vite leaves out the Electron plugins and adds a script tag that loads
the fake API before `main.tsx`. The app never imports the fake, so it cannot
end up in a normal build.

## What you see

The demo opens with this layout. You can rearrange it like any workspace, and the
browser remembers the change.

| Terminal (2 columns wide) | Routing | Transparency |
|---|---|---|
| Type a prompt. Thinking state, then a streamed reply. | Chosen tier, reason and token use for each request | Live event for each stage of the chain |

A word in the prompt selects the scenario. Any other prompt runs the first one.

| Prompt contains | Result |
|---|---|
| anything else | Full chain: PAI core, OpenClaw, Fabric, Response Composer, model |
| `demo:nofabric` | OpenClaw succeeds and skips Fabric |
| `demo:degraded` | OpenClaw analysis fails; the chain continues with a warning |
| `demo:error` | The model stream fails partway through the reply |

The Terminal `T` toggle (direct to model) also works, because it uses the same API.

## Tech Stack

Existing stack only: Vite 6, React 18, TypeScript 5.6. No new dependencies.

## Commands

```bash
npm ci                 # needed first: node_modules is not installed
npm run demo           # new
npm run test:demo      # new: Node's built-in test runner (Node 22.18+)
npm run lint
npx tsc --noEmit
npm run build:dir      # must behave as before
```

## Project Structure

```
vite.config.ts                           demo mode: no Electron plugins, inject the fake
package.json                             demo and test:demo scripts
src/renderer/demo/fakeElectron.ts        the fake API and sample data
src/renderer/demo/fakeElectron.check.ts   scenario tests
README.md                                one line under Development Notes
```

## Code Style

Match the repo: no semicolons, single quotes, two-space indent. The fake is typed
against the real API, so a newly required method fails the type check until the
fake has it.

```ts
export const fakeElectron: Window['electron'] = {
  ollamaListModels: async () => ({ success: true, models: ['qwen3:14b'] }),
  // ...
}
```

## Testing Strategy

- **Types:** `tsc` checks the fake against `electron.d.ts`.
- **Unit:** each scenario emits the right stream events in order, abort stops a
  stream, and saved settings can be read back.
- **Browser:** run every scenario in the table, check the three modules, and confirm
  the console has no errors.

## Boundaries

- **Always:** keep all fake data inside `src/renderer/demo/`; use invented sample data.
- **Ask first:** changing any existing component, store or service; adding a dependency.
- **Never:** contact a real service; read or write the real arcRelay database, vault or
  API key; include the fake in a packaged build.

## Success Criteria

1. With no local services running, `npm run demo` opens arcRelay in a browser showing
   Terminal, Routing and Transparency.
2. A normal prompt shows thinking, streams a reply, and adds entries to Routing and
   Transparency for every chain stage.
3. Each `demo:` scenario produces the result in the table.
4. Opening every other module does not crash the app. They may show empty states.
5. The page makes no network requests except to the Vite dev server.
6. Lint reports no new problems, and type check and tests pass.
7. `npm run build:dir` output contains no demo code.

## Out of Scope (Deferred)

- Sample data for Hestia, Services, Memory Search and History: not selected for V1.
- A hosted or shareable demo: the audience is development only.
- Saving chats across page reloads: in-memory data gives a clean start each time.
- Detached windows, voice playback and Discord: these need Electron or real accounts.

## Open Questions

None.
