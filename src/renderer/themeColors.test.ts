import { readFileSync } from 'fs'
import path from 'path'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import loadConfig from 'tailwindcss/loadConfig'
import { describe, expect, it } from 'vitest'
import { contrast } from './utils/contrast'

const config = loadConfig(path.resolve('tailwind.config.js'))
const indexCss = readFileSync('src/renderer/index.css', 'utf8')

it.each(Object.keys(config.theme!.extend!.colors!))('%s works with opacity and uses a defined variable', async (name) => {
  const content = [{ raw: `bg-${name}/10` }]
  const { css } = await postcss([tailwindcss({ ...config, content })]).process('@tailwind utilities', { from: undefined })
  expect(css).toContain('calc(0.1 * 100%)')
  expect(indexCss).toContain(`${css.match(/var\((--arcrelay-[\w-]+)\)/)?.[1]}:`)
})

const cssVariables = (css: string) => Object.fromEntries([...css.matchAll(/--arcrelay-([\w-]+):\s*(#[\da-f]{6})/g)].map((match) => [match[1], match[2]]))
const rootRules = [...indexCss.matchAll(/:root(?:\[data-theme='([\w-]+)'\])? \{([^}]*)\}/g)]
const base = cssVariables(rootRules[0][2])
const themes = rootRules.map(([, name = 'default', css]) => ({ name, colors: { ...base, ...cssVariables(css) } as Record<string, string> }))

it('covers all eight themes', () => expect(themes).toHaveLength(8))

describe.each(themes)('$name theme', ({ colors }) => {
  // bg-4 is only a hover and border shade, never a panel background.
  const backgrounds = [colors['bg-0'], colors['bg-1'], colors['bg-2'], colors['bg-3']]
  const worst = (name: string) => Math.min(...backgrounds.map((background) => contrast(colors[name], background)))

  it.each(['success', 'warning', 'danger', 'busy', 'text-muted', 'text'])('%s can be read as text on every panel background', (name) => {
    expect(worst(name)).toBeGreaterThanOrEqual(4.5)
  })
})
