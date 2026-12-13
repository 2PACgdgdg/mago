// npm run e2e:dono — confere o INSTALADOR PESSOAL (com acesso de administrador) sem tocar na credencial real do dono:
// gera uma credencial de TESTE (senha aleatória, descartada), monta o app com ela, abre num perfil temporário e confere que a
// primeira conta criada tem todos os privilégios (aba Privilégios, receita exata no Modo Extremo). Nada no Windows é alterado.
// Saída: node scripts/e2e-owner.mjs <pasta das capturas>
import { randomBytes, scryptSync, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const outDir = path.resolve(process.argv[2] ?? 'e2e-output/dono');
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'mago-e2e-dono-'));
const credFile = path.join(tmp, 'admin-credential.json');
const N = 2 ** 14;
const salt = randomBytes(16);
const key = scryptSync(randomBytes(24).toString('hex'), salt, 32, { N, r: 8, p: 1 });
writeFileSync(
  credFile,
  JSON.stringify({ v: 1, user: createHash('sha256').update('mago-admin:teste', 'utf8').digest('hex'), password: ['scrypt', N, 8, 1, salt.toString('base64'), key.toString('base64')].join('$'), owner: true })
);

const build = spawnSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit', env: { ...process.env, MAGO_ADMIN_CREDENTIAL_FILE: credFile } });
if (build.status !== 0) process.exit(build.status ?? 1);

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const userData = path.join(tmp, 'perfil');
const { ELECTRON_RUN_AS_NODE: _ignored, ...cleanEnv } = process.env;
const run = spawnSync(electronPath, ['scripts/e2e-owner.cjs'], { stdio: 'inherit', env: { ...cleanEnv, E2E_OUT: outDir, E2E_USER_DATA: userData } });

// o app de teste (com a credencial de teste) não pode ficar em dist/: monta de novo SEM administrador
spawnSync(process.execPath, ['scripts/build.mjs'], { stdio: 'ignore', env: { ...process.env, MAGO_ADMIN_CREDENTIAL_FILE: 'nao-existe-no-e2e.json' } });
rmSync(tmp, { recursive: true, force: true });
process.exit(run.status ?? 1);
