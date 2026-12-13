// Teste do app EMPACOTADO: abre o Mago.exe de release/win-unpacked (o mesmo conteúdo que o instalador instala) como um usuário.
//  A) o app de verdade: a interface carrega, o isolamento do renderer vale, a análise REAL roda (o que prova que os scripts
//     PowerShell foram encontrados em resources/scripts e que o hash de cada um confere) e as telas principais renderizam;
//  B) numa CÓPIA, um script PowerShell alterado é recusado (a promessa de "scripts com hash conferido" no artefato real);
//  C) na mesma cópia, um app.asar adulterado não inicia (fusível de integridade do asar).
// A Fase 10 (atualizações) é conferida no pacote SEM acionar nenhuma ferramenta da Microsoft (a permissão fica desligada no app de verdade).
// A Fase 11 (Home, botão ▶, cuidados, "Atualizar tudo", apresentação inicial e "Manter-me conectado") também: o ▶ só abre a janela e é cancelado
// (nenhuma otimização roda), e a sessão mantida é testada fechando e reabrindo o MESMO perfil isolado (D). O bloco E simula quem atualiza
// sobre uma instalação das Fases 0 a 10: o app novo abre um banco com uma análise de formato antigo e não pode quebrar.
//
// Não altera o Windows: usa perfil (userData) e TEMP isolados, e NÃO executa nenhuma otimização.
// A condução é pelo protocolo de depuração do Chromium (--remote-debugging-port), só neste teste.
// Uso: node scripts/e2e-packaged.mjs [caminho\do\Mago.exe]     (rode `npm run pack` antes)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchApp } from './lib/packaged-app.mjs';

const root = path.resolve(import.meta.dirname, '..');
const exe = path.resolve(process.argv[2] ?? path.join(root, 'release', 'win-unpacked', 'Mago.exe'));
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (!existsSync(exe)) {
  console.error('Não achei ' + exe + '. Rode "npm run pack" antes.');
  process.exit(2);
}

const checks = [];
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : ''));
};
const PASSWORD = 'correct horse battery';
/** Quantos leitores do monitoramento (monitor-sampler.ps1) existem rodando NO WINDOWS agora, vistos por fora do app. */
const samplerCount = () =>
  Number(
    execFileSync(
      path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', "@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -like '*monitor-sampler.ps1*' -and $_.ProcessId -ne $PID }).Count"],
      { encoding: 'utf8', windowsHide: true }
    ).trim()
  );
/** Quantos processos powershell.exe do Windows têm esse texto na linha de comando agora (o próprio leitor é excluído). */
const psProcCount = (pattern) =>
  Number(
    execFileSync(
      path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', "@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -like '" + pattern + "' -and $_.ProcessId -ne $PID }).Count"],
      { encoding: 'utf8', windowsHide: true }
    ).trim()
  );
/** Um valor do registro lido por fora do app (reg.exe). */
const regValue = (key, name) => {
  try {
    const out = execFileSync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'), ['query', key, '/v', name], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return new RegExp(name + '\\s+REG_\\w+\\s+(.+)', 'i').exec(out)?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
};
const waitSamplers = async (predicate, label, timeout = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate(samplerCount())) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Tempo esgotado esperando: ' + label);
};
const scanSections = (app) => app.run("window.mago.invoke('scan:latest').then((r) => (r.ok && r.data ? r.data.sections.map((s) => ({ id: s.id, status: s.status, errors: s.errors, message: s.message ?? '' })) : null))");

// A pasta de dados REAL do app não pode ser tocada: guarda o estado dela antes e depois.
const realData = path.join(process.env.APPDATA ?? '', 'Mago');
const realBefore = existsSync(realData) ? statSync(realData).mtimeMs : null;

let app = null;
let copyRoot = null;
let sessionProfile = null;
let oldProfile = null;
let realScan = null;
let exitCode = 1;
try {
  /* ───────────── A) o app empacotado de verdade ───────────── */
  app = await launchApp(exe);
  check('o Mago.exe empacotado abre a janela', Boolean(app.windowUrl), app.windowUrl ? app.windowUrl.slice(-48) : 'processo ' + (app.hasExited() ? 'encerrou sozinho' : 'sem janela'));
  if (!app.windowUrl) throw new Error('A janela não abriu.');

  await app.waitFor(app.exists('.landing h1'), 'apresentação');
  check('a interface carrega de dentro do pacote (file:// em app.asar)', await app.run("location.protocol === 'file:' && /app\\.asar/.test(location.href)"));
  const iso = await app.run('({ require: typeof window.require, process: typeof window.process, module: typeof window.module, keys: Object.keys(window.mago || {}) })');
  check('renderer isolado: sem require/process/module, e a ponte expõe só invoke e on', iso.require === 'undefined' && iso.process === 'undefined' && iso.module === 'undefined' && JSON.stringify([...iso.keys].sort()) === '["invoke","on"]', JSON.stringify(iso));
  check('a política de conteúdo (CSP) está no HTML empacotado', await app.run("!!document.querySelector('meta[http-equiv=\"Content-Security-Policy\"]')"));
  check('CSP bloqueia conexões de rede', (await app.run("fetch('https://example.com').then(() => 'permitido', () => 'bloqueado')")) === 'bloqueado');
  const info = await app.run("window.mago.invoke('app:info').then((r) => r.data)");
  check('app:info: nome, versão do package.json e modo não-desenvolvimento', info.name === 'Mago' && info.version === version && info.isDev === false, JSON.stringify({ name: info.name, version: info.version, isDev: info.isDev, electron: info.electron }));
  check('canal privado sem sessão → AUTH_REQUIRED', (await app.run("window.mago.invoke('privacy:summary').then((r) => (r.ok ? 'ok' : r.error.code))")) === 'AUTH_REQUIRED');

  const code = await app.signUp('Teste Empacotado', 'pacote@exemplo.com', PASSWORD);
  check('cadastro: o código de recuperação é gerado no formato esperado', /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(code));
  check('após o cadastro entra no app, na Home (o roteiro pulou a apresentação inicial)', (await app.run('location.hash')) === '#/app' && (await app.run("!!document.querySelector('[data-testid=home-page]')")));

  // análise REAL: só funciona se os scripts estão em resources/scripts e o hash de cada um confere
  await app.go('#/app/painel', '.noscan');
  await app.click('.noscan .btn-primary');
  await app.waitFor(app.exists('.cbar'), 'resultado da análise', 120000);
  const legend = await app.run("document.querySelector('.cbar-legend').textContent");
  const counts = [...legend.matchAll(/(\d+)/g)].map((m) => Number(m[1]));
  check('a análise real roda no app empacotado e traz dados verificados', counts.length === 3 && counts[0] > 40 && counts[0] > counts[2], legend.replace(/\s+/g, ' ').trim());
  const sections = await scanSections(app);
  const failedSections = (sections ?? []).filter((s) => s.status === 'failed');
  const integrityMentions = JSON.stringify(sections ?? []).match(/foi alterado|não está registrado|não foi encontrado/i);
  check('nenhuma etapa da análise falhou, e nenhuma acusou script ausente ou alterado', sections !== null && failedSections.length === 0 && !integrityMentions, (sections ?? []).map((s) => s.id + ':' + s.status).join(' '));

  // telas que dependem do pacote (somente leitura: NADA é aplicado)
  await app.go('#/app/recomendacoes', '.summary-row');
  await app.waitFor("document.querySelectorAll('.rec').length > 0 || /Nenhuma alteração a recomendar/.test(document.body.textContent)", 'recomendações');
  check('recomendações renderizam com a análise real', true, (await app.run("document.querySelectorAll('.rec').length")) + ' recomendações');
  await app.go('#/app/tutoriais', 'article[data-tutorial]');
  const cards = await app.run("document.querySelectorAll('article[data-tutorial]').length");
  check('tutoriais: os 22 tutoriais do catálogo aparecem', cards === 22, String(cards));
  await app.go('#/app/tutoriais/windows.uac', '.page[data-tutorial="windows.uac"] .tut-variant');
  const tut = await app.run("({ steps: document.querySelectorAll('.tut-steps > li').length, sources: document.querySelectorAll('.tut-steps > li .tut-source a').length })");
  check('tutorial: cada passo mostra a sua fonte oficial', tut.steps > 0 && tut.sources === tut.steps, tut.sources + '/' + tut.steps);
  await app.go('#/app/execucao', '.exec-item, [data-testid=exec-empty]');
  const exec = await app.run("({ items: document.querySelectorAll('.exec-item').length, empty: !!document.querySelector('[data-testid=exec-empty]'), anyChecked: [...document.querySelectorAll('.exec-approve input')].some((i) => i.checked), running: !!document.querySelector('.run-view') })");
  check('execução: nada vem aprovado e nada foi aplicado', exec.anyChecked === false && exec.running === false, exec.empty ? 'sem alterações automáticas a executar neste PC' : exec.items + ' itens');
  // Fase 7: perfis e jogos (a escolha vale só no perfil isolado deste teste; nada é aplicado ao Windows)
  await app.go('#/app/objetivo', 'input[name=purpose]');
  await app.waitFor("!!document.querySelector('fieldset') && !document.querySelector('fieldset').disabled", 'formulário de perfil habilitado');
  const profile = await app.run("({ purposes: document.querySelectorAll('input[name=purpose]').length, levels: document.querySelectorAll('input[name=level]').length, games: document.querySelectorAll('input[name=game]').length })");
  check('perfil e nível: 3 perfis e 3 níveis; a lista de jogos só aparece no perfil Jogos', profile.purposes === 3 && profile.levels === 3 && profile.games === 0, JSON.stringify(profile));
  await app.click('input[name=purpose][value=gaming]');
  await app.waitFor("document.querySelectorAll('input[name=game]').length === 7", 'os 7 jogos');
  await app.waitFor("!document.querySelector('fieldset').disabled", 'formulário habilitado');
  await app.click('input[name=game][value=warzone]');
  await app.waitFor("!!document.querySelector('[data-testid=game-compat][data-game=\"warzone\"]')", 'compatibilidade do Warzone', 30000);
  const compat = await app.run("({ rows: [...document.querySelectorAll('[data-testid=game-compat] tr[data-check]')].map((r) => r.getAttribute('data-check')), links: [...document.querySelectorAll('[data-testid=game-compat] tbody a')].map((a) => new URL(a.href).hostname) })");
  check('perfil Jogos (app empacotado): a compatibilidade do Warzone lista os requisitos, cada um com a fonte oficial', ['ram', 'vram', 'storage-free', 'windows', 'tpm', 'secure-boot'].every((id) => compat.rows.includes(id)) && compat.links.length > 0 && compat.links.every((h) => /(^|\.)activision\.com$/.test(h)), compat.rows.length + ' linhas; fontes: ' + [...new Set(compat.links)].join(', '));
  // Fase 8: o monitoramento no pacote (o leitor .ps1 precisa estar em resources/scripts, com o hash certo)
  await app.go('#/app/monitoramento', '[data-testid=monitor-page]');
  await app.waitFor(app.exists('[data-testid=card-cpu]'), 'primeira leitura do monitoramento', 60000);
  await app.waitFor("document.querySelector('[data-testid=monitor-status]')?.textContent === 'Ao vivo'", 'estado "Ao vivo"', 30000);
  check('monitoramento (app empacotado): o leitor sobe e há EXATAMENTE um no Windows', samplerCount() === 1, String(samplerCount()));
  const live = await app.run("({ cells: document.querySelectorAll('[data-testid=cpu-threads] .thread-cell').length, gpus: document.querySelectorAll('[data-testid=card-gpu]').length, cpuTemp: document.querySelector('[data-metric=\"cpu.temperatureC\"]')?.dataset.state, fan: document.querySelector('[data-metric=\"fan.system\"]')?.dataset.state, sources: document.querySelectorAll('[data-testid=monitor-sources] .source-list a').length, danger: document.querySelectorAll('.monitor-page .alert-danger').length })");
  check('monitoramento (app empacotado): CPU por processador lógico, GPUs, e "Indisponível" onde o Windows não informa', live.cells === os.cpus().length && live.gpus > 0 && live.cpuTemp === 'unavailable' && live.fan === 'unavailable' && live.sources === 6 && live.danger === 0, JSON.stringify(live));
  await app.go('#/app/diagnostico', '.page-header');
  await waitSamplers((n) => n === 0, 'o leitor encerrar ao sair da página');
  check('monitoramento (app empacotado): sair da página encerra o leitor no Windows', true);
  // Fase 9: as notas dos jogos no pacote. A chave de consulta à internet NÃO é ligada aqui: este teste não faz nenhuma conexão.
  await app.go('#/app/patch-notes', '[data-testid=patch-page]');
  await app.waitFor(app.exists('[data-testid=network-consent]'), 'cartão da consulta à internet');
  await app.click('input[name=patchgame][value=valorant]');
  await app.waitFor(app.exists('[data-testid=patch-section][data-status="link-only"]'), 'VALORANT: só o link');
  const notes = await app.run("({ status: document.querySelector('[data-testid=network-status]')?.textContent, hosts: [...document.querySelectorAll('[data-testid=network-allowed] code')].map((c) => c.textContent), reason: document.querySelector('[data-testid=patch-link-only-reason]')?.textContent ?? '', pills: document.querySelector('.patch-pills')?.textContent ?? '' })");
  check('notas (app empacotado): a consulta à internet vem DESLIGADA, com os 2 endereços listados e o motivo do "só abre o link"', notes.status === 'Desligada' && notes.hosts.length === 2 && /programas de automação/.test(notes.reason) && /Só abre o link/.test(notes.pills), notes.status + '; ' + notes.hosts.length + ' endereços');
  await app.click('input[name=patchgame][value=cs2]');
  await app.waitFor(app.exists('[data-testid=patch-section][data-source="steam-cs2"][data-status="consent-required"]'), 'CS2 sem permissão');
  const netLog = await app.run("window.mago.invoke('network:log').then((r) => r.data.length)");
  const summaryNet = await app.run("window.mago.invoke('privacy:summary').then((r) => r.data.networkRequests)");
  check('notas (app empacotado): com a chave desligada nada é consultado (registro vazio) e o resumo de privacidade diz "off"', netLog === 0 && summaryNet === 'off', 'registro ' + netLog + '; ' + summaryNet);
  // Fase 10: as atualizações no pacote. A permissão das ferramentas NÃO é ligada: nenhuma busca nem listagem é acionada.
  await app.go('#/app/atualizacoes', '[data-testid=updates-windows]');
  await app.waitFor(app.exists('[data-testid=updates-gpus]'), 'seção das placas de vídeo');
  const upd = await app.run("({ enabled: document.querySelector('[data-testid=tools-consent]')?.dataset.enabled, status: document.querySelector('[data-testid=tools-status]')?.textContent, facts: document.querySelector('[data-testid=windows-facts]')?.textContent ?? '', wu: document.querySelector('[data-testid=check-windows-update]')?.disabled, wg: document.querySelector('[data-testid=check-winget]')?.disabled, gpus: document.querySelectorAll('[data-testid=updates-gpu]').length, latest: [...document.querySelectorAll('[data-testid=gpu-latest]')].every((n) => /Indisponível/.test(n.textContent)), sources: document.querySelectorAll('[data-testid=updates-sources] .source-list a').length, localError: !!document.querySelector('.updates-page .alert-warn') })");
  const cv = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
  const buildOutside = regValue(cv, 'CurrentBuild');
  const ubrOutside = regValue(cv, 'UBR');
  check('atualizações (app empacotado): a permissão das ferramentas vem DESLIGADA e os dois botões de verificar ficam bloqueados', upd.enabled === 'false' && upd.status === 'Desligada' && upd.wu === true && upd.wg === true, upd.status);
  check('atualizações (app empacotado): a leitura local roda do pacote (script com hash conferido) e a compilação na tela é a do registro lido por fora', !upd.localError && buildOutside !== null && ubrOutside !== null && upd.facts.includes('compilação ' + buildOutside + '.' + Number(ubrOutside)), upd.facts.slice(0, 60));
  check('atualizações (app empacotado): placas de vídeo com a versão mais nova INDISPONÍVEL, e as 8 fontes oficiais listadas', upd.gpus > 0 && upd.latest === true && upd.sources === 8, upd.gpus + ' placas; ' + upd.sources + ' fontes');
  const updLog = await app.run("window.mago.invoke('network:log').then((r) => r.data.length)");
  check('atualizações (app empacotado): nenhuma ferramenta foi acionada (registro vazio, nenhuma busca do Windows Update no Windows) e o resumo de privacidade continua "off"', updLog === 0 && psProcCount('*collect-windows-update.ps1*') === 0 && (await app.run("window.mago.invoke('privacy:summary').then((r) => r.data.networkRequests)")) === 'off', 'registro ' + updLog);
  // Fase 11: a Home, o botão ▶, os cuidados e o "Atualizar tudo" no pacote. NADA é executado: o ▶ só abre a janela e é cancelado.
  await app.go('#/app', '[data-testid=home-page]');
  await app.waitFor("!!document.querySelector('[data-testid=home-cta]') && !/Carregando/.test(document.querySelector('[data-testid=home-cta]').textContent)", 'Home carregada', 30000);
  const homePkg = await app.run("({ title: document.querySelector('[data-testid=home-hero] h1').textContent, tiles: [...document.querySelectorAll('.home-tile')].length, features: document.querySelectorAll('[data-testid=home-feature]').length, groups: document.querySelectorAll('[data-testid=home-group]').length, cta: document.querySelector('[data-testid=home-cta]').textContent })");
  check('Home (app empacotado): cumprimenta, mostra as 4 ações rápidas, as 17 funcionalidades em 4 grupos e o ▶ do estado atual', /Teste Empacotado/.test(homePkg.title) && homePkg.tiles === 4 && homePkg.features === 17 && homePkg.groups === 4 && /Otimizar agora|Nada a aplicar/.test(homePkg.cta), homePkg.cta.replace(/\s+/g, ' ').slice(0, 60));
  const navPkg = await app.run("({ links: document.querySelectorAll('.sidebar .nav-link').length, icons: document.querySelectorAll('.sidebar .nav-link svg.nav-icon').length, titles: document.querySelectorAll('.nav-title').length, active: [...document.querySelectorAll('.sidebar .nav-link.active')].map((a) => a.textContent), inputLag: [...document.querySelectorAll('.sidebar .nav-link')].some((a) => new URL(a.href).hash === '#/app/input-lag') })");
  // A apresentação deste roteiro escolhe um jogo, então o perfil é Jogos e o menu ganha o item "Input lag" (Etapa 2): Home + 16.
  check('menu lateral (app empacotado, perfil Jogos): Home e mais 20 itens (21, com o Input lag), todos com ícone, em 5 grupos, e só a Home marcada', navPkg.links === 21 && navPkg.icons === 21 && navPkg.inputLag === true && navPkg.titles === 5 && navPkg.active.length === 1 && navPkg.active[0] === 'Home', JSON.stringify(navPkg));
  await app.go('#/app/tutoriais', 'article[data-tutorial]');
  await app.click('[data-testid=logo-home]');
  await app.waitFor(app.exists('[data-testid=home-page]'), 'Home pela logo');
  check('Home (app empacotado): a logo da barra lateral leva à Home de qualquer página', (await app.run('location.hash')) === '#/app');
  const plan11 = await app.run("window.mago.invoke('engine:plan').then((r) => (r.ok ? r.data.recommendations.filter((x) => x.category === 'automatic' && x.action).map((x) => x.ruleId) : []))");
  const binPkg = await app.run("window.mago.invoke('scan:latest').then((r) => (r.ok && r.data ? r.data.storage.temp.recycleBinItems : null))");
  check('análise (app empacotado): a coleta nova da Lixeira roda do pacote (script com hash conferido) e devolve a contagem', binPkg !== null && binPkg.confidence === 'verified' && Number.isInteger(binPkg.value), JSON.stringify(binPkg?.value));
  if (plan11.length > 0) {
    await app.click('[data-testid=home-play-optimize]');
    await app.waitFor("document.querySelector('[data-testid=play-dialog]')?.open === true && !!document.querySelector('[data-testid=play-items]')", 'janela do ▶ (pacote)', 90000);
    const dlgPkg = await app.run("({ items: [...document.querySelectorAll('[data-testid=play-item]')].map((i) => i.dataset.rule), goDisabled: document.querySelector('[data-testid=play-go]')?.disabled })");
    check('▶ (app empacotado): a janela lê o Windows pelo pacote e mostra exatamente as alterações automáticas do plano', JSON.stringify([...dlgPkg.items].sort()) === JSON.stringify([...plan11].sort()), dlgPkg.items.join(','));
    await app.click('[data-testid=play-cancel]');
    await app.waitFor("!document.querySelector('[data-testid=play-dialog]')", 'janela fechada (pacote)');
    check('▶ (app empacotado): cancelar não executa nada (nenhuma execução no histórico)', (await app.run("window.mago.invoke('history:list').then((r) => r.data.length)")) === 0);
  } else {
    check('▶ (app empacotado): este computador não tem alteração automática recomendada agora (nada a abrir)', true);
  }
  await app.go('#/app/cuidados', '[data-testid=care-page]');
  await app.waitFor(app.exists('[data-testid=care-panel]'), 'cuidados');
  const carePkg = [];
  for (const id of ['practices', 'caution', 'low-impact']) {
    await app.click('[data-testid=care-tab-' + id + ']');
    await app.waitFor("document.querySelector('[data-testid=care-panel]').dataset.category === '" + id + "'", 'aba ' + id);
    carePkg.push(await app.run("document.querySelectorAll('[data-testid=care-item]').length"));
  }
  check('Cuidados (app empacotado): 3 categorias com 8, 6 e 4 itens', JSON.stringify(carePkg) === '[8,6,4]', JSON.stringify(carePkg));
  await app.go('#/app/atualizacoes', '[data-testid=updates-winget]');
  const upgPkg = await app.run("({ disabled: document.querySelector('[data-testid=upgrade-all]').disabled, text: document.querySelector('[data-testid=upgrade-panel]').textContent })");
  check('Atualizar tudo (app empacotado): com a permissão das ferramentas desligada o ▶ fica bloqueado, e o motivo aparece', upgPkg.disabled === true && /Ligue a permissão das ferramentas da Microsoft/.test(upgPkg.text));
  check('Atualizar tudo (app empacotado): a pré-visualização recusa ("permissão") e nenhuma ferramenta é acionada (registro vazio)', (await app.run("window.mago.invoke('updates:upgrade-preview').then((r) => r.ok && /permissão/.test(r.data.unavailableReason ?? ''))")) === true && (await app.run("window.mago.invoke('network:log').then((r) => r.data.length)")) === 0);
  check('IPC (app empacotado): "app:open-settings" só aceita o id de uma página da lista fixa', (await app.run("Promise.all([{ page: 'ms-settings:privacy' }, { page: 'x' }, {}].map((p) => window.mago.invoke('app:open-settings', p).then((r) => (r.ok ? 'aceitou' : r.error.code)))).then((r) => r.join())")) === 'VALIDATION,VALIDATION,VALIDATION');
  await app.go('#/app/configuracoes', '.danger-zone');
  check('configurações e privacidade renderizam', true);

  const privacy = await app.run("window.mago.invoke('privacy:summary').then((r) => r.data)");
  check('a tela de privacidade mostra a pasta de dados que o app realmente usa', path.resolve(privacy.dataDir).toLowerCase() === path.resolve(app.userData).toLowerCase(), String(privacy.dataDir).slice(-28));
  check('o banco de dados foi criado no perfil isolado', existsSync(path.join(app.userData, 'mago.db')), app.userData.slice(-28));
  const logFile = path.join(app.userData, 'logs', 'mago.log');
  const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
  check('o log registra a abertura do app e nenhum erro', /Mago .* iniciado/.test(log) && !/ ERROR /.test(log), log.split('\n').filter(Boolean).slice(0, 1).join('').slice(0, 70));
  // a análise real deste PC serve de base para o bloco E (uma análise "antiga" derivada dela)
  realScan = await app.run("window.mago.invoke('scan:latest').then((r) => (r.ok ? r.data : null))");
  check('(preparo) a análise real foi lida do app empacotado para o bloco da análise antiga', realScan !== null && realScan.schema >= 3 && typeof realScan.storage?.temp?.recycleBinItems?.value === 'number', 'esquema ' + realScan?.schema);
  await app.close();
  app = null;
  const realAfter = existsSync(realData) ? statSync(realData).mtimeMs : null;
  check('a pasta de dados real do app (%APPDATA%\\Mago) não foi tocada', realBefore === realAfter, realBefore === null ? 'não existia' : 'inalterada');


  /* ───────────── D) apresentação inicial e "Manter-me conectado": o MESMO perfil reaberto várias vezes (o que sobrevive a fechar o app) ───────────── */
  {
    const { DatabaseSync } = await import('node:sqlite');
    sessionProfile = mkdtempSync(path.join(os.tmpdir(), 'mago-pkg-session-'));
    const profile = sessionProfile;
    const tokenFile = path.join(profile, 'remembered-session.bin');
    const EMAIL_D = 'sessao@exemplo.com';
    const sessionRows = () => {
      const db = new DatabaseSync(path.join(profile, 'mago.db'), { readOnly: true });
      try {
        return db.prepare('SELECT user_id, token_hash, created_at, last_used_at, expires_at FROM remembered_sessions').all();
      } finally {
        db.close();
      }
    };
    const sleepD = (ms) => new Promise((r) => setTimeout(r, ms));
    const sessionOf = (a) => a.run("window.mago.invoke('auth:session').then((r) => (r.data ? r.data.email : null))");

    // L1: primeiro acesso → apresentação inicial (com o bloqueio das páginas), escolha do jogo, login COM a opção
    app = await launchApp(exe, { userData: profile });
    if (!app.windowUrl) throw new Error('O app não abriu (sessão, abertura 1).');
    await app.waitFor(app.exists('.landing h1'), 'apresentação (abertura 1)');
    await app.signUp('Sessão Mantida', EMAIL_D, PASSWORD, { onboarding: 'stay' });
    check('primeiro acesso (app empacotado): depois do cadastro vem a apresentação inicial (e não o painel)', (await app.run('location.hash')) === '#/boas-vindas' && (await app.run("!document.querySelector('.sidebar')")));
    await app.run("location.hash = '#/app/diagnostico'");
    await sleepD(900);
    check('apresentação (app empacotado): enquanto não termina, as páginas do app voltam para ela', (await app.run('location.hash')) === '#/boas-vindas');
    for (let i = 0; i < 6; i++) await app.click('[data-testid=onb-next]');
    await app.waitFor(app.exists('[data-testid=onb-games]'), 'escolha do jogo');
    check('apresentação (app empacotado): a etapa 7 de 7 mostra os 7 jogos, cada um com o seu emblema', /etapa 7 de 7/.test(await app.run("document.querySelector('[data-testid=onb-count]').textContent")) && (await app.run("document.querySelectorAll('input[name=onboarding-game]').length")) === 7 && (await app.run("document.querySelectorAll('[data-testid=onb-games] .game-badge').length")) === 7);
    await app.click('input[name=onboarding-game][value=single-player]');
    await app.waitFor(app.exists('[data-testid=onb-chosen]'), 'jogo escolhido');
    await app.click('[data-testid=onb-finish]');
    await app.waitFor(app.exists('.sidebar'), 'app depois da apresentação');
    const ob = await app.run("window.mago.invoke('onboarding:get').then((r) => r.data)");
    const prefs = await app.run("window.mago.invoke('prefs:get').then((r) => r.data)");
    check('apresentação (app empacotado): concluir grava "concluída" (não pulada) e o jogo escolhido vira o perfil Jogos', ob.done === true && ob.skipped === false && prefs.goal === 'gaming-fps' && prefs.game === 'single-player', JSON.stringify({ ob, prefs }));
    await app.click('.sidebar-user button');
    await app.waitFor(app.exists('.auth-card'), 'login');
    await app.signIn(EMAIL_D, PASSWORD, { remember: true });
    check('login com a opção (app empacotado): a apresentação NÃO volta (já concluída) e a sessão fica mantida', !(await app.run(app.exists('[data-testid=onboarding]'))) && (await app.run("window.mago.invoke('auth:remember-info').then((r) => r.data.active && r.data.supported)")) === true);
    const remInfo1 = await app.run("window.mago.invoke('auth:remember-info').then((r) => r.data)");
    const tokenBytes = existsSync(tokenFile) ? readFileSync(tokenFile) : Buffer.alloc(0);
    check('sessão mantida (app empacotado): o token fica em arquivo cifrado pelo Windows (nenhum "token" legível)', tokenBytes.length > 20 && !tokenBytes.toString('utf8').includes('token') && !tokenBytes.toString('utf16le').includes('token'), tokenBytes.length + ' bytes');
    await app.close({ keepData: true });
    app = null;
    const rows1 = sessionRows();
    check('sessão mantida (app empacotado): o banco guarda só o hash (64 hexadecimais), as datas e uma sessão', rows1.length === 1 && /^[0-9a-f]{64}$/.test(rows1[0].token_hash) && rows1[0].expires_at > rows1[0].created_at, rows1.length ? rows1[0].token_hash.slice(0, 12) : 'sem linha');

    // L2: fechou e abriu o app: a sessão volta SOZINHA, sem apresentação, com o jogo salvo
    app = await launchApp(exe, { userData: profile });
    if (!app.windowUrl) throw new Error('O app não abriu (sessão, abertura 2).');
    await app.waitFor(app.exists('.sidebar'), 'sessão restaurada ao abrir o app', 40000);
    const email2 = await sessionOf(app);
    const prefs2 = await app.run("window.mago.invoke('prefs:get').then((r) => r.data)");
    const rem2 = await app.run("window.mago.invoke('auth:remember-info').then((r) => r.data)");
    check('sessão mantida (app empacotado): reabrir o app entra direto na conta (sem pedir a senha), sem repetir a apresentação, com o jogo salvo', email2 === EMAIL_D && (await app.run('location.hash')).startsWith('#/app') && !(await app.run(app.exists('[data-testid=onboarding]'))) && prefs2.game === 'single-player', String(email2));
    check('sessão mantida (app empacotado): cada abertura renova a validade (30 dias, até o teto de 90)', rem2.active === true && rem2.expiresAt >= remInfo1.expiresAt, `${new Date(remInfo1.expiresAt).toISOString()} → ${new Date(rem2.expiresAt).toISOString()}`);
    await app.go('#/app/configuracoes', '[data-testid=remember-section]');
    await app.waitFor("document.querySelector('[data-testid=remember-section]').dataset.active !== 'loading'", 'sessão mantida consultada');
    check('Configurações (app empacotado): mostra a sessão mantida e o botão "Esquecer este computador"', (await app.run("document.querySelector('[data-testid=remember-section]').dataset.active")) === 'true');
    await app.click('[data-testid=remember-revoke]');
    await app.waitFor("document.querySelector('[data-testid=remember-section]').dataset.active === 'false'", 'sessão esquecida');
    check('"Esquecer este computador" apaga o arquivo do token na hora', !existsSync(tokenFile));
    await app.close({ keepData: true });
    app = null;

    // L3: sem a sessão mantida, o login volta; entra de novo COM a opção e o arquivo é adulterado
    app = await launchApp(exe, { userData: profile });
    if (!app.windowUrl) throw new Error('O app não abriu (sessão, abertura 3).');
    await app.waitFor(app.exists('.landing h1'), 'apresentação (abertura 3)');
    check('depois de "Esquecer este computador" (app empacotado): reabrir o app pede o login de novo', (await sessionOf(app)) === null);
    await app.signIn(EMAIL_D, PASSWORD, { remember: true });
    check('entrar de novo com a opção cria outra sessão mantida (arquivo cifrado de novo)', existsSync(tokenFile));
    await app.close({ keepData: true });
    app = null;
    const damaged = readFileSync(tokenFile);
    damaged[Math.floor(damaged.length / 2)] ^= 0x01; // um bit no meio: o Windows não decifra mais
    writeFileSync(tokenFile, damaged);

    // L4: arquivo adulterado → o Mago recusa, apaga a sessão e mostra o login (nunca "entra assim mesmo")
    app = await launchApp(exe, { userData: profile });
    if (!app.windowUrl) throw new Error('O app não abriu (sessão, abertura 4).');
    await app.waitFor(app.exists('.landing h1'), 'apresentação (abertura 4)');
    const rem4 = await app.run("window.mago.invoke('auth:remember-info').then((r) => r.data)");
    check('arquivo do token adulterado (app empacotado): o Mago NÃO entra na conta, apaga o arquivo e mostra o login', (await sessionOf(app)) === null && rem4.active === false && !existsSync(tokenFile));
    // trocar a senha revoga a sessão mantida
    await app.signIn(EMAIL_D, PASSWORD, { remember: true });
    check('(preparo) nova sessão mantida criada', existsSync(tokenFile));
    const change = await app.run("window.mago.invoke('auth:change-password', { currentPassword: '" + PASSWORD + "', newPassword: 'another horse battery 9' }).then((r) => (r.ok ? 'ok' : r.error.code))");
    check('trocar a senha (app empacotado) encerra a sessão mantida: o arquivo some e a informação diz "inativa"', change === 'ok' && !existsSync(tokenFile) && (await app.run("window.mago.invoke('auth:remember-info').then((r) => r.data.active)")) === false, change);
    await app.close({ keepData: true });
    app = null;
    check('sem sessão mantida no banco depois de tudo (app empacotado)', sessionRows().length === 0);
  }


  /* ───────────── E) atualização sobre uma instalação anterior: o app novo abre um banco com uma análise ANTIGA (esquema 2, sem os campos da Lixeira) ───────────── */
  {
    const { DatabaseSync } = await import('node:sqlite');
    oldProfile = mkdtempSync(path.join(os.tmpdir(), 'mago-pkg-old-'));
    const EMAIL_E = 'antiga@exemplo.com';
    app = await launchApp(exe, { userData: oldProfile });
    if (!app.windowUrl) throw new Error('O app não abriu (análise antiga, abertura 1).');
    await app.waitFor(app.exists('.landing h1'), 'apresentação (análise antiga)');
    await app.signUp('Conta Antiga', EMAIL_E, PASSWORD);
    await app.close({ keepData: true });
    app = null;

    // O que um app das Fases 0 a 10 deixaria no banco: a análise real deste PC (lida no bloco A), com o formato antigo.
    const old = structuredClone(realScan);
    old.id = 'antiga-' + String(old.id);
    old.schema = 2;
    delete old.storage.temp.recycleBinItems;
    delete old.storage.temp.recycleBinMB;
    const summary = {
      id: old.id,
      createdAt: old.finishedAt,
      durationMs: old.durationMs,
      cpu: old.cpu.name.value,
      gpus: old.gpus.map((g) => g.name.value),
      memoryGB: old.memory.totalGB.value,
      completeness: { verified: old.completeness.verified, estimated: old.completeness.estimated, unavailable: old.completeness.unavailable },
      attentionCount: old.observations.filter((o) => o.severity === 'attention').length
    };
    const db = new DatabaseSync(path.join(oldProfile, 'mago.db'));
    const uid = db.prepare('SELECT id FROM users WHERE email = ?').get(EMAIL_E).id;
    db.prepare('INSERT INTO scans (id, user_id, created_at, duration_ms, summary, payload) VALUES (?, ?, ?, ?, ?, ?)').run(old.id, uid, old.finishedAt, old.durationMs, JSON.stringify(summary), JSON.stringify(old));
    db.close();

    app = await launchApp(exe, { userData: oldProfile });
    if (!app.windowUrl) throw new Error('O app não abriu (análise antiga, abertura 2).');
    await app.waitFor(app.exists('.landing h1'), 'apresentação (análise antiga, abertura 2)');
    await app.signIn(EMAIL_E, PASSWORD);
    const stale = await app.run("window.mago.invoke('scan:latest').then((r) => (r.ok && r.data ? { schema: r.data.schema, hasBin: r.data.storage.temp.recycleBinItems !== undefined } : null))");
    check('análise antiga (app empacotado): o banco entrega a análise de esquema 2, sem os campos da Lixeira', stale !== null && stale.schema === 2 && stale.hasBin === false, JSON.stringify(stale));

    await app.go('#/app', '[data-testid=home-page]');
    await app.waitFor("!!document.querySelector('[data-testid=home-cta]') && !/Carregando/.test(document.querySelector('[data-testid=home-cta]').textContent)", 'Home com análise antiga', 30000);
    const homeOld = await app.run("({ again: !!document.querySelector('[data-testid=home-play-scan]'), optimize: !!document.querySelector('[data-testid=home-play-optimize]'), cta: document.querySelector('[data-testid=home-cta]').textContent, chips: document.querySelector('.home-chips')?.textContent ?? '' })");
    check('análise antiga (app empacotado): a Home abre e oferece "Analisar de novo" (não oferece otimizar com uma análise que não leu a Lixeira)', homeOld.again && !homeOld.optimize && /Analisar de novo/.test(homeOld.cta) && /há /.test(homeOld.chips), homeOld.cta.replace(/\s+/g, ' ').slice(0, 50));

    const pagesOld = [];
    for (const [hash, ready] of [
      ['#/app/painel', '.cbar'],
      ['#/app/diagnostico', '.fact'],
      ['#/app/recomendacoes', '.noscan'],
      ['#/app/execucao', '.noscan'],
      ['#/app/atualizacoes', '[data-testid=updates-page]'],
      ['#/app/cuidados', '[data-testid=care-page]']
    ]) {
      await app.go(hash, ready);
      pagesOld.push(hash.replace('#/app/', '') + ':' + (await app.run("!!document.querySelector('.page') && document.querySelector('.page').textContent.length > 40")));
    }
    check('análise antiga (app empacotado): painel, diagnóstico, recomendações, execução, atualizações e cuidados abrem sem quebrar a tela', pagesOld.every((p) => p.endsWith(':true')), pagesOld.join(' '));
    await app.go('#/app/recomendacoes', '.noscan');
    check('análise antiga (app empacotado): Recomendações e Execução explicam que a análise é de uma versão anterior e oferecem analisar de novo', /A análise é de uma versão anterior/.test(await app.run("document.querySelector('.noscan h3').textContent")) && (await app.run("[...document.querySelectorAll('.noscan .btn-primary')].some((b) => /Analisar de novo/.test(b.textContent))")));
    await app.go('#/app/diagnostico', '.fact');
    const factsOld = await app.run("({ facts: document.querySelectorAll('.fact').length, bin: /Itens na Lixeira/.test(document.body.textContent) })");
    check('análise antiga (app empacotado): o diagnóstico lista os dados que a análise antiga tem e não inventa a Lixeira', factsOld.facts > 20 && factsOld.bin === false, JSON.stringify(factsOld));
    // os dados antigos continuam: nada foi apagado ao abrir com o app novo
    check('análise antiga (app empacotado): abrir com o app novo não apaga nem altera a análise guardada', (await app.run("window.mago.invoke('scan:latest').then((r) => (r.ok && r.data ? r.data.schema : null))")) === 2);
    await app.close({ keepData: true });
    app = null;
  }

  /* ───────────── B) script alterado numa cópia do pacote ───────────── */
  copyRoot = mkdtempSync(path.join(os.tmpdir(), 'mago-pkg-copy-'));
  const copyDir = path.join(copyRoot, 'win-unpacked');
  cpSync(path.dirname(exe), copyDir, { recursive: true });
  const copyExe = path.join(copyDir, path.basename(exe));
  const tampered = path.join(copyDir, 'resources', 'scripts', 'collect-hardware.ps1');
  appendFileSync(tampered, '\r\n# alterado depois do build\r\n');
  appendFileSync(path.join(copyDir, 'resources', 'scripts', 'monitor-sampler.ps1'), '\r\n# alterado depois do build\r\n');
  appendFileSync(path.join(copyDir, 'resources', 'scripts', 'collect-updates.ps1'), '\r\n# alterado depois do build\r\n');
  appendFileSync(path.join(copyDir, 'resources', 'scripts', 'collect-windows-update.ps1'), '\r\n# alterado depois do build\r\n');
  app = await launchApp(copyExe);
  if (!app.windowUrl) throw new Error('A cópia do app não abriu.');
  await app.waitFor(app.exists('.landing h1'), 'apresentação (cópia)');
  await app.signUp('Teste Adulterado', 'adulterado@exemplo.com', PASSWORD);
  await app.go('#/app/painel', '.noscan');
  await app.click('.noscan .btn-primary');
  await app.waitFor(app.exists('.cbar') + ' || ' + app.exists('.alert-danger'), 'fim da análise (cópia com script alterado)', 120000);
  const tamperedSections = await scanSections(app);
  const hardware = (tamperedSections ?? []).find((s) => s.id === 'hardware');
  check('script PowerShell alterado depois do build é RECUSADO, não executado', hardware?.status === 'failed' && /foi alterado e não será executado/.test(JSON.stringify(hardware)), hardware ? hardware.status + ': ' + (hardware.errors[0] ?? hardware.message).slice(0, 70) : 'sem resultado');
  const others = (tamperedSections ?? []).filter((s) => s.id === 'system' || s.id === 'drivers');
  check('os scripts intactos continuam rodando normalmente', others.length === 2 && others.every((s) => s.status !== 'failed'), others.map((s) => s.id + ':' + s.status).join(' '));
  await app.go('#/app/monitoramento', '[data-testid=monitor-page]');
  await app.waitFor(app.exists('.monitor-page .alert-danger'), 'erro do monitoramento (cópia com script alterado)', 30000);
  const monitorError = await app.run("document.querySelector('.monitor-page .alert-danger').textContent");
  check('leitor do monitoramento alterado depois do build é RECUSADO: a tela diz por quê e nenhum leitor roda', /foi alterado e não será executado/.test(monitorError) && samplerCount() === 0, monitorError.slice(0, 90));
  // Fase 10: os dois scripts de atualizações alterados também são recusados. A permissão das ferramentas é ligada SÓ nesta cópia (perfil isolado);
  // a busca é pedida, mas o Mago recusa o script antes de executar qualquer coisa, então nenhuma busca do Windows Update roda.
  await app.go('#/app/atualizacoes', '[data-testid=updates-page]');
  await app.waitFor("/foi alterado e não será executado/.test(document.body.textContent)", 'erro da leitura local (cópia com script alterado)', 30000);
  check('leitura local das atualizações alterada depois do build é RECUSADA: a tela diz por quê', /Não foi possível ler o estado do Windows Update:.*foi alterado e não será executado/.test(await app.run('document.body.textContent')));
  await app.run("window.mago.invoke('network:set', { tools: true }).then((r) => r.ok)");
  await app.go('#/app/configuracoes', '[data-testid=tools-consent]');
  await app.go('#/app/atualizacoes', '[data-testid=updates-windows]');
  await app.waitFor("!!document.querySelector('[data-testid=check-windows-update]') && !document.querySelector('[data-testid=check-windows-update]').disabled", 'botão de procurar liberado (cópia)', 30000);
  await app.click('[data-testid=check-windows-update]');
  await app.waitFor("document.querySelector('[data-testid=updates-windows]')?.dataset.status === 'unavailable'", 'busca recusada (cópia com script alterado)', 60000);
  const wuTampered = await app.run("document.querySelector('[data-testid=updates-windows] [data-testid=check-error]')?.textContent ?? ''");
  check('busca do Windows Update alterada depois do build é RECUSADA: a tela diz por quê e nenhuma busca roda no Windows', /foi alterado e não será executado/.test(wuTampered) && psProcCount('*collect-windows-update.ps1*') === 0, wuTampered.slice(0, 90));
  await app.close();
  app = null;

  /* ───────────── C) app.asar adulterado não inicia ───────────── */
  writeFileSync(tampered, readFileSync(path.join(path.dirname(exe), 'resources', 'scripts', 'collect-hardware.ps1'))); // restaura o script
  const asarFile = path.join(copyDir, 'resources', 'app.asar');
  const asar = readFileSync(asarFile);
  const marker = Buffer.from('mago.db');
  const at = asar.indexOf(marker);
  check('(preparo) achei um trecho do código dentro do app.asar para adulterar', at > 0, 'posição ' + at);
  asar[at + 1] = asar[at + 1] ^ 0x01; // "mago.db" vira "m`go.db"
  writeFileSync(asarFile, asar);
  app = await launchApp(copyExe);
  check('app.asar adulterado: o Mago NÃO inicia (integridade do asar)', app.windowUrl === null, app.windowUrl ? 'abriu mesmo assim' : app.hasExited() ? 'o processo encerrou' : 'sem janela');
  await app.close();
  app = null;

  exitCode = checks.every((c) => c.pass) ? 0 : 1;
} catch (error) {
  console.log('ERRO  ' + (error instanceof Error ? error.message : error));
  checks.push({ name: 'execução do roteiro', pass: false, detail: String(error) });
} finally {
  if (app) await app.close();
  if (copyRoot) rmSync(copyRoot, { recursive: true, force: true });
  if (sessionProfile) rmSync(sessionProfile, { recursive: true, force: true });
  if (oldProfile) rmSync(oldProfile, { recursive: true, force: true });
  const failed = checks.filter((c) => !c.pass).length;
  console.log('\nRESUMO  ' + (checks.length - failed) + '/' + checks.length + ' verificações passaram (app empacotado ' + version + ')');
  process.exit(exitCode);
}
