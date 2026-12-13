// Confere que o instalador (release/Mago-Setup-<versão>.exe) leva EXATAMENTE o app que foi testado (release/win-unpacked):
// extrai o instalador sem instalar nada (com o 7-Zip que acompanha o electron-builder) e compara arquivo por arquivo.
// Também imprime o SHA-256 do instalador, que é o valor a divulgar (ver docs/instalacao.md).
// Uso: npm run verify:installer      (rode `npm run dist` antes; não instala nem altera nada no Windows)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const installer = path.join(root, 'release', `Mago-Setup-${version}.exe`);
const unpacked = path.join(root, 'release', 'win-unpacked');
if (!existsSync(installer) || !existsSync(unpacked)) {
  console.error('Não achei ' + installer + ' ou ' + unpacked + '. Rode "npm run dist" antes.');
  process.exit(2);
}

/** O 7-Zip vem junto com o electron-builder: ou em node_modules, ou no cache que ele baixa na primeira compilação. */
function findSevenZip() {
  const candidates = [path.join(root, 'node_modules', 'electron-winstaller', 'vendor', '7z.exe')];
  const cache = path.join(process.env.LOCALAPPDATA ?? '', 'electron-builder', 'Cache');
  if (existsSync(cache)) {
    const walk = (dir, depth) =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return depth > 0 ? walk(p, depth - 1) : [];
        return /^7za?\.exe$/i.test(e.name) && /win-x64|x64/i.test(p) ? [p] : [];
      });
    try {
      candidates.push(...walk(cache, 4));
    } catch {
      /* cache ilegível: segue com os outros candidatos */
    }
  }
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error('Não achei o 7-Zip do electron-builder. Rode "npm run dist" uma vez para ele baixar as ferramentas.');
  return found;
}

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const walk = (dir, base = dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : [path.relative(base, p).replaceAll('\\', '/')];
  });

const sevenZip = findSevenZip();
const tmp = mkdtempSync(path.join(os.tmpdir(), 'mago-verify-installer-'));
let failures = 0;
try {
  const extract = (archive, out) => execFileSync(sevenZip, ['x', '-y', '-o' + out, archive], { stdio: 'pipe' });
  const outer = path.join(tmp, 'outer');
  extract(installer, outer);
  const plugins = path.join(outer, '$PLUGINSDIR');
  const payload = readdirSync(plugins).find((f) => /^app-64\.7z$/i.test(f));
  if (!payload) throw new Error('O instalador não tem o pacote app-64.7z.');
  const app = path.join(tmp, 'app');
  extract(path.join(plugins, payload), app);

  const inInstaller = walk(app).sort();
  const inUnpacked = walk(unpacked).sort();
  const onlyInstaller = inInstaller.filter((f) => !inUnpacked.includes(f));
  const onlyUnpacked = inUnpacked.filter((f) => !inInstaller.includes(f));
  const different = inInstaller.filter((f) => inUnpacked.includes(f) && sha(path.join(app, f)) !== sha(path.join(unpacked, f)));
  console.log('Arquivos no instalador: ' + inInstaller.length + ' | em win-unpacked: ' + inUnpacked.length);
  if (onlyInstaller.length) console.log('FAIL  só no instalador: ' + onlyInstaller.join(', '));
  if (onlyUnpacked.length) console.log('FAIL  só em win-unpacked: ' + onlyUnpacked.join(', '));
  if (different.length) console.log('FAIL  conteúdo diferente: ' + different.join(', '));
  failures = onlyInstaller.length + onlyUnpacked.length + different.length;
  const scripts = inInstaller.filter((f) => f.startsWith('resources/scripts/'));
  console.log(failures === 0 ? 'PASS  o instalador leva exatamente o app testado (' + scripts.length + ' scripts PowerShell e o app.asar inclusos)' : 'FAIL  o instalador NÃO é igual ao app testado');
  console.log('SHA-256 do instalador (' + path.basename(installer) + '): ' + sha(installer));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(failures === 0 ? 0 : 1);
