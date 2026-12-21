// @ts-expect-error ESLint 8 ships no type declarations
import { ESLint } from 'eslint'
import { expect, it } from 'vitest'

const eslint = new ESLint()
/** Lints code as if it were the file at this path under src/renderer. */
async function rules(code: string, file = 'components/workspace/Sample.tsx'): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `src/renderer/${file}` })
  return result.messages.map((message: { ruleId: string }) => message.ruleId)
}

it.each([
  'export const a = <p className="flex md:grid" />',
  'export const a = (b: string) => <p className={`flex ${b} md:grid`} />',
  'export const a = <p className={`flex\nmd:grid`} />',
  'export const a = <p className="hover:md:grid" />',
  "const b = 'md:grid'\nexport const a = <p className={b} />",
])('rejects window breakpoints in panels: %s', async (code) => {
  expect(await rules(code)).toContain('no-restricted-syntax')
})

it.each(["window.prompt('x')", "prompt('x')"])('rejects %s', async (code) => {
  expect((await rules(code)).some((rule) => rule.startsWith('no-restricted-'))).toBe(true)
})

it.each([
  'Layout.tsx', 'ChatArea.tsx', 'workspace/ServicePanel.tsx', 'services/ServiceCard.tsx', 'visual/Gauge.tsx', 'settings/SettingsPanel.tsx',
  'memory/MemoryPanel.tsx', 'history/WeeklyDigest.tsx', 'debug/ErrorLogPanel.tsx', 'models/ModelManager.tsx', 'messages/CopyButton.tsx', 'cost/AnalyticsPanel.tsx',
].map((file) => `components/${file}`).concat('App.tsx', 'main.tsx'))('keeps %s converted', async (file) => {
  expect(await rules('export const a = <p title="x" />', file)).toContain('no-restricted-syntax')
  expect(await rules('export const a = <p className="flex md:grid" />', file)).toContain('no-restricted-syntax')
  expect(await rules('export const a = <p className="flex" />', file)).toEqual([])
})

it('allows icons from one file only', async () => {
  const code = "export { Play } from 'lucide-react'"
  expect(await rules(code)).toContain('no-restricted-imports')
  expect(await rules(code, 'components/visual/icons.ts')).toEqual([])
})

it.each(['services/flowSteps.ts', 'stores/traceStore.ts'])('keeps %s off the StatusMark component', async (file) => {
  expect(await rules("import type { StatusState } from '../components/visual/StatusMark'\nexport type A = StatusState", file)).toContain('no-restricted-imports')
  expect(await rules("import type { StatusState } from '../components/visual/statusState'\nexport type A = StatusState", file)).toEqual([])
  expect(await rules("export { Play } from 'lucide-react'", file)).toContain('no-restricted-imports')
})
