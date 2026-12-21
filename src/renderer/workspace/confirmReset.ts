import { useWorkspaceStore } from '../stores/workspaceStore'

// Reset, opening a saved layout and importing replace the page, so every button that does goes through here and asks first.
const replaces = 'It replaces every module on this page.'

export function confirmResetWorkspace(): void {
  if (window.confirm('Reset this page? It replaces every module on this page with an empty grid.')) {
    useWorkspaceStore.getState().resetWorkspace()
  }
}

export function confirmOpenLayout(layoutId: string): void {
  const savedLayout = useWorkspaceStore.getState().savedLayouts.find((entry) => entry.id === layoutId)
  if (savedLayout && window.confirm(`Open "${savedLayout.label}"? ${replaces}`)) {
    useWorkspaceStore.getState().activateSavedLayout(layoutId)
  }
}

/** Asks once the file has been read, so a file that cannot be read asks nothing. */
export function confirmImportLayout(): Promise<boolean> {
  return useWorkspaceStore.getState().importLayout((label) => window.confirm(`Import "${label}"? ${replaces}`))
}
