# Capability map: Visual workspace

Status: approved 2026-12-20 with the snap grid. Changed since approval: no layout library (see below).
Prototype: [visual-workspace-mockup.html](visual-workspace-mockup.html) (throwaway, never ships).

| Module id | Responsibility | Depends on | Spec |
|---|---|---|---|
| `status-visuals` | Shared status mark, icon, tooltip, gauge and request flow, plus the data fixes that make a status true | none | [SPEC-status-visuals.md](SPEC-status-visuals.md) |
| `workspace-dock` | Snap grid: move, resize, undo, keyboard use, conversion of saved layouts | `status-visuals` (tooltip, icons) | [SPEC-workspace-dock.md](SPEC-workspace-dock.md) |
| `visual-panels` | Top bar and every screen rebuilt from the shared parts | `status-visuals` | [SPEC-visual-panels.md](SPEC-visual-panels.md) |

Build order: `status-visuals`, `workspace-dock`, `visual-panels`. Each ships as its own pull request.

## Why no layout library

The right corner must be able to cross the left edge and carry on. `react-grid-layout` 3.1.0 and `gridstack` 14.1.1 both
hold the opposite edge still and stop at the minimum size. Working around that means writing the pointer, preview, cancel
and keyboard code anyway, so a library would supply only the push-down step. That step is a few lines, and the current
grid code is already our own.

The only new dependency in the app is `lucide-react` 1.94.0 (ISC, React 16 to 19) for icons. Testing also needs `jsdom` and
`@testing-library/react`, which never ship.
