import { Fragment } from 'react'
import type { FlowStep } from '../../services/flowSteps'
import StatusMark, { STATE_NAMES } from './StatusMark'
import Tooltip from './Tooltip'

const PROBLEMS = ['warning', 'failed', 'off', 'setup']

/** Plan, Fabric, Model, Reply, with the result of each. Problems are written out; the rest waits in tooltips. */
export default function RequestFlow({ steps }: { steps: FlowStep[] | null }) {
  if (!steps) return <p className="text-xs text-text-muted">No request yet</p>
  return (
    <div className="min-w-0 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        {steps.map(({ id, name, state, detail }, index) => (
          <Fragment key={id}>
            {index > 0 && <span aria-hidden className="h-px w-3 bg-border" />}
            <Tooltip text={detail}>
              <span
                role="img"
                tabIndex={0}
                aria-label={`${name}: ${STATE_NAMES[state]}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-text"
              >
                <StatusMark state={state} label="" />
                {name}
              </span>
            </Tooltip>
          </Fragment>
        ))}
      </div>
      {steps.filter(({ state }) => PROBLEMS.includes(state)).map(({ id, name, detail }) => (
        <p key={id} className="break-words text-text-muted">{name}: {detail}</p>
      ))}
    </div>
  )
}
