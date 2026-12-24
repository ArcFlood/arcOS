import { useState } from 'react'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import type { WorkspacePanelId } from '../../workspace/types'
import Tooltip from '../visual/Tooltip'

/** A searchable list of the modules this page can still add. A Terminal can always be added again. Enter picks the first match. */
export default function AddModuleMenu({ onPick }: { onPick: (panelId: WorkspacePanelId) => void }) {
  const [query, setQuery] = useState('')
  const modules = useWorkspaceStore((s) => s.layout.modules)
  const words = query.trim().toLowerCase()
  const matches = WORKSPACE_PANELS.filter((panel) =>
    (panel.id === 'chat' || !modules.some((module) => module.panelId === panel.id))
    && `${panel.title} ${panel.description}`.toLowerCase().includes(words))

  return (
    <div>
      <input
        type="search"
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          // Picking moves focus to the new module; without this the same Enter would also click it.
          event.preventDefault()
          if (matches[0]) onPick(matches[0].id)
        }}
        aria-label="Search modules"
        placeholder="Search modules"
        className="arcrelay-input w-full rounded-md px-2 py-1.5 text-xs"
      />
      <ul aria-label="Modules" className="mt-2 space-y-0.5">
        {matches.map((panel) => (
          <li key={panel.id}>
            <Tooltip text={panel.description}>
              <button
                type="button"
                onClick={() => onPick(panel.id)}
                className="w-full rounded-md px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-[#171c22]"
              >
                {panel.title}
              </button>
            </Tooltip>
          </li>
        ))}
      </ul>
      {/* Always in the page, so a screen reader announces the text when it is added. */}
      <p role="status" className={matches.length === 0 ? 'px-3 py-2 text-xs text-text-muted' : 'sr-only'}>
        {matches.length === 0 && `No module matches "${query.trim()}"`}
      </p>
    </div>
  )
}
