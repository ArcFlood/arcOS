import { afterEach, expect, it, vi } from 'vitest'
import { scrollBehavior } from './motion'

afterEach(() => vi.unstubAllGlobals())

it.each([[true, 'auto'], [false, 'smooth']])('with reduced motion %s, scrolling is %s', (matches, behavior) => {
  vi.stubGlobal('matchMedia', () => ({ matches }))
  expect(scrollBehavior()).toBe(behavior)
})
