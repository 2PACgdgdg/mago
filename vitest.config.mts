import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { computeScriptHashes } from './scripts/script-hashes.mjs';

export default defineConfig({
  resolve: {
    alias: { '@shared': path.resolve(import.meta.dirname, 'src/shared') }
  },
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-test'),
    __SCRIPT_HASHES__: JSON.stringify(computeScriptHashes()),
    __ADMIN_CREDENTIAL__: 'null'
  },
  test: {
    environment: 'node',
    // Testes de integração (executam PowerShell de verdade) ficam em tests/integration: `npm run test:integration`.
    include: ['tests/{main,shared,renderer}/**/*.test.ts'],
    testTimeout: 20_000
  }
});
