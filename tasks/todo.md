# Tasks: Demo Mode V1

Spec: [docs/SPEC-demo-mode.md](../docs/SPEC-demo-mode.md). Plan: [plan.html](plan.html).

## Task 1: The demo opens in a browser (M)

- [ ] `npm run demo` opens ARCOS with no Electron, showing Terminal, Routing and Transparency
- [ ] The fake API is typed as `Window['electron']`, and `npx tsc --noEmit` passes
- [ ] Every module opens without crashing the app
- Verify: type check; open each module in the browser; no console errors
- Files: `vite.config.ts`, `package.json`, `src/renderer/demo/fakeElectron.ts`
- Depends on: none

## Task 2: A normal prompt runs the full chain (S)

- [ ] The reply shows the thinking state, then streams in
- [ ] Transparency lists every chain stage, and Routing lists the request
- [ ] The Terminal `T` toggle streams a reply without the chain stages
- Verify: write `npm run test:demo` checks first and see them fail, then pass; send a prompt in the browser
- Files: `src/renderer/demo/fakeElectron.ts`, `src/renderer/demo/fakeElectron.check.ts`, `package.json`
- Depends on: Task 1

## Checkpoint: main flow

- [ ] Type check and tests pass, and a prompt works end to end in the browser

## Task 3: Failure scenarios (S)

- [ ] `demo:nofabric`, `demo:degraded` and `demo:error` each give the result in the spec
- [ ] A normal prompt sent after `demo:error` in the same Terminal succeeds
- [ ] Stopping a reply ends its stream
- Verify: failing checks first; run each scenario in the browser
- Files: `src/renderer/demo/fakeElectron.ts`, `src/renderer/demo/fakeElectron.check.ts`
- Depends on: Task 2

## Task 4: Prove it is isolated, and document it (S)

- [ ] The browser makes no requests except to the Vite dev server
- [ ] `npm run build:dir` succeeds and its output contains no demo code
- [ ] README lists `npm run demo`
- Verify: network log; search `dist` and `dist-electron` for a demo-only string; lint shows no new problems
- Files: `README.md`
- Depends on: Task 3

## Checkpoint: complete

- [ ] All seven success criteria in the spec are met
- [ ] Ready for `/review`
