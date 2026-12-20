// @ts-expect-error ESLint 8 ships no type declarations
import { ESLint } from 'eslint'
import { expect, it } from 'vitest'

const eslint = new ESLint()
async function rules(code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: 'src/renderer/components/workspace/Sample.tsx' })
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
