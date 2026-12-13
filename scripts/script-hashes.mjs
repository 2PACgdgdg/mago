// Calcula o SHA-256 de cada script de resources/scripts/*.ps1.
// O resultado é embutido no código do app (esbuild/vitest `define`), e o runner recusa executar
// qualquer script cujo conteúdo não bata com o hash registrado no momento do build.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function computeScriptHashes(root = path.resolve(import.meta.dirname, '..')) {
  const dir = path.join(root, 'resources', 'scripts');
  const hashes = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ps1')).sort()) {
    hashes[file] = createHash('sha256').update(readFileSync(path.join(dir, file))).digest('hex');
  }
  return hashes;
}
