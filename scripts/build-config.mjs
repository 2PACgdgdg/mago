// Opções compartilhadas entre `npm run build` e `npm run dev`.
import { readFileSync } from 'node:fs';
import { computeScriptHashes } from './script-hashes.mjs';
import { readAdminCredential } from './admin-credential.mjs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const nodeBuildOptions = {
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  sourcemap: true,
  tsconfig: 'tsconfig.node.json',
  external: ['electron'],
  define: {
    // A versão vem do package.json no momento do build, não de onde o Electron foi iniciado.
    __APP_VERSION__: JSON.stringify(version),
    // Integridade dos scripts PowerShell: o runner só executa arquivos que batem com estes hashes.
    __SCRIPT_HASHES__: JSON.stringify(computeScriptHashes()),
    // Acesso de administrador definido pelo dono (`npm run admin:definir`): só hashes; null = sem administrador.
    __ADMIN_CREDENTIAL__: JSON.stringify(readAdminCredential())
  },
  logLevel: 'info'
};

export const entries = [
  { entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.js' },
  { entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload/preload.js' }
];
