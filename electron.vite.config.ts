import type { UserConfig } from 'vite' with { 'resolution-mode': 'import' }
import { resolve } from 'node:path'

const external = ['hono', '@hono/node-server', 'pdf-lib', 'zod']

export default {
  main: { build: { target: 'node22', rollupOptions: { input: resolve('src/main/index.ts'), external } } },
  preload: { build: { target: 'node22', rollupOptions: { input: resolve('src/preload/index.ts') } } }
} satisfies Record<'main' | 'preload', UserConfig>
