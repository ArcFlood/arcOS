import fs from 'fs'
import path from 'path'
import { expect, it } from 'vitest'
import { STATUS_STATES } from './statusState'

const source = (file: string) => fs.readFileSync(path.join(__dirname, file), 'utf8')

it('lists every status state without pulling in React', () => {
  expect(STATUS_STATES).toEqual(['working', 'warning', 'failed', 'busy', 'off', 'setup', 'unknown', 'skipped'])
  expect(source('statusState.ts')).not.toMatch(/from 'react'/)
})

it('keeps services and stores off the StatusMark component', () => {
  for (const file of ['../../services/flowSteps.ts', '../../services/serviceState.ts', '../../stores/traceStore.ts']) {
    expect(source(file)).toMatch(/import type \{ StatusState \} from '\.\.\/components\/visual\/statusState'/)
    expect(source(file)).not.toMatch(/visual\/StatusMark'/)
  }
})
