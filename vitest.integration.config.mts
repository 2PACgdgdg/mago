import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { computeScriptHashes } from './scripts/script-hashes.mjs';

// Testes de integração: executam PowerShell e nvidia-smi de verdade (somente leitura) neste computador.
export default defineConfig({
  resolve: {
    alias: { '@shared': path.resolve(import.meta.dirname, 'src/shared') }
  },
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-integration'),
    __SCRIPT_HASHES__: JSON.stringify(computeScriptHashes()),
    __ADMIN_CREDENTIAL__: 'null'
  },
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    testTimeout: 180_000,
    hookTimeout: 180_000
  }
});
