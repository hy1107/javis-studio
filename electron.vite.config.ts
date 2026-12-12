import type { UserConfig } from 'vite' with { 'resolution-mode': 'import' }
import { resolve } from 'node:path'

export default {
  main: { build: { target: 'node22', rollupOptions: { input: resolve('src/main/index.ts') } } },
  preload: { build: { target: 'node22', rollupOptions: { input: resolve('src/preload/index.ts') } } }
} satisfies Record<"main" | "preload", UserConfig>
