# Spec: Snap grid workspace — V1

Module `workspace-dock` in the [capability map](capability-map.md). Feel it in the
[prototype](visual-workspace-mockup.html).

## Objective

Moving and resizing modules always works, follows the pointer smoothly and can be undone. Today an edge that touches a
neighbour silently refuses to move.

## Behaviour

### Grid

- 24 columns. 32 rows fill the visible height, and rows never get shorter than 20 px. Pages can run longer than the window
  and scroll.
- Minimum module size is 3 columns by 5 rows.
- Starting sizes, in columns by rows: Terminal 6 × 21, Hestia 12 × 21, all others 6 × 11. These match today's defaults.
- There is no "grid is full". A new module goes in the first gap that fits, otherwise at the bottom, and scrolls into view.

### Move

- The whole title bar is the handle, except its buttons and open menu. Pressing it also makes a Terminal active.
- The module follows the pointer by the pixel. A dashed outline shows where it will land.
- Dropping it on another module's title bar swaps the two, places and sizes. This keeps today's swap, and makes it always fit.

### Resize

- All four edges and four corners. Edge targets are 8 px and corners 24 px. The bottom-right corner always shows a grip.
- Handles never cover a title bar button or a scroll bar. Where two modules touch, the side of the gap under the pointer
  decides which one resizes.
- Any edge can cross the opposite edge:

```
Start              Drag right corner left     Past the left edge
.....[======]      .....[==]                  [===========]
     a      b           a  p                  p           b
                   right side = pointer       right side returns to b, left side = pointer
```

- A module already against the side or top of the page has nowhere to cross to, so it stops at its minimum size.

### Other modules

- A module in the way moves down by just enough. Modules that are not in the way stay where the person put them, and gaps
  are allowed.
- During one drag, modules return to their place as soon as the pointer stops covering them.
- In a full window, widening a module therefore sends its neighbour below. Undo, or shrinking it again in the same drag,
  brings the neighbour back.
- **Tidy** closes the gaps by moving modules up.
- Detached modules take no space. Re-docking uses the old place if it is free, otherwise the first gap, otherwise the bottom.
  It never moves another module and never fails.

### Cancel, undo and keyboard

- Escape, losing the pointer or losing the window cancels the drag and restores the start layout. Any other layout change,
  such as a shortcut, the native menu or another window, also cancels it first and is then applied.
- Undo covers move, resize, swap, Tidy, and adding or removing a module other than a Terminal. It keeps 20 steps per page
  until the app closes.
- An undo step restores only positions and sizes, plus the one module it added or removed. It never adds or removes a
  Terminal, and never changes a title, chat or detached state. A module that arrived later stays, and moves down if needed.
- Reset, opening a saved layout and importing replace the page, so they ask first and clear its undo steps.
- Undo has a top bar button and an Edit menu item with Option+Cmd+Z, so Cmd+Z still belongs to text fields. Settings refuses
  a module shortcut that arcRelay already uses.
- Each title bar holds one focusable move button, made of its icon and name. Enter starts arranging. Arrows move,
  Shift+arrows resize, Enter keeps, Escape cancels. The app-wide arrow keys that move focus (`Layout.tsx:237`) pause
  meanwhile. Each result is announced to screen readers.
- A click on a module's (or Hestia widget's) name starts arranging and shows buttons to move, resize, keep or cancel, so
  arranging never needs a drag (WCAG 2.5.7). Done and Cancel return focus to the name button. A drag from the title still
  moves the module without showing the buttons.
- Focus is never lost. Adding focuses the new module, and removing focuses the nearest one left.
- Dragging near the top or bottom edge scrolls the page.

### Adding modules

- One **Add** button in the top bar opens a searchable list and uses the first gap. Empty space also shows "+" under the
  pointer, which places the module there.
- The Rows and Columns steppers go away, because they no longer mean anything.

### Hestia

Hestia's widgets have their own grid with no resize, and widgets can overlap. They move to the same
engine with 12 columns and fixed 23 px rows. The top bar's Undo and Tidy do not act on them.

## Saved layouts

**This changes stored data, so please read this part.**

- New data goes under a new key, `arcos-workspace-v3`, with a version number. The old `arcos-workspace-v2` is only read,
  never changed or deleted. Going back to an older version of arcRelay still finds the old layout.
- Conversion runs once, for the current page, every other page and every saved layout. It converts edges, not sizes, so
  neighbours still touch: `left = round((column − 1) × 24 ÷ C)`, `right = round((column − 1 + width) × 24 ÷ C)`. Rows do the
  same over `max(32, 5 × R)` rows. Old layouts of up to 6 rows still fill the window. Those with 7 or 8 scroll slightly.
- Every module of a known type is kept. One that overlaps, lies outside the old grid or has damaged numbers gets its starting
  size in the first gap. Only unknown types, and a second copy of a module allowed once per page, are left out and named.
- Module ids, chats, titles, page names and detached state are kept.
- Each page, layout and module converts on its own, so one damaged entry never affects the rest. Skipped ones are named.
- If nothing can be read, arcRelay says so and saves nothing until the person picks **Try again** or **Start empty**.
- Exported files become version 2. Import accepts versions 1 and 2, and refuses anything else with a reason. The app checks
  every field of an imported file. Its modules get new ids and arrive docked, and its Terminals start new chats, because
  chats are not part of the file.
- Hestia's widgets get a new key and their own conversion: columns × 3, rows × 4, so each keeps its size. Overlapping widgets
  move down and none is dropped. Order, hidden widgets and chosen sensors are kept.

Two existing faults could undo a conversion or a move, so they are fixed here:

- A detached window holds an old copy of the workspace and can save over newer changes. It will follow changes, and leave
  re-docking to the main window.
- The list of detached windows is re-sent on every redraw and from 13 other places, which brings those windows to the front.
  Only the main window will send it, from one place, when it changes. A window that is already open never takes focus.

## Structure

```
src/renderer/workspace/gridGeometry.ts   pure: span, push, tidy, firstGap, clamp
src/renderer/workspace/layoutStorage.ts  pure: check, convert, read and write; the only file naming the keys
src/renderer/hooks/useGridGesture.ts     pointer, keyboard, cancel, auto-scroll
src/renderer/components/workspace/       draws it
```

```ts
/** One axis of a resize, in pixels. Crossing the opposite edge restores the dragged edge and continues from the other side. */
export function span(side: -1 | 0 | 1, start: number, end: number, delta: number, min: number, max: number): [number, number]
```

The store changes once, when a drag ends. During the drag only the preview changes.

## Testing

- Property tests with many random layouts and drags: no overlaps between docked modules, nothing outside the sides, minimum
  size kept, same set of modules, and cancel returns the exact start. Undo is exact when nothing else changed in between.
- Cases: swapping two full-height modules leaves both visible. A module against the left side, dragged by its right corner
  past that side, ends at minimum width. New Terminal, next page and a module shortcut during a drag lose nothing.
- Conversion: every old grid from 1×1 to 8×8, full and with gaps. Touching neighbours still touch, nothing is lost, and
  running it twice changes nothing. Also damaged data: missing numbers, duplicates and wrong types.
- `npm run test:demo` covers the seeded layout. It joins the pre-push checks, which do not run it today.
- In the running Electron app: drag, resize, detach, re-dock, restart. Demo mode cannot open detached windows.

## Success criteria

1. Every edge and corner of every module can be dragged in a full workspace, and something visible happens.
2. With room on the left, the right-corner-to-the-left gesture gives the same width and position as dragging the left edge
   to the same place.
3. Dragging stays at 60 frames a second with 8 modules, one of them streaming a reply. Measured in the profiler.
4. A Terminal keeps its scroll position, draft text and running reply through a move, resize, push and undo.
5. No saved page or layout, and no module of a known type, is lost in conversion, apart from second copies.
6. Everything the mouse can do to a layout, the keyboard can do.

## Out of scope

- Stacking modules as tabs. It was part of the other direction.
- Redo, and undo after a restart.
- Touch screens and phone widths.
