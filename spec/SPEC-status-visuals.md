# Spec: Status visuals — V1

Module `status-visuals` in the [capability map](capability-map.md).

## Objective

A person can tell what is working, what is not and what is unknown without reading a sentence. The visuals never claim
more than the app knows.

## Parts

One folder, `src/renderer/components/visual/`, holds every shared part. Nothing else draws a status or a tooltip.

| Part | Job |
|---|---|
| `StatusMark` | One shape and colour per state, with a text name for screen readers |
| `Tooltip` | Opens on hover and on keyboard focus. First one waits 400 ms, the next is instant while browsing. Stays open while the pointer is over it. Drawn in a portal, because modules clip their content |
| `IconButton` | Icon, required label, tooltip. When disabled, it stays focusable and the tooltip says why |
| `Gauge`, `Meter` | A number with a real limit. Exact numbers stay visible beside it. Handles zero, missing and over-limit values |
| `RequestFlow` | Plan, Fabric, Model, Reply, with the result of each step |
| `icons.ts` | The only file that imports `lucide-react`, one named import per icon |

### States

| State | Shape | Colour token | Meaning |
|---|---|---|---|
| `working` | Filled circle, check | ok | Checked, and it responded |
| `warning` | Filled triangle | warning | Responded, with a problem |
| `failed` | Filled octagon, cross | danger | An action or check failed |
| `busy` | Half-filled ring | busy | In progress |
| `off` | Open circle, dash | muted | Checked, and not running |
| `setup` | Open rounded square, plus | muted | Needs a key or a setting |
| `unknown` | Question mark, no outline | muted | Not checked yet, or the check itself could not run |
| `skipped` | Arrow, no outline | muted | Deliberately not run |

A value kept after a failed refresh also gets a small clock and its age.

Status colours get their own tokens, which personal colours never overwrite. Today the person's secondary accent colour
replaces `--arcrelay-warning` (`App.tsx:24`), and model tiers reuse the success and warning colours. Both stop.

### Escape

One press closes one thing, innermost first: a drag, a tooltip, a menu, then a panel. Today any Escape also closes Settings
and throws away unsaved edits.

## Data fixes that must come first

Without these, a visual would be wrong. Each gets a failing test before the fix.

| Today | Change |
|---|---|
| A service that was never checked looks stopped | Record when it was last checked. No time means `unknown` |
| A check that times out or cannot run is reported as "not running" | Main returns running, not running or could not check, with the reason. "Could not check" becomes `unknown` |
| A refused or failed stop is shown as stopped, and main reports success even when nothing stopped | Check again after a stop. Show `off` only if that check finds it stopped. Main looks for the command arcRelay really starts |
| A start error disappears at the next 30 s poll | Keep it until the service is seen running or is started again |
| Starting, stopping and checking look the same, so marks would blink every 30 s | Separate them. A routine check keeps the last mark |
| A failed model list looks like "no models" | Keep "list failed" apart from "none installed" |
| Each poll writes four entries to the Transparency feed, hiding real requests. Mode stays "Degraded" while any old warning is in the feed | Write an entry only when a service changes state. Take Mode from the latest request, never from service checks |
| "OpenClaw" and "Fabric" can show success when the step failed or only got ready | Take each step's result from the request's own outcome |
| Closing the Services panel cuts off monitor updates for the whole window | Count subscribers |
| Workspace notices have no severity, so "Created page" looks like a fault | Add info, warning and error |

## What each service may claim

When the service check and the monitor disagree, the newer result wins.

| Service | Result and state | Never claim |
|---|---|---|
| OpenClaw | Responded: `working`. Not running: `off` | Analysis works |
| Fabric | Command works: `working`. Not installed: `setup`. Returned an error: `failed` | Online |
| Ollama | Model list answered: `working`, with the number of chat models. Process found but no answer, or no chat model: `warning`. Not running: `off` | Model loaded |
| Claude | No key: `setup`. Key saved: a key icon and "Key saved, not tested", no status mark | Connected |
| Memory | Responded: `working`. Not running: `off` | Number of notes, unless the index status was read |
| Voice | Same as Claude, for its key and voice | Ready to speak |

For any of them, a failed start or stop is `failed`, and a monitor restart in progress is `busy`.

## Testing

- Vitest, beside the code. Pure functions decide the state and text (`serviceState.ts`, `gaugeValue.ts`, `flowSteps.ts`),
  and the components only draw them. Every state in the tables has a case, including loading, failed and missing.
- A lint rule bans `title=` and importing `lucide-react` outside `components/visual/`. Its message names the part to use.
  The ban covers each folder once it has been converted.
- Demo data gains the missing states, so each can be looked at: `?demo=unknown`, `?demo=degraded`, `?demo=failed`.

## Code style

```tsx
<IconButton icon="refresh" label="Check all services now" onClick={refresh} disabledReason={checking ? 'Already checking' : undefined} />
```

## Success criteria

1. With colour removed, all eight states can still be told apart at 14 px, on normal and Retina screens. The person approves
   a grey sheet of all eight before any panel uses them.
2. Before the first check, every service shows `unknown`, never `off`.
3. Leaving the app idle for 20 minutes adds no Transparency entries when nothing changes.
4. Every tooltip opens by keyboard, stays inside the window and is not clipped by a module. Escape closes the tooltip and
   nothing else: with unsaved edits in Settings, one press leaves Settings open and the edits intact.
5. Marks have at least 3:1 contrast and text 4.5:1 on every panel background in all eight themes, checked by a test.
   Inactive Terminals are no longer faded to half, which breaks this today. Their border and title bar show which is active.
   Settings warns when a colour the person picks falls below these ratios.
6. Nothing animates when the system asks for reduced motion, and no healthy state animates at all.

## Out of scope

- Making a real test call to Claude or ElevenLabs. It costs money or quota, so it needs its own decision.
- Sharing live data with detached windows. They show partial data today; V1 labels those panels "this window only".
