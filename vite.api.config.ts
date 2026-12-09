import { defineConfig } from 'vite'

/** Builds the Claude API (src/api/) into one file without dependencies: claude/kanban.mjs. */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'src/api/main.ts',
    outDir: 'claude',
    emptyOutDir: false,
    target: 'node20',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'kanban.mjs', format: 'es', banner: '#!/usr/bin/env node\n// Kanban-API für Claude. Erzeugt aus src/api/ mit `npm run build:api`; nicht von Hand ändern.' } },
  },
  ssr: { noExternal: true, target: 'node' },
})
