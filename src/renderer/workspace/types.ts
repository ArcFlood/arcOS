export type WorkspacePanelId =
  | 'chat'
  | 'services'
  | 'routing'
  | 'runtime'
  | 'tools'
  | 'prompt_inspector'
  | 'memory'
  | 'history'
  | 'cost'
  | 'transparency'
  | 'hestia'
  | 'hooks'
  | 'discord'

export interface WorkspaceGridModule {
  id: string
  panelId: WorkspacePanelId
  title?: string
  conversationId?: string | null
  detached?: boolean
  /** Place on the 24-column grid, in cells from the top left. See gridGeometry.ts. */
  x: number
  y: number
  w: number
  h: number
}

export interface WorkspaceLayout {
  modules: WorkspaceGridModule[]
}

export interface WorkspacePage {
  id: string
  label: string
  layout: WorkspaceLayout
  createdAt: number
}

export interface WorkspaceSavedLayout {
  id: string
  label: string
  layout: WorkspaceLayout
  createdAt: number
}

export interface WorkspacePanelDefinition {
  id: WorkspacePanelId
  title: string
  description: string
  icon: string
}
