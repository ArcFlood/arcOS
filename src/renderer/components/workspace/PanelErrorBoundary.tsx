import React from 'react'
import { WorkspacePanelId } from '../../workspace/types'
import IconButton from '../visual/IconButton'
import { EyeOff, RotateCw } from '../visual/icons'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

interface PanelErrorBoundaryProps {
  panelId: WorkspacePanelId
  onError: (panelId: WorkspacePanelId) => void
  onHide?: (panelId: WorkspacePanelId) => void
  onRecoverWorkspace?: () => void
  children: React.ReactNode
}

interface PanelErrorBoundaryState {
  hasError: boolean
  message?: string
}

export default class PanelErrorBoundary extends React.Component<PanelErrorBoundaryProps, PanelErrorBoundaryState> {
  state: PanelErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(error: unknown): PanelErrorBoundaryState {
    return { hasError: true, message: error instanceof Error ? error.message : String(error) }
  }

  componentDidCatch(): void {
    this.props.onError(this.props.panelId)
  }

  private retry = () => {
    this.setState({ hasError: false, message: undefined })
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="flex items-center gap-2 text-sm font-semibold text-text">
          <StatusMark state="failed" />
          This panel failed to load
        </p>
        {this.state.message && <p className="max-w-md break-words text-xs text-text-muted">{this.state.message}</p>}
        <div className="flex flex-wrap justify-center gap-2">
          <IconButton icon={RotateCw} label="Retry panel" tooltip="Retry panel. The rest of the workspace kept running." onClick={this.retry} />
          {this.props.onHide && (
            <IconButton icon={EyeOff} label="Hide panel" onClick={() => this.props.onHide?.(this.props.panelId)} />
          )}
          {this.props.onRecoverWorkspace && (
            <Tooltip text="Replace every module on this page with an empty grid. Asks first.">
              <button onClick={this.props.onRecoverWorkspace} className="arcrelay-action-primary rounded px-3 py-2 text-xs">
                Reset Workspace
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    )
  }
}
