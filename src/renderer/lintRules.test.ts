// @ts-expect-error ESLint 8 ships no type declarations
import { ESLint } from 'eslint'
import { expect, it } from 'vitest'

const eslint = new ESLint()
async function rules(code: string, file = 'workspace/Sample.tsx'): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `src/renderer/components/${file}` })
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
  'workspace/ServicePanel.tsx', 'services/ServiceCard.tsx', 'visual/Gauge.tsx',
  'workspace/HealthStrip.tsx', 'workspace/WorkspaceTopBar.tsx', 'workspace/DetachedPanelWindow.tsx', 'workspace/RoutingPanel.tsx', 'workspace/TracePanel.tsx',
  'ChatArea.tsx', 'MessageInput.tsx', 'messages/AssistantMessage.tsx', 'messages/CopyButton.tsx',
])('keeps %s converted', async (file) => {
  expect(await rules('export const a = <p title="x" />', file)).toContain('no-restricted-syntax')
  expect(await rules('export const a = <p className="flex md:grid" />', file)).toContain('no-restricted-syntax')
  expect(await rules('export const a = <p className="flex" />', file)).toEqual([])
})

it('allows icons from one file only', async () => {
  const code = "export { Play } from 'lucide-react'"
  expect(await rules(code)).toContain('no-restricted-imports')
  expect(await rules(code, 'visual/icons.ts')).toEqual([])
})
