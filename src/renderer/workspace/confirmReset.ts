import { useWorkspaceStore } from '../stores/workspaceStore'

/** Every reset button goes through here, so one misclick cannot clear a page. */
export function confirmResetWorkspace(): void {
  if (window.confirm('Reset this page? This removes every module on it and restores the default grid size.')) {
    useWorkspaceStore.getState().resetWorkspace()
  }
}
