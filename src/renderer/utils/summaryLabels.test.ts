import { describe, expect, it } from 'vitest'
import { chainPathLabel, lifecycleLabel, requestTokensLabel } from './summaryLabels'

describe('summary labels', () => {
  it('explains a missing value instead of showing "unknown"', () => {
    expect(chainPathLabel('unknown')).toBe('Not recorded')
    expect(requestTokensLabel(undefined)).toBe('No request yet')
  })

  it('shows internal names as words', () => {
    expect(chainPathLabel('openclaw-plus-fabric')).toBe('OpenClaw plus Fabric')
    expect(chainPathLabel('direct-pass-through')).toBe('Direct pass through')
    expect(lifecycleLabel('service_action')).toBe('Service action')
  })

  it('never shows a negative token remainder', () => {
    expect(requestTokensLabel({ used: 9000, max: 8192, remaining: -808 })).toBe('9,000/8,192 · 0 left')
  })
})
