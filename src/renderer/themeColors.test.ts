import { readFileSync } from 'fs'
import path from 'path'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import loadConfig from 'tailwindcss/loadConfig'
import { expect, it } from 'vitest'

const config = loadConfig(path.resolve('tailwind.config.js'))
const indexCss = readFileSync('src/renderer/index.css', 'utf8')

it.each(Object.keys(config.theme!.extend!.colors!))('%s works with opacity and uses a defined variable', async (name) => {
  const content = [{ raw: `bg-${name}/10` }]
  const { css } = await postcss([tailwindcss({ ...config, content })]).process('@tailwind utilities', { from: undefined })
  expect(css).toContain('calc(0.1 * 100%)')
  expect(indexCss).toContain(`${css.match(/var\((--arcos-[\w-]+)\)/)?.[1]}:`)
})
