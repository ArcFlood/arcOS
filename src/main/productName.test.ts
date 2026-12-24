import { execFileSync } from 'child_process'
import { expect, it } from 'vitest'

// The app was named arcOS until 2026-12-24. Each entry names saved data, or something outside this repository, that still uses that name.
const KEPT = [
  /arcos-(workspace-|hestia-widget|total-app-seconds|open-terminal-ids)/g, // localStorage keys with saved layouts and settings
  /arcos-gateway:/g, // OpenClaw session of each existing chat
  /source(_type)?:(\\s\*| )arcos|"arcos"|'arcos'|`arcos\/|\/arcos\//g, // the notes in the vault, their folder, and old clones of this repository
  /arcos source file|a folder named arcos/g,
  /ArcFlood\/arcOS/g, // the GitHub repository
  /ARCOS_RUNTIME\.md|arcos\.log|'ARCOS'|'\/data\/arcos'|\(\?:ARCOS\|arcRelay\)|say ARCOS/g, // files that people already have
]

it('uses the old product name only where existing data depends on it', () => {
  // Records of past runs and work keep the words they were written with.
  const lines = execFileSync('git', ['grep', '-Iin', 'arcos', '--', '.', ':!AI Work Logs', ':!docs/CHAIN_VALIDATION_LATEST.*', ':!src/main/productName.test.ts'], { encoding: 'utf8' })
  const left = lines.trim().split('\n').filter((line) => /arcos/i.test(KEPT.reduce((text, kept) => text.replace(kept, ''), line)))
  expect(left, 'The product is named arcRelay. Use that name, or add the saved data that needs the old one to KEPT.').toEqual([])
})
