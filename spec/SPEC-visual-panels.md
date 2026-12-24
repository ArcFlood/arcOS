# Spec: Visual panels — V1

Module `visual-panels` in the [capability map](capability-map.md). Uses the parts in
[SPEC-status-visuals.md](SPEC-status-visuals.md).

## Objective

Every screen shows its state in shapes, icons and gauges first. Explanations wait in tooltips. No information is lost.

## Rules

1. **Explanation** becomes a tooltip on the thing it explains.
2. **Status** becomes a `StatusMark` beside its name.
3. **Number with a real limit** becomes a gauge, with the number still visible. No limit means no gauge.
4. **Common action** (refresh, copy, open, clear) becomes an icon button. An action that starts work or deletes something
   keeps its word.
5. **Said twice** is said once.
6. **Empty, loading and failed** are three different displays, everywhere.

These always stay as visible text, at every width: errors and how to fix them, the next step for anything in `setup` or
`unknown`, words that change what a number means (estimate, sample, this window only, age), warnings before deleting,
permission and privacy statements, and anything the person or a model wrote. Names of services, models, panels and pages
also stay.

A tooltip never holds the only copy of something needed to act. Tooltips attach to controls, or to one info button per
section, so they work by keyboard without making every mark a tab stop.

## Screens

The table lists changes, not full contents. Every control on a screen today stays unless this spec names it as removed. That
includes the Routing model choices, and Recent Tool Runs with Stop in Services.

| Screen | Main change |
|---|---|
| Top bar | Health strip for six services. Clicking one opens a small popover, never a module: mark, what was checked and when, the fix, Check now, and Start and Stop where arcRelay can do that. Claude and Voice open their settings. Pages, Layouts, Add, Undo, Tidy and Settings become icons, with the page name kept. Re-dock All moves into Layouts |
| Terminal | Status mark that separates idle, busy, done and failed (today idle and offline are also green). Token meter. Queue count on its own chat only. Emoji become icons |
| Routing | Request flow, 30-day budget gauge, token meter, connection marks. Recent choices show model, request, cost; the reason is in a tooltip |
| Transparency | Request flow, then a timeline of marks. Filter becomes a four-step control. Errors and next steps stay open |
| Services | A tile per service with mark, name and controls. Monitor state merges into the same tile |
| Tools | Pattern list with search, one run area. A sample list is labelled when Fabric is missing |
| Prompt Inspector | One stacked bar of what fills the prompt, marked as an estimate. Warning when the real prompt was not found |
| Memory | Count tiles, index mark and age. Dash, not 0, when offline |
| History, Session History | Icon tabs. Token meter per routing entry |
| Analytics | Budget gauges, daily spend bars, spend by model |
| Automation | Event marks. Hooks shown as "declared", because arcRelay does not know if they run |
| Discord | Sign-in mark, eye icon for watched channels, saved or unsaved mark. Failed sends show an error |
| Dev Tools | Branch with ahead and behind arrows, one bar for changed files, seven audit marks with the age of the report |
| Platform Updates | "Installed, not compared with the latest version", never a plain check |
| Hestia | Gauges only when the reading succeeded, with the age of the reading |
| Models | Download progress, size, one "in use" mark. Delete asks first |
| Settings | Icon tabs, swatches for colours, key caps for shortcuts. Unsaved mark. Reset and Clear key ask first |
| Error Log | Level shapes that also work as filters. Clear asks first, because it empties the file |
| Bug Report, Weekly Digest, start screen, panel errors, detached windows | Same rules |

### Numbers that will not become gauges

Routing "confidence" is a fixed number in the code (1 or 0.72), not a measurement, so it is removed. Network speed and
memory counts have no limit.

### Text that is wrong today and gets corrected

- "This week" totals in Weekly Digest that count everything loaded.
- `$0.500m` for half a tenth of a cent, which reads as millions. It becomes `<$0.01`, with the exact amount in the tooltip.
- "Submitted" for a bug report that was only saved on this computer.
- "Complete" for a model download that ended early or that Ollama refused. A download refused by the permission policy, which
  today stays on "Starting download..." for good, shows the refusal.
- Recovery instructions for Memory and OpenClaw that name a wrong command or a start that does not happen.
- "Start Ollama automatically" in Settings, a switch that does nothing. It is removed.
- "Extended Thinking" in Prompt Inspector, a line that says "Disabled" although arcRelay always asks local models to think. It is
  removed, with its unused setting.

### Deleted

`PatternSelector`, `PluginPicker`, `ModelDropdown`, `ModelSelector`, `RoutingIndicator` and `CostIndicator` are not used by
any screen. Two things in them have no other home, so they move first:

- "Install plugin" moves to Tools.
- Routing style (cost first, balanced, quality first) moves to Settings. It still affects which model answers, but nothing on
  screen can change it today. The mode list there also gains the missing Haiku and Opus choices.

## Layout

Modules can be as narrow as 3 columns. Each panel responds to its own width, not the window's:

- **Narrow:** marks and icons, with names cut off only where a tooltip gives the full name.
- **Medium:** marks with names.
- **Wide:** adds details such as reasons and times.

Nothing overlaps or is cut off without a way to read it.

## Testing

- State and text decisions are pure functions with tests.
- Each panel is viewed in the demo at three widths, in the normal, unknown, degraded and failed states, with screenshots in
  the pull request.
- The lint rule against window breakpoints in panels extends to every converted folder.
- Top bar hover, clicks and tooltips are checked in the Electron app. The bar also drags the window, which can swallow them,
  and the browser demo cannot show that.
- An accessibility audit (`/a11y`) runs before shipping.

## Success criteria

1. Visible words fall by at least half in each panel that has 90 or more today, and do not rise in the others. A script counts
   them in the demo with every panel open and the Transparency feed cleared. First count, on `main` at `7c63d8c`, with the
   feed not cleared:

   | Panel | Words | Panel | Words |
   |---|---|---|---|
   | Transparency | 486 | Prompt Inspector | 95 |
   | Dev Tools | 232 | Memory Search | 39 |
   | Hestia | 152 | Analytics | 35 |
   | Tools | 146 | History | 18 |
   | Routing | 139 | Discord | 15 |
   | Services | 99 | Automation | 10 |

   Total 1,466. The count to compare with is 1,065, in `word-baseline.json`: same screens, feed cleared, hidden text left out.
2. A checklist in the pull request maps every removed sentence to its tooltip, its mark, or "duplicate of".
3. With the `fabric` command missing or returning an error, a person can name the broken service from the top bar without
   opening a panel.
4. No state marked `unknown`, loading or failed is ever drawn as `working` or `off`.
5. Every icon-only control has a name a screen reader can read.

## Out of scope

- New data, such as plugin usage or live model load.
- Changing what the app does, apart from the corrections above.
- Translation.
