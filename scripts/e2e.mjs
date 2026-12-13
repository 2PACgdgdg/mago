// Teste de ponta a ponta: compila o app e roda o roteiro no Electron real.
// Uso: npm run e2e [pasta-de-saída]   (capturas de tela e resultado.json ficam na pasta; padrão: e2e-output)
// O app roda com um perfil temporário, apagado ao final; nada do perfil real do usuário é tocado.
//
// Fase 3: o Electron também recebe um TEMP/TMP isolado (uma pasta de teste dentro do temp do sistema). A análise real
// enxerga essa pasta como "temporários do usuário", e a execução (simulada e depois real) só pode apagar ali. O roteiro
// recusa-se a criar arquivos se não confirmar que o app realmente enxerga esse TEMP isolado.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

// Com o Node de verdade, 'electron' é o caminho do executável; se este script rodar com o Electron fazendo as vezes de Node,
// 'electron' é o módulo interno (um objeto), e o caminho vem do arquivo path.txt do pacote.
const electronPath = typeof electron === 'string' ? electron : path.resolve('node_modules', 'electron', 'dist', readFileSync(path.resolve('node_modules', 'electron', 'path.txt'), 'utf8').trim());
const outDir = path.resolve(process.argv[2] ?? 'e2e-output');
mkdirSync(outDir, { recursive: true });

// O e2e nunca embute um acesso de administrador (mesmo que o dono tenha definido um neste PC): aponta para um arquivo que não existe.
const build = spawnSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit', env: { ...process.env, MAGO_ADMIN_CREDENTIAL_FILE: 'nao-existe-no-e2e.json' } });
if (build.status !== 0) process.exit(build.status ?? 1);

const userData = mkdtempSync(path.join(os.tmpdir(), 'mago-e2e-'));
// A pasta se chama "Temp" e fica vários níveis abaixo da pasta do usuário: passa nas verificações de segurança da limpeza.
const sandboxRoot = mkdtempSync(path.join(os.tmpdir(), 'mago-e2e-sandbox-'));
const sandboxTemp = path.join(sandboxRoot, 'Temp');
mkdirSync(sandboxTemp, { recursive: true });

// O Electron do teste tem que ser o Electron de verdade: nunca herda ELECTRON_RUN_AS_NODE (que o transformaria num Node).
const { ELECTRON_RUN_AS_NODE: _ignored, ...cleanEnv } = process.env;
const run = spawnSync(electronPath, ['scripts/e2e-main.cjs'], {
  stdio: 'inherit',
  env: { ...cleanEnv, E2E_OUT: outDir, E2E_USER_DATA: userData, E2E_SANDBOX_TEMP: sandboxTemp, TEMP: sandboxTemp, TMP: sandboxTemp }
});

for (const dir of [userData, sandboxRoot]) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (error) {
    console.log(`AVISO  não foi possível apagar a pasta temporária do teste (${dir}): ${error.code ?? error}`);
  }
}
process.exit(run.status ?? 1);
