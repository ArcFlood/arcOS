import { ReactNode } from 'react'
import { STATUS_STATES, type StatusState } from './statusState'

export { STATUS_STATES, type StatusState }

// Cut out of the filled shapes, so it stays readable on any panel.
const cut = { stroke: 'var(--arcrelay-bg-0)', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const
const line = { stroke: 'currentColor', strokeWidth: 2.75, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const

/** Each state differs in outline as well as colour, so it can be told apart without colour. */
const MARKS = {
  working: { name: 'Working', color: 'text-success', shape: <><circle cx="12" cy="12" r="11" fill="currentColor" /><path d="m7 12.5 3.5 3.5L17 9" {...cut} /></> },
  warning: { name: 'Working, with a problem', color: 'text-warning', shape: <><path d="M12 2.5 22.5 21h-21Z" {...line} fill="currentColor" /><path d="M12 9.5v4.5M12 18v.01" {...cut} /></> },
  failed: { name: 'Failed', color: 'text-danger', shape: <><path d="M7.5 1h9L23 7.5v9L16.5 23h-9L1 16.5v-9Z" fill="currentColor" /><path d="m8.5 8.5 7 7m0-7-7 7" {...cut} /></> },
  busy: { name: 'In progress', color: 'text-busy', shape: <><circle cx="12" cy="12" r="9.5" {...line} /><path d="M12 2.5a9.5 9.5 0 0 1 0 19Z" fill="currentColor" /></> },
  off: { name: 'Not running', color: 'text-text-muted', shape: <><circle cx="12" cy="12" r="9.5" {...line} /><path d="M8 12h8" {...line} /></> },
  setup: { name: 'Needs setup', color: 'text-text-muted', shape: <><rect x="2.5" y="2.5" width="19" height="19" rx="4" {...line} /><path d="M12 7.5v9M7.5 12h9" {...line} /></> },
  unknown: { name: 'Not checked', color: 'text-text-muted', shape: <path d="M7 8a5 5 0 1 1 7.5 4.3C12.8 13.3 12 14 12 16M12 21v.01" {...line} strokeWidth={3.25} /> },
  skipped: { name: 'Skipped', color: 'text-text-muted', shape: <path d="M3 12h17m-6.5-7 7 7-7 7" {...line} strokeWidth={3.25} /> },
} satisfies Record<StatusState, { name: string; color: string; shape: ReactNode }>

/** For a control that draws a mark but has its own name. */
export const STATE_NAMES = Object.fromEntries(STATUS_STATES.map((state) => [state, MARKS[state].name])) as Record<StatusState, string>

interface Props {
  state: StatusState
  size?: number
  /** Says more than the state's own name. Pass '' when the text beside the mark already says it. */
  label?: string
}

export default function StatusMark({ state, size = 14, label }: Props) {
  const { name, color, shape } = MARKS[state]
  const spoken = label ?? name
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      data-state={state}
      className={`shrink-0 ${color}`}
      {...(spoken ? { role: 'img', 'aria-label': spoken } : { 'aria-hidden': true })}
    >
      {shape}
    </svg>
  )
}
