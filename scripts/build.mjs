// Compila o processo principal e o preload (esbuild) e a interface (Vite).
// Uso: npm run build                 -> tudo
//      node scripts/build.mjs --main-only
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';
import { entries, nodeBuildOptions } from './build-config.mjs';

for (const entry of entries) await build({ ...nodeBuildOptions, ...entry });
if (!process.argv.includes('--main-only')) await viteBuild({ configFile: 'vite.config.mts' });
