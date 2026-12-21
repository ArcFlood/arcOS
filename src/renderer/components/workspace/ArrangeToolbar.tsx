import IconButton from '../visual/IconButton'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, FoldHorizontal, FoldVertical, UnfoldHorizontal, UnfoldVertical, X, type LucideIcon } from '../visual/icons'

/** Each button presses the key it names, so a click does exactly what that key does. */
const TOOLS: Array<[string, LucideIcon, string, boolean, string]> = [
  ['Move left', ArrowLeft, 'ArrowLeft', false, 'Left arrow'],
  ['Move up', ArrowUp, 'ArrowUp', false, 'Up arrow'],
  ['Move right', ArrowRight, 'ArrowRight', false, 'Right arrow'],
  ['Move down', ArrowDown, 'ArrowDown', false, 'Down arrow'],
  ['Wider', UnfoldHorizontal, 'ArrowRight', true, 'Shift+Right arrow'],
  ['Narrower', FoldHorizontal, 'ArrowLeft', true, 'Shift+Left arrow'],
  ['Taller', UnfoldVertical, 'ArrowDown', true, 'Shift+Down arrow'],
  ['Shorter', FoldVertical, 'ArrowUp', true, 'Shift+Up arrow'],
  ['Done', Check, 'Enter', false, 'Enter'],
  ['Cancel', X, 'Escape', false, 'Escape'],
]

/** The pointer way to arrange a module or widget, shown after a click on its move button (WCAG 2.5.7). */
export default function ArrangeToolbar({ title, onKey }: { title: string; onKey: (key: string, shift: boolean) => void }) {
  return (
    <div
      role="group"
      aria-label={`Arrange ${title}`}
      data-arrange-toolbar
      // A press here is neither a title bar drag nor a reason to take focus off the move button.
      onMouseDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      className="titlebar-no-drag absolute left-1 top-full z-20 mt-1 flex max-w-[calc(100%-0.5rem)] flex-wrap gap-0.5 rounded-md border border-border bg-[#10151b] p-0.5 shadow-xl"
    >
      {TOOLS.map(([label, icon, key, shift, keyName]) => (
        <IconButton key={label} icon={icon} label={label} tooltip={`${label} (${keyName})`} onClick={() => onKey(key, shift)} />
      ))}
    </div>
  )
}
