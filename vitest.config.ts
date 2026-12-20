import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts, whose Electron plugins replace Node modules.
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } })
