# Tasks: Visual workspace V1

Specs: [capability map](../spec/capability-map.md). Plan: [plan.html](plan.html).

Every task: failing test first, then build, then `npm run precommit`.

# Pull request 1: Status visuals

Spec: [SPEC-status-visuals.md](../spec/SPEC-status-visuals.md)

## Task 1: Make screen tests run (S)

- [x] Tests for components, keys and focus run with `npm test`; today files ending `.test.tsx` are skipped without a word
- [x] One component test is seen failing, then passing
- Verify: `npm test` lists the new file
- Files: `package.json`, `package-lock.json`, `vitest.config.ts`, `src/renderer/components/workspace/WorkspaceTopBar.test.tsx`
- Depends on: none

## Task 2: Count today's words per panel (S)

- [x] A page script counts visible words per panel in the demo, leaving out tooltips, closed menus and screen-reader text
- [x] The count for `main` is saved, with the Transparency feed cleared
- [x] It opens all panels from one fixed old-style layout, so it still works after the grid changes
- Verify: Run it twice in the browser: same numbers. No new package
- Files: `scripts/count-words.js`, `spec/word-baseline.json`
- Depends on: none

## Task 3: Give status colours their own tokens (M)

- [x] Personal colours never change a status colour
- [x] A test proves 3:1 for marks and 4.5:1 for text on every panel background in all eight themes
- [x] Inactive Terminals are no longer faded
- [x] With reduced motion on, nothing animates
- Verify: New contrast test fails first; look at all themes
- Files: `src/renderer/index.css`, `tailwind.config.js`, `src/renderer/App.tsx`, `src/renderer/components/workspace/WorkspaceShell.tsx`, `src/renderer/themeColors.test.ts`
- Depends on: none

## Task 4: Draw the eight status marks (S)

- [x] Each state has its own outline and a name for screen readers
- [x] A grey sheet shows all eight at 14 px, normal and Retina
- Verify: **You approve the grey sheet** before any panel uses the marks
- Files: `package.json`, `src/renderer/components/visual/StatusMark.tsx`, `src/renderer/components/visual/icons.ts`, `src/renderer/components/visual/StatusMark.test.tsx`, `package-lock.json`
- Depends on: Task 1, Task 3

## Checkpoint after Task 4

- [x] You approve the grey sheet

## Task 5: Tooltips and icon buttons (M)

- [x] Opens on hover and keyboard focus, and is never clipped by a module
- [x] One Escape closes one thing: unsaved Settings edits survive it
- [x] A disabled button can be focused and says why it is disabled
- Verify: Component tests; try it by mouse and keyboard
- Files: `src/renderer/components/visual/Tooltip.tsx`, `src/renderer/components/visual/IconButton.tsx`, `src/renderer/components/visual/escapeOrder.ts`, `src/renderer/components/Layout.tsx`, `src/renderer/components/visual/Tooltip.test.tsx`
- Depends on: Task 4

## Task 6: Checks that failed stop looking like "stopped" (M)

- [x] Main reports running, not running or could not check, with the reason
- [x] A stop counts only after a new check confirms it
- Verify: Failing tests first, for each of the four services
- Files: `src/main/services/serviceControl.ts`, `src/main/services/serviceControl.test.ts`, `src/renderer/electron.d.ts`, `src/renderer/demo/fakeElectron.ts`
- Depends on: none

## Task 7: Monitor updates survive closing a panel (S)

- [x] Closing Services no longer silences the rest of the window
- [x] A reopened window gets updates again
- Verify: Failing test first
- Files: `src/main/watchdog/serviceWatchdog.ts`, `src/main/watchdog/subscribers.test.ts`, `src/main/main.ts`
- Depends on: none

## Task 8: One true state per service (M)

- [x] Never checked is `unknown`, and a start error stays until resolved
- [x] A failed model list is not "no models"
- [x] The feed gets an entry only when a service changes
- [x] All six services are covered, including Claude and Voice
- [x] The check and the monitor are compared in one place: the newer wins, and a restart is `busy`
- Verify: State table tested row by row; 20 idle minutes add no entries
- Files: `src/renderer/stores/serviceStore.ts`, `src/renderer/stores/types.ts`, `src/renderer/services/serviceState.ts`, `src/renderer/services/serviceState.test.ts`, `src/renderer/hooks/useAppBootstrap.ts`
- Depends on: Task 6, Task 7

## Task 9: Request steps tell the truth (M)

- [x] Plan, Fabric, Model and Reply each show that request's own result
- [x] Mode comes from the latest request only
- [x] Each request has its own id, including the direct-to-model path
- Verify: Tests for complete, skipped, degraded and failed requests
- Files: `src/renderer/services/canonicalChainService.ts`, `src/renderer/stores/traceStore.ts`, `src/renderer/services/flowSteps.ts`, `src/renderer/services/flowSteps.test.ts`, `src/renderer/components/MessageInput.tsx`
- Depends on: Task 8

## Checkpoint after Task 9

- [ ] Services and requests tell the truth

## Task 10: Notices have a severity (S)

- [x] "Created page" is information, not a fault
- [x] Clearing notices also clears old panel failures
- Verify: Store tests
- Files: `src/renderer/stores/workspaceStore.ts`, `src/renderer/components/workspace/WorkspaceShell.tsx`, `src/renderer/stores/workspaceStore.test.ts`
- Depends on: none

## Task 11: Gauge, meter and request flow (S)

- [x] Handles zero, missing and over-limit values
- [x] Exact numbers stay visible
- Verify: Tests for each edge value
- Files: `src/renderer/components/visual/Gauge.tsx`, `src/renderer/components/visual/RequestFlow.tsx`, `src/renderer/components/visual/gaugeValue.ts`, `src/renderer/components/visual/gaugeValue.test.ts`
- Depends on: Task 4, Task 9

## Checkpoint after Task 11

- [ ] Shared parts ready

## Task 12: Demo can show every state (M)

- [x] `?demo=unknown`, `degraded` and `failed` work, including monitor data
- [x] The demo check runs before each push and in CI
- Verify: `npm run test:demo`; open each one
- Files: `src/renderer/demo/fakeElectron.ts`, `src/renderer/demo/fakeElectron.check.ts`, `.githooks/pre-push`, `.github/workflows/ci.yml`
- Depends on: Task 8

## Task 13: Services panel, the first real use (M)

- [x] One tile per service with mark, name, controls and monitor state
- [x] Words fall by half; errors and warnings stay visible
- [x] Lint bans `title=`, direct icon imports and window breakpoints in converted files, without switching off today's rule
- [x] The old dot that pulses while healthy is deleted
- Verify: All four demo states at three widths
- Files: `src/renderer/components/workspace/ServicePanel.tsx`, `src/renderer/components/services/ServiceCard.tsx`, `.eslintrc.cjs`, `src/renderer/lintRules.test.ts`, `src/renderer/components/services/StatusIndicator.tsx`
- Depends on: Task 5, Task 7, Task 8, Task 12

## Checkpoint after Task 13

- [ ] Pull request 1: review, `/a11y`, `/ship-checklist`

# Pull request 2: Snap grid

Spec: [SPEC-workspace-dock.md](../spec/SPEC-workspace-dock.md)

## Task 14: Grid maths (M)

- [x] Crossing, pushing, swapping, Tidy and first gap match the spec
- [x] 1,000s of random drags: no overlap, nothing lost, nothing off the sides
- Verify: Property tests, seen failing first
- Files: `src/renderer/workspace/gridGeometry.ts`, `src/renderer/workspace/gridGeometry.test.ts`
- Depends on: none

## Task 15: Convert saved layouts (M)

- [x] Every 1×1 to 8×8 layout converts with nothing lost
- [x] Damaged entries never affect the rest
- [x] The old data is never written to
- Verify: **You review this one: it changes stored data.** Also run on a copy of your real layout
- Files: `src/renderer/workspace/layoutStorage.ts`, `src/renderer/workspace/layoutStorage.test.ts`
- Depends on: Task 14

## Checkpoint after Task 15

- [x] You review the layout conversion

## Task 16: Switch the workspace to the new grid (L)

- [x] Your pages open in the new grid, with the same arrangement
- [x] A new module always finds a place and scrolls into view; the "grid is full" alert is gone
- [x] Rows and Columns steppers and the button in every empty cell are gone, and the old handles already use the new grid maths
- Verify: Store tests, updated demo check; open the demo with an old saved layout. Larger than the rest because these files must change together
- Files: `src/renderer/stores/workspaceStore.ts`, `src/renderer/stores/workspaceStore.test.ts`, `src/renderer/workspace/types.ts`, `src/renderer/workspace/presets.ts`, `src/renderer/components/workspace/WorkspaceShell.tsx`, `src/renderer/components/workspace/WorkspaceTopBar.tsx`, `src/renderer/components/Layout.tsx`, `src/renderer/demo/fakeElectron.ts`, `src/renderer/demo/fakeElectron.check.ts`
- Depends on: Task 10, Task 15

## Task 17: Unreadable data and layout files (M)

- [x] If nothing can be read, arcRelay offers Try again or Start empty, and saves nothing before that
- [x] Skipped entries are named
- [x] Exports are version 2; version 1 files are converted on import
- Verify: Tests with damaged data and with both file versions
- Files: `src/renderer/stores/workspaceStore.ts`, `src/renderer/stores/workspaceStore.test.ts`, `src/renderer/workspace/layoutStorage.ts`, `src/renderer/components/workspace/LayoutRecovery.tsx`, `src/renderer/components/workspace/WorkspaceShell.tsx`
- Depends on: Task 16

## Checkpoint after Task 17

- [ ] Old layouts, damaged data and layout files all open

## Task 18: Drag to move, swap and resize (M)

- [x] Whole title bar moves; all edges and corners resize; right corner crosses to the left
- [x] The module follows the pointer and an outline shows the landing spot
- [x] A Terminal keeps its draft, scroll and running reply
- [x] Dragging near the top or bottom edge scrolls the page
- Verify: Component tests; drag every handle in a full window
- Files: `src/renderer/hooks/useGridGesture.ts`, `src/renderer/hooks/useGridGesture.test.tsx`, `src/renderer/components/workspace/GridModule.tsx`, `src/renderer/components/workspace/WorkspaceShell.tsx`
- Depends on: Task 1, Task 16

## Checkpoint after Task 18

- [ ] The drag you asked for works in the app

## Task 19: Cancel and undo (M)

- [x] Escape, lost pointer or any other layout change restores the start
- [x] Undo never adds or removes a Terminal, or changes a chat or title
- [x] Reset, opening a saved layout and importing clear the page's undo steps (spec: deferred from Task 24)
- Verify: Tests for New Terminal, next page and module shortcuts during a drag
- Files: `src/renderer/stores/workspaceStore.ts`, `src/renderer/workspace/undo.ts`, `src/renderer/workspace/undo.test.ts`, `src/renderer/hooks/useGridGesture.ts`
- Depends on: Task 18

## Task 20: Undo button and menu item (S)

- [x] The top bar button and Option+Cmd+Z undo the last layout change
- [x] Cmd+Z still undoes typing
- Verify: In the real app: the demo has no native menu
- Files: `src/main/windows/appMenu.ts`, `src/preload/preload.ts`, `src/renderer/components/visual/icons.ts`, `src/renderer/components/workspace/WorkspaceTopBar.tsx`
- Depends on: Task 19

## Task 21: Arrange by keyboard (M)

- [x] Enter, arrows, Shift+arrows, Enter or Escape do everything the mouse can
- [x] Focus is never lost when a module appears or goes
- [x] Settings refuses shortcuts arcRelay already uses
- [x] Each result is announced to screen readers
- Verify: Component tests for each key; try it with VoiceOver
- Files: `src/renderer/hooks/useGridGesture.ts`, `src/renderer/components/workspace/GridModule.tsx`, `src/renderer/components/Layout.tsx`, `src/renderer/components/settings/SettingsPanel.tsx`, `src/renderer/hooks/useGridGesture.test.tsx`
- Depends on: Task 19

## Checkpoint after Task 21

- [ ] Full arranging by mouse and keyboard

## Task 22: Add and Tidy (M)

- [x] One searchable Add list, plus "+" on empty space
- [x] Tidy closes gaps
- Verify: Add, tidy and undo in the demo
- Files: `src/renderer/components/workspace/AddModuleMenu.tsx`, `src/renderer/components/workspace/WorkspaceTopBar.tsx`, `src/renderer/components/workspace/WorkspaceShell.tsx`
- Depends on: Task 5, Task 20

## Task 23: Detached windows stop overwriting (M)

- [x] A detached window never saves an old layout over a new one
- [x] Windows never jump to the front while you work
- [x] Re-docking always succeeds
- Verify: Tests first; then two windows in the real app
- Files: `src/renderer/components/Layout.tsx`, `src/renderer/components/workspace/DetachedPanelWindow.tsx`, `src/renderer/stores/workspaceStore.ts`, `src/main/windows/windowManager.ts`, `src/main/windows/windowManager.test.ts`
- Depends on: Task 16

## Task 24: Check files and ask before replacing (S)

- [x] Files are checked field by field, and a bad one gives a reason
- [x] Reset, open and import ask before replacing a page
- Verify: Tests with broken files; cancel each question
- Files: `src/renderer/workspace/layoutStorage.ts`, `src/renderer/stores/workspaceStore.ts`, `src/renderer/workspace/confirmReset.ts`, `src/renderer/components/workspace/WorkspaceTopBar.tsx`
- Depends on: Task 17

## Task 25: Hestia uses the same grid (M)

- [x] Widgets resize and never overlap
- [x] Saved widget choices are kept
- Verify: Conversion test with nine overlapping widgets
- Files: `src/renderer/components/workspace/HestiaPanel.tsx`, `src/renderer/workspace/hestiaLayout.ts`, `src/renderer/workspace/hestiaLayout.test.ts`
- Depends on: Task 18

## Checkpoint after Task 25

- [ ] Pull request 2: real app run, 60 frames a second, review, `/a11y`, `/ship-checklist`

# Pull request 3: Panels

Spec: [SPEC-visual-panels.md](../spec/SPEC-visual-panels.md)

Every task here also runs `scripts/count-words.js` and meets its panel's target, lists the sentences it removed, and adds its files to the lint rules in `.eslintrc.cjs`.

## Task 26: Top bar and health strip (M)

- [x] Six services, each with a popover: what was checked, the fix, and controls
- [ ] Hover and clicks work in the real app, where the bar also drags the window
- [x] Detached panels with partial data say "this window only"
- Verify: Four demo states, then Electron
- Files: `src/renderer/components/workspace/WorkspaceTopBar.tsx`, `src/renderer/components/workspace/HealthStrip.tsx`, `src/renderer/components/workspace/HealthStrip.test.tsx`, `src/renderer/components/workspace/DetachedPanelWindow.tsx`
- Depends on: Task 8, Task 22, Task 23

## Task 27: Terminal (M)

- [x] Idle, busy, done and failed look different
- [x] Token meter; queue count only on its own chat
- Verify: Send normal, degraded and failed requests
- Files: `src/renderer/components/ChatArea.tsx`, `src/renderer/components/MessageInput.tsx`, `src/renderer/components/messages/AssistantMessage.tsx`, `src/renderer/components/messages/CopyButton.tsx`, `src/renderer/utils/routing.ts`
- Depends on: Task 11

## Task 28: Routing and Transparency (M)

- [x] Request flow, budget gauge and token meter
- [x] Feed is a timeline; errors and next steps stay open
- [x] The fixed "confidence" number is gone
- [x] History no longer shows it either; old logs still open
- Verify: Four demo states at three widths
- Files: `src/renderer/components/workspace/RoutingPanel.tsx`, `src/renderer/components/workspace/TracePanel.tsx`, `src/renderer/components/workspace/HistoryPanel.tsx`
- Depends on: Task 11

## Checkpoint after Task 28

- [ ] Main screens done: you look before the rest follow

## Task 29: Prompt Inspector (M)

- [x] One bar shows what fills the prompt, marked as an estimate
- [x] The "Extended Thinking" line and its unused setting are gone, and old settings still load
- Verify: Settings test with an old saved file; demo
- Files: `src/renderer/components/workspace/PromptInspectorPanel.tsx`, `src/renderer/stores/settingsStore.ts`, `src/renderer/stores/types.ts`, `src/renderer/components/MessageInput.tsx`, `src/renderer/services/chatService.ts`
- Depends on: Task 11

## Task 30: Analytics and Weekly Digest (M)

- [x] Daily and per-model spend bars
- [x] `$0.500m` is fixed once, in the shared money helper
- [x] "This week" counts this week, not everything loaded
- Verify: Tests for money text and week totals
- Files: `src/renderer/components/cost/AnalyticsPanel.tsx`, `src/renderer/components/history/WeeklyDigest.tsx`, `src/renderer/utils/formatCurrency.ts`, `src/renderer/utils/formatCurrency.test.ts`, `src/renderer/stores/costStore.ts`
- Depends on: Task 11

## Task 31: Tools (M)

- [x] A sample list is labelled when Fabric is missing
- [x] Install plugin works here
- Verify: Fabric present and missing
- Files: `src/renderer/components/workspace/ToolsPanel.tsx`, `src/renderer/stores/toolExecutionStore.ts`
- Depends on: Task 13

## Checkpoint after Task 31

- [ ] Screens checked in four states

## Task 32: Memory and History (M)

- [x] Dash, not 0, when offline
- [x] Empty, loading and failed look different
- Verify: Each state in the demo
- Files: `src/renderer/components/workspace/MemoryWorkspacePanel.tsx`, `src/renderer/components/memory/MemoryPanel.tsx`, `src/renderer/components/workspace/HistoryPanel.tsx`, `src/renderer/components/history/SessionHistoryPanel.tsx`
- Depends on: Task 13

## Task 33: Automation and Discord (M)

- [x] Hooks show as declared, not as running
- [x] Failed sends show an error; unsaved settings are marked
- Verify: Demo data for both
- Files: `src/renderer/components/workspace/HooksPanel.tsx`, `src/renderer/components/workspace/DiscordPanel.tsx`, `src/renderer/demo/fakeElectron.ts`
- Depends on: Task 13

## Task 34: Dev Tools, audits and updates (M)

- [x] No repository reads as not checked, never as clean
- [x] Installed is never shown as up to date
- Verify: Tests for missing repository and failed git
- Files: `src/renderer/components/workspace/CodingRuntimePanel.tsx`, `src/renderer/components/workspace/AuditPanel.tsx`, `src/renderer/components/workspace/PlatformUpdatesPanel.tsx`, `src/main/services/codingRuntimeStatus.ts`, `src/renderer/demo/fakeElectron.ts`
- Depends on: Task 13

## Checkpoint after Task 34

- [ ] Screens checked in four states

## Task 35: Hestia gauges (M)

- [x] A failed reading never draws a gauge
- [x] Old readings show their age
- Verify: Normal, waiting and failed readings
- Files: `src/renderer/components/workspace/HestiaPanel.tsx`, `src/renderer/demo/fakeElectron.ts`
- Depends on: Task 11, Task 25

## Task 36: Models (M)

- [x] Complete only when Ollama confirms it; refusals are shown
- [x] Delete asks first
- Verify: Failing tests first for early end and refusal
- Files: `src/renderer/components/models/ModelManager.tsx`, `src/main/ipc/modelStreamingIpc.ts`, `src/main/ipc/ipc.test.ts`
- Depends on: Task 13

## Task 37: Settings (M)

- [x] Icon tabs, swatches, key caps and an unsaved mark
- [x] Routing style returns; Haiku and Opus are listed
- [x] Reset and Clear key ask first
- [x] The "Start Ollama automatically" switch is gone
- [x] A colour that is too faint gives a warning
- Verify: Change, cancel and save each kind of setting
- Files: `src/renderer/components/settings/SettingsPanel.tsx`, `src/renderer/components/settings/ApiKeyInput.tsx`, `src/renderer/stores/settingsStore.ts`, `src/renderer/stores/types.ts`
- Depends on: Task 13

## Task 38: Error Log, bug report and small screens (M)

- [x] Saved on this computer is not called submitted
- [x] Recovery steps name commands that exist
- [x] Level marks filter the log; Clear asks first
- Verify: Tests for both bug report results
- Files: `src/renderer/components/debug/ErrorLogPanel.tsx`, `src/renderer/components/debug/BugReportDialog.tsx`, `src/renderer/components/StartupSequence.tsx`, `src/renderer/components/workspace/PanelErrorBoundary.tsx`, `src/main/watchdog/recoveryRecipes.ts`
- Depends on: Task 13

## Task 39: Remove what nothing uses (S)

- [x] Six unused components are deleted
- [x] Word targets are met, and every removed sentence is mapped
- [x] The lint rules cover every component folder
- Verify: Word script against the baseline; full checks
- Files: `src/renderer/components/patterns/PatternSelector.tsx`, `src/renderer/components/plugins/PluginPicker.tsx`, `src/renderer/components/models/{ModelDropdown,ModelSelector,RoutingIndicator}.tsx`, `src/renderer/components/cost/CostIndicator.tsx`, `.eslintrc.cjs`, `src/renderer/lintRules.test.ts`
- Depends on: Task 27, Task 28, Task 29, Task 30, Task 31, Task 32, Task 33, Task 34, Task 35, Task 36, Task 37, Task 38

## Checkpoint after Task 39

- [ ] Pull request 3: review, `/a11y`, `/ship-checklist`
