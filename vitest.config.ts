import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts, whose Electron plugins replace Node modules.
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'logic', include: ['src/**/*.test.ts'] } },
      {
        test: {
          name: 'screen',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
          // Testing Library cleans up after each test only when it can see a global afterEach.
          globals: true,
        },
      },
    ],
  },
})
