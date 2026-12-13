// Teste de ponta a ponta no Electron real (usado por scripts/e2e.mjs; não faz parte do app).
// Abre o app compilado (dist/) com um perfil temporário, conduz a interface e confere o resultado.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const outDir = process.env.E2E_OUT;
// O perfil temporário é criado e apagado por scripts/e2e.mjs (depois que o Electron encerra).
const userData = process.env.E2E_USER_DATA ?? fs.mkdtempSync(path.join(os.tmpdir(), 'mago-e2e-'));
app.setPath('userData', userData);
require('../dist/main/main.js'); // registra o start() do app

// Rede de segurança: este script nunca pode ficar preso com uma janela aberta.
setTimeout(() => {
  console.log('ERRO  tempo total excedido (watchdog)');
  app.exit(2);
}, 1_320_000).unref();

const checks = [];
function systemState() {
  const { execFileSync } = require('node:child_process');
  const sys32 = path.join(process.env.SystemRoot, 'System32');
  const read = (exe, args) => {
    try {
      return execFileSync(path.join(sys32, exe), args, { encoding: 'utf8', windowsHide: true });
    } catch (error) {
      return 'erro: ' + String(error.message).slice(0, 80);
    }
  };
  const active = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(read('powercfg.exe', ['/getactivescheme']))?.[0] ?? '?';
  return {
    trim: /NTFS\s+DisableDeleteNotify\s*=\s*(\d)/.exec(read('fsutil.exe', ['behavior', 'query', 'DisableDeleteNotify']))?.[1] ?? '?',
    scheme: active,
    maxCpu: read('powercfg.exe', ['/query', active, 'SUB_PROCESSOR', 'PROCTHROTTLEMAX']).match(/0x[0-9a-f]{8}/gi)?.slice(-2).join('/') ?? '?',
    // o papel de parede da área de trabalho: nenhum teste pode trocá-lo (a ação do papel de parede só é SIMULADA aqui)
    wallpaper: (/WallPaper\s+REG_SZ\s+(.*)/i.exec(read('reg.exe', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper']))?.[1] ?? '?').trim()
  };
}
function check(name, pass, detail = '') {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Pasta isolada que o app enxerga como "temporários do usuário" (ver scripts/e2e.mjs). Nada do TEMP real é tocado.
const sandbox = process.env.E2E_SANDBOX_TEMP;
const DAY = 86_400_000;
function walkFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const st = fs.statSync(p);
        out.push({ rel: path.relative(dir, p), size: st.size, ageDays: (Date.now() - st.mtimeMs) / DAY });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}
const snapshot = () => walkFiles(sandbox).map((x) => x.rel + ':' + x.size).join('|');
function makeFile(rel, bytes, ageDays) {
  const file = path.join(sandbox, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'w');
  fs.ftruncateSync(fd, bytes); // arquivo "esparso": tamanho grande sem gravar tudo
  fs.closeSync(fd);
  const t = new Date(Date.now() - ageDays * DAY);
  fs.utimesSync(file, t, t);
}

app.whenReady().then(async () => {
  let exitCode = 1;
  try {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error('A janela principal não foi criada.');
    const wc = win.webContents;
    win.setSize(1280, 820);
    // A área de transferência e a captura de tela dependem de a janela estar visível e em foco:
    // se outro programa tomar o foco no meio do teste, o resultado seria falso. Por isso ela fica no topo.
    win.setAlwaysOnTop(true);
    const refocus = () => {
      win.show();
      win.focus();
      wc.focus();
    };
    refocus();

    const run = (js) => wc.executeJavaScript(js, true);
    const waitFor = async (js, label, timeout = 12000) => {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        try {
          if (await run(js)) return true;
        } catch {
          /* a página pode estar trocando */
        }
        await sleep(100);
      }
      throw new Error(`Tempo esgotado esperando: ${label}`);
    };
    const exists = (sel) => `!!document.querySelector(${JSON.stringify(sel)})`;
    // A captura é evidência, não verificação: se o compositor falhar (janela encoberta), tenta de novo e segue.
    const overflowPages = [];
    const shot = async (name) => {
      try {
        const wide = await run(`(() => { const m = document.querySelector('.app-main') ?? document.scrollingElement; return m.scrollWidth > m.clientWidth + 1; })()`);
        if (wide) overflowPages.push(name);
      } catch {
        /* a página pode estar trocando */
      }
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          await sleep(250);
          const image = await wc.capturePage();
          fs.writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
          return;
        } catch (error) {
          refocus();
          await sleep(400 * attempt);
          if (attempt === 4) console.log(`AVISO  captura "${name}" não gravada: ${error instanceof Error ? error.message : error}`);
        }
      }
    };
    const click = (sel) => run(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const fill = async (sel, text) => {
      await run(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.select(); })()`);
      await wc.insertText(text);
    };
    const go = async (hash, readySel) => {
      await run(`location.hash = ${JSON.stringify(hash)}`);
      await waitFor(exists(readySel), `${hash} → ${readySel}`);
    };

    // Trava: só cria arquivos se o app REALMENTE enxerga a pasta isolada como TEMP. Senão, aborta sem tocar em nada.
    if (
      !sandbox ||
      !sandbox.includes('mago-e2e-sandbox-') ||
      path.resolve(os.tmpdir()).toLowerCase() !== path.resolve(sandbox).toLowerCase() ||
      path.resolve(process.env.TEMP ?? '').toLowerCase() !== path.resolve(sandbox).toLowerCase()
    ) {
      throw new Error('O app não está usando o TEMP isolado do teste; o roteiro não cria nem apaga arquivos assim.');
    }
    check('o TEMP do app é a pasta isolada do teste (nenhum arquivo real é tocado)', true, sandbox.slice(-40));
    const systemBefore = systemState();
    makeFile('old-big.bin', 600 * 1024 * 1024, 10); // 600 MB com 10 dias
    makeFile(path.join('sub', 'old-small-1.tmp'), 4096, 20);
    makeFile(path.join('sub', 'deep', 'old-small-2.tmp'), 8192, 9);
    makeFile('edge-6days.tmp', 1024, 6); // 6 dias: tem que ficar
    makeFile('recent.tmp', 2048, 1); // 1 dia: tem que ficar
    const sandboxAtStart = snapshot();

    const PASSWORD = 'correct horse battery';
    const EMAIL = 'ana@exemplo.com';

    // ── Apresentação ──
    await waitFor(exists('.landing h1'), 'apresentação');
    check('apresentação carrega', true, (await run(`document.querySelector('.landing h1').textContent`)).slice(0, 40));
    await shot('01-landing-hero');
    for (const [i, id] of ['problema', 'diferenciais', 'niveis', 'privacidade', 'avaliacoes', 'estado'].entries()) {
      await run(`document.getElementById(${JSON.stringify(id)}).scrollIntoView({block:'start'})`);
      await shot(`02-landing-${i + 1}-${id}`);
    }
    check(
      'avaliações: estado vazio honesto, sem depoimentos inventados',
      await run(`!!document.querySelector('.reviews-empty') && !document.querySelector('.reviews')`)
    );

    // ── Isolamento de segurança do renderer ──
    const iso = await run(`({
      require: typeof window.require, process: typeof window.process, module: typeof window.module,
      keys: Object.keys(window.mago || {}),
    })`);
    check('renderer isolado: sem require/process/module', iso.require === 'undefined' && iso.process === 'undefined' && iso.module === 'undefined', JSON.stringify(iso));
    check('ponte expõe somente "invoke" e "on"', JSON.stringify([...iso.keys].sort()) === '["invoke","on"]', JSON.stringify(iso.keys));
    const badEvent = await run(`(() => { try { window.mago.on('fs:watch', () => {}); return 'aceitou'; } catch (e) { return 'recusou: ' + e.message; } })()`);
    check('preload recusa evento fora do contrato', String(badEvent).startsWith('recusou'), badEvent);

    const badChannel = await run(`window.mago.invoke('fs:read', {}).then(() => 'resolveu', (e) => 'recusou: ' + e.message)`);
    check('preload recusa canal fora do contrato', String(badChannel).startsWith('recusou'), badChannel);

    const unauth = await run(`window.mago.invoke('privacy:summary').then((r) => r.ok ? 'ok' : r.error.code)`);
    check('canal privado sem sessão → AUTH_REQUIRED', unauth === 'AUTH_REQUIRED', unauth);

    const net = await run(`fetch('https://example.com').then(() => 'permitido', () => 'bloqueado')`);
    check('CSP bloqueia conexões de rede', net === 'bloqueado', net);

    await run(`window.open('https://example.com')`);
    await run(`location.href = 'https://example.com'`).catch(() => {});
    await sleep(700);
    check('navegação externa e janelas novas barradas', wc.getURL().startsWith('file://') && BrowserWindow.getAllWindows().length === 1, wc.getURL().slice(0, 40));

    // ── Cadastro ──
    await go('#/cadastro', 'input[name=email]');
    await shot('03-register-empty');
    await click('button[type=submit]');
    await waitFor(exists('.field-error'), 'erros de validação');
    check('cadastro vazio mostra erros por campo', (await run(`document.querySelectorAll('.field-error').length`)) === 3);
    await fill('input[name=name]', 'Ana Souza');
    await fill('input[name=email]', 'ANA@Exemplo.com');
    await fill('input[name=password]', 'password123');
    await click('button[type=submit]');
    await waitFor(`/comum/.test(document.body.textContent)`, 'senha comum recusada');
    check('senha comum é recusada', true);
    await fill('input[name=password]', PASSWORD);
    await shot('04-register-filled');
    await click('button[type=submit]');
    await waitFor(exists('[data-testid=recovery-code]'), 'código de recuperação');
    const code = await run(`document.querySelector('[data-testid=recovery-code]').textContent`);
    check('código de recuperação exibido no formato esperado', /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(code), code.replace(/./g, '•').slice(0, 8));
    check('botão "Entrar" travado até confirmar o código', await run(`document.querySelector('.recovery .btn-primary').disabled`));
    refocus();
    await click('.recovery-actions button');
    await waitFor(`/Copiado|Não foi possível copiar/.test(document.querySelector('.recovery-actions').textContent)`, 'cópia');
    const copied = await run(`document.querySelector('.recovery-actions').textContent`);
    check('copiar código para a área de transferência', /Copiado/.test(copied), copied.slice(0, 60));
    {
      const { clipboard } = require('electron');
      let clip = '';
      for (let i = 0; i < 20 && clip !== code; i++) {
        clip = await clipboard.readText(); // assíncrono desde o Electron 44
        if (clip !== code) await sleep(100);
      }
      check(
        'a área de transferência recebeu o código',
        clip === code,
        `lido: ${clip.length} caracteres, esperado: ${code.length}`
      );
    }
    await shot('05-register-recovery-code');
    await click('.recovery input[type=checkbox]');
    await click('.recovery .btn-primary');

    // ── Fase 11: apresentação inicial do primeiro acesso ──
    const sameSetP11 = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    await waitFor(exists('[data-testid=onboarding]'), 'apresentação inicial do primeiro acesso');
    check('primeiro acesso: depois do cadastro aparece a apresentação inicial (e não o painel), sem o menu do app', (await run(`location.hash`)) === '#/boas-vindas' && (await run(`!document.querySelector('.sidebar')`)));
    const onb1 = await run(`({ count: document.querySelector('[data-testid=onb-count]').textContent, title: document.querySelector('[data-testid=onb-title]').textContent, back: document.querySelector('[data-testid=onb-back]').disabled, points: document.querySelectorAll('.onb-points li').length })`);
    check('apresentação: começa na etapa 1 de 7 (6 passos e a escolha do jogo), com "Voltar" bloqueado e um título e pontos próprios', /etapa 1 de 7/.test(onb1.count) && onb1.back === true && onb1.title.length > 5 && onb1.points >= 2, onb1.count);
    await shot('p11-01-apresentacao');
    // enquanto a apresentação não termina, as páginas do app ficam fechadas
    await run(`location.hash = '#/app/diagnostico'`);
    await sleep(800);
    check('enquanto a apresentação não termina, abrir uma página do app volta para ela', (await run(`location.hash`)) === '#/boas-vindas' && (await run(exists('[data-testid=onboarding]'))));
    // avançar passo a passo e voltar
    const seenTitles = new Set([onb1.title]);
    await click('[data-testid=onb-next]');
    await waitFor(`/etapa 2 de 7/.test(document.querySelector('[data-testid=onb-count]').textContent)`, 'etapa 2');
    seenTitles.add(await run(`document.querySelector('[data-testid=onb-title]').textContent`));
    await click('[data-testid=onb-back]');
    await waitFor(`/etapa 1 de 7/.test(document.querySelector('[data-testid=onb-count]').textContent)`, 'voltar à etapa 1');
    check('apresentação: "Continuar" avança e "Voltar" recua, um passo por vez', seenTitles.size === 2);
    // pular a apresentação leva direto à escolha do jogo
    await click('[data-testid=onb-skip]');
    await waitFor(exists('[data-testid=onb-games]'), 'escolha do jogo depois de pular');
    const games1 = await run(`({ count: document.querySelector('[data-testid=onb-count]').textContent, radios: [...document.querySelectorAll('input[name=onboarding-game]')].map((i) => i.value), badges: document.querySelectorAll('[data-testid=onb-games] .game-badge').length, chosen: !!document.querySelector('[data-testid=onb-chosen]') })`);
    check('"Pular a apresentação" leva à escolha do jogo (etapa 7 de 7): os 7 jogos, cada um com o seu emblema, nenhum pré-escolhido', /etapa 7 de 7/.test(games1.count) && games1.radios.length === 7 && games1.badges === 7 && games1.chosen === false && sameSetP11(games1.radios, ['valorant', 'fortnite', 'warzone', 'arc-raiders', 'gta-fivem', 'cs2', 'single-player']), games1.radios.join(','));
    await shot('p11-02-escolha-do-jogo');
    // "Escolher o jogo depois": conclui sem mexer no perfil
    await click('[data-testid=onb-skip]');
    await waitFor(exists('.sidebar'), 'painel depois da apresentação');
    const ob1 = await run(`window.mago.invoke('onboarding:get').then((r) => r.data)`);
    const prefs1 = await run(`window.mago.invoke('prefs:get').then((r) => r.data)`);
    check('concluir pulando grava "concluída (pulada)" na conta e não muda o perfil nem o jogo', ob1.done === true && ob1.skipped === true && ob1.doneAt > 0 && prefs1.game === null && prefs1.goal === 'general' && prefs1.level === 'basic', JSON.stringify({ ob1, prefs1 }));
    await run(`location.reload()`);
    await waitFor(exists('.sidebar'), 'painel depois de recarregar');
    check('a apresentação só aparece uma vez: recarregar a tela abre o painel, e abrir /boas-vindas à mão volta ao painel', (await run(`location.hash`)) === '#/app' && (await (async () => { await run(`location.hash = '#/boas-vindas'`); await sleep(700); return (await run(`location.hash`)) === '#/app'; })()));

    // ── Home, menu e Painel ──
    await waitFor(exists('.sidebar'), 'app');
    await waitFor(exists('[data-testid=home-page]'), 'Home');
    check('depois da apresentação inicial entra na Home (a página de entrada, separada do Painel)', (await run(`location.hash`)) === '#/app' && (await run(exists('[data-testid=home-hero]'))));
    const navInfo = await run(`({ links: document.querySelectorAll('.sidebar .nav-link').length, icons: document.querySelectorAll('.sidebar .nav-link svg.nav-icon').length, active: [...document.querySelectorAll('.sidebar .nav-link.active')].map((a) => a.textContent), titles: [...document.querySelectorAll('.nav-title')].map((t) => t.textContent) })`);
    check('menu lateral: Home e mais 20 itens (21), todos com ícone, em 5 grupos (Analisar, Otimizar, Ferramentas, Resultados, Aprender), e só o item atual (Home) marcado', navInfo.links === 21 && navInfo.icons === 21 && navInfo.titles.join('|') === 'Analisar|Otimizar|Ferramentas|Resultados|Aprender' && navInfo.active.length === 1 && navInfo.active[0] === 'Home', JSON.stringify(navInfo));
    await shot('06-home');

    // ── Fase 1: painel sem análise, análise REAL deste computador e conferência com fonte independente ──
    await go('#/app/painel', '.noscan');
    await shot('06-dashboard');
    check(
      'painel sem análise mostra o estado vazio, sem dados de exemplo',
      await run(`!!document.querySelector('.noscan') && !document.querySelector('.stat') && !document.querySelector('.fact')`)
    );
    await shot('p1-01-dashboard-vazio');
    await go('#/app/recomendacoes', '.noscan');
    check(
      'recomendações sem análise: pedem a análise e não inventam nada',
      await run(`/Ainda não há uma análise/.test(document.body.textContent) && !document.querySelector('.rec') && !document.querySelector('.summary-row')`)
    );
    await go('#/app/painel', '.noscan');
    await click('.noscan .btn-primary');
    await waitFor(exists('.pbar'), 'barra de andamento');
    await shot('p1-02-analise-em-andamento');
    await waitFor(exists('.cbar'), 'resultado da análise', 90000);
    check('a análise real termina na tela de diagnóstico', (await run(`location.hash`)) === '#/app/diagnostico');
    const diag = await run(`({
      observations: document.querySelectorAll('.obs-list > li').length,
      pills: [...document.querySelectorAll('.pill')].map((p) => p.textContent).length,
      legend: document.querySelector('.cbar-legend')?.textContent ?? '',
      sections: document.querySelectorAll('details').length,
    })`);
    const counts = [...diag.legend.matchAll(/(\d+)/g)].map((m) => Number(m[1]));
    check('diagnóstico mostra completude (verificados/estimados/indisponíveis)', counts.length === 3 && counts[0] > counts[1] && counts.reduce((a, b) => a + b, 0) > 40, diag.legend.trim());
    check('diagnóstico lista observações', diag.observations >= 1, `${diag.observations} observações`);
    await shot('p1-03-diagnostico-topo');
    await run(`document.querySelector('.app-main').scrollTo(0, 1100)`);
    await shot('p1-04-diagnostico-meio');
    await run(`document.querySelector('.app-main').scrollTo(0, 2400)`);
    await shot('p1-05-diagnostico-baixo');

    // Conferência com uma fonte independente: o Node lê CPU e memória por outro caminho que o Mago.
    const nodeOs = require('node:os');
    const norm = (t) => t.replace(/\s+/g, ' ').trim();
    await go('#/app/painel', '.stat');
    const dashText = norm(await run(`document.body.textContent`));
    const statCount = await run(`document.querySelectorAll('.stat').length`);
    check('painel com análise mostra os 6 cartões de resumo', statCount === 6, `${statCount} cartões`);
    check('modelo da CPU no painel = modelo lido pelo Node', dashText.includes(norm(nodeOs.cpus()[0].model)), norm(nodeOs.cpus()[0].model));
    const threads = Number(/(\d+)\s*threads/.exec(await run(`document.querySelector('.stat').textContent`))?.[1]);
    check('threads no painel = processadores lógicos lidos pelo Node', threads === nodeOs.cpus().length, `${threads} vs ${nodeOs.cpus().length}`);
    const ramText = await run(`[...document.querySelectorAll('.stat')].find((s) => /Memória RAM/.test(s.textContent)).textContent`);
    const ramGB = Number(/([\d.,]+)\s*GB/.exec(ramText)?.[1].replace(',', '.'));
    const nodeGB = nodeOs.totalmem() / 2 ** 30;
    check('memória no painel é coerente com a memória lida pelo Node', ramGB >= nodeGB * 0.95 && ramGB <= nodeGB * 1.12, `${ramGB} GB vs ${nodeGB.toFixed(1)} GB utilizáveis`);
    await shot('p1-06-dashboard-com-analise');

    await go('#/app/componentes', '#placa-mae');
    const facts = await run(`({
      total: document.querySelectorAll('.fact').length,
      verified: document.querySelectorAll('.fact[data-confidence=verified]').length,
      estimated: document.querySelectorAll('.fact[data-confidence=estimated]').length,
      unavailable: document.querySelectorAll('.fact[data-confidence=unavailable]').length,
      notesForNonVerified: [...document.querySelectorAll('.fact:not([data-confidence=verified])')].every((f) => f.querySelector('.fact-note')),
      sources: document.querySelectorAll('.fact-source').length,
    })`);
    check('componentes: cada dado tem selo, e todo não verificado explica o motivo', facts.total > 40 && facts.verified > facts.unavailable && facts.notesForNonVerified, JSON.stringify(facts));
    check('componentes: origem dos dados oculta por padrão', facts.sources === 0);
    await click('.toggle input[type=checkbox]');
    check('componentes: ligar "Mostrar a origem" exibe a fonte de cada dado', (await run(`document.querySelectorAll('.fact-source').length`)) === facts.total);
    await click('.toggle input[type=checkbox]');
    await shot('p1-07-componentes-topo');
    await run(`document.getElementById('gpu').scrollIntoView({block:'start'})`);
    await shot('p1-08-componentes-gpu');
    await run(`document.getElementById('memoria').scrollIntoView({block:'start'})`);
    await shot('p1-09-componentes-memoria');
    await run(`document.getElementById('disco').scrollIntoView({block:'start'})`);
    await shot('p1-10-componentes-disco');

    // A análise fica salva: recarregar a interface não a perde.
    await run(`location.reload()`);
    await waitFor(exists('.fact'), 'componentes após recarregar', 20000);
    check('a análise salva sobrevive ao recarregamento da interface', true);

    // ── Fase 2: objetivo, nível e recomendações, conferidos contra o registro do Windows ──
    const { execFileSync } = require('node:child_process');
    const regQuery = (args) => {
      try {
        return execFileSync(require('node:path').join(process.env.SystemRoot, 'System32', 'reg.exe'), args, { encoding: 'utf8', windowsHide: true });
      } catch (error) {
        return String(error.stdout ?? '');
      }
    };
    const chipsetMatches = ['HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall']
      .map((key) => regQuery(['query', key, '/s', '/f', 'AMD Chipset', '/d']))
      .join('\n');
    const hasAmdChipsetPackage = !/0 match|0 correspond|nenhuma/i.test(chipsetMatches) && /DisplayName/i.test(chipsetMatches);
    const uacRaw = regQuery(['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', '/v', 'EnableLUA']);
    const uacOff = /EnableLUA\s+REG_DWORD\s+0x0\b/i.test(uacRaw);
    const nodeCpu = nodeOs.cpus()[0].model;
    const cpuIsAmdRyzen = /AMD Ryzen/i.test(nodeCpu);
    const hasNvidia = require('node:fs').existsSync(require('node:path').join(process.env.SystemRoot, 'System32', 'nvidia-smi.exe'));

    await go('#/app/objetivo', 'input[name=purpose]');
    check(
      'perfil e nível: o padrão é "Uso geral" e "Básico"',
      await run(`document.querySelector('input[name=purpose]:checked').value === 'general' && document.querySelector('input[name=level]:checked').value === 'basic'`)
    );
    check('perfil e nível: 3 perfis (Trabalho, Jogos, Uso geral) e 3 níveis; a lista de jogos só aparece no perfil Jogos', (await run(`[document.querySelectorAll('input[name=purpose]').length, document.querySelectorAll('input[name=level]').length, document.querySelectorAll('input[name=game]').length]`)).join() === '3,3,0');
    await shot('p2-01-objetivo-nivel');

    await go('#/app/recomendacoes', '.summary-row');
    await waitFor(`document.querySelectorAll('.rec').length > 0 || /Nenhuma alteração a recomendar/.test(document.body.textContent)`, 'recomendações');
    const basic = await run(`({ rules: [...document.querySelectorAll('.rec')].map((c) => c.dataset.rule), banner: /Nada é alterado até você apertar um ▶/.test(document.body.textContent) && !!document.querySelector('.alert a[href="#/app/execucao"]') })`);
    check('recomendações: avisam que nada é alterado até o ▶ e levam à página Execução', basic.banner);
    check(
      'recomendações (Básico): UAC desativado no Windows ⇒ aparece a recomendação do UAC (e vice-versa)',
      basic.rules.includes('sec.uac-off') === uacOff,
      `registro: EnableLUA ${uacOff ? '= 0' : '≠ 0'}; interface: ${basic.rules.includes('sec.uac-off') ? 'mostra' : 'não mostra'}`
    );
    check(
      'recomendações (Básico): sem o pacote "AMD Chipset" instalado, em CPU Ryzen ⇒ aparece a recomendação do chipset (e vice-versa)',
      basic.rules.includes('amd.chipset-driver') === (cpuIsAmdRyzen && !hasAmdChipsetPackage),
      `Ryzen: ${cpuIsAmdRyzen}; pacote no registro: ${hasAmdChipsetPackage}; interface: ${basic.rules.includes('amd.chipset-driver')}`
    );
    check('recomendações (Básico): nenhuma regra de GPU de nível Intermediário/Avançado aparece', !basic.rules.some((r) => /^gpu\.(reflex|antilag|nvcp-power-mode|rebar)$/.test(r)));

    // abre uma recomendação e confere as sete informações exigidas
    await run(`document.querySelector('.rec summary').click()`);
    await waitFor(`!!document.querySelector('.rec details[open] .rec-seven')`, 'recomendação aberta');
    const card = await run(`(() => {
      const open = document.querySelector('.rec details[open]');
      const labels = [...open.querySelectorAll('.rec-field dt')].map((d) => d.textContent);
      return {
        labels,
        evidence: open.querySelectorAll('.rec-evidence li').length,
        pills: open.querySelectorAll('.rec-evidence [data-confidence]').length,
        sources: open.querySelectorAll('.rec-sources a').length,
        sourceHosts: [...open.querySelectorAll('.rec-sources a')].map((a) => new URL(a.href).hostname),
      };
    })()`);
    const seven = ['O que será alterado', 'Por que está sendo recomendada', 'Benefício esperado', 'Riscos e efeitos colaterais', 'Reinício', 'Pode ser desfeita?'];
    check('recomendação aberta: mostra as informações exigidas antes de qualquer alteração', seven.every((l) => card.labels.includes(l)), card.labels.join(' | '));
    check('recomendação aberta: evidências com selo de confiança', card.evidence > 0 && card.pills === card.evidence, `${card.evidence} evidências`);
    check('recomendação aberta: cita fontes oficiais (só microsoft/nvidia/amd/intel)', card.sources > 0 && card.sourceHosts.every((h) => /(^|\.)(microsoft|nvidia|amd|intel)\.com$/.test(h)), card.sourceHosts.join(', '));
    await shot('p2-02-recomendacao-aberta');
    await run(`document.querySelector('.rec details[open] summary').click()`);
    await shot('p2-03-recomendacoes-basico');

    // o endereço de uma fonte só abre se estiver no catálogo (o teste nunca abre um navegador de verdade)
    const refused = await run(`window.mago.invoke('app:open-external', { url: 'https://evil.example/' }).then((r) => r.ok ? 'abriu' : r.error.code)`);
    check('abrir endereço fora do catálogo é recusado', refused === 'VALIDATION', refused);

    // ── Fase 7: perfil Jogos (com o jogo) e Trabalho, conferidos contra leituras independentes deste PC ──
    const psRead = (script) => {
      try {
        return execFileSync(require('node:path').join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();
      } catch {
        return null;
      }
    };
    const installedRamGB = (() => {
      const bytes = psRead('(Get-CimInstance Win32_PhysicalMemory | Measure-Object -Property Capacity -Sum).Sum');
      return bytes ? Math.round((Number(bytes) / 1024 ** 3) * 10) / 10 : null;
    })();
    const secureBootNow = (() => {
      const out = psRead('try { Confirm-SecureBootUEFI } catch { "indisponivel" }');
      return out === 'True' ? true : out === 'False' ? false : null;
    })();

    // espera o controle existir e estar habilitado (a lista de jogos só aparece depois que as preferências carregam)
    const choose = async (selector) => {
      await waitFor(`!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector('fieldset').disabled`, 'controle habilitado: ' + selector);
      await click(selector);
    };
    const prefsAre = (goal, level, game) => `window.mago.invoke('prefs:get').then((r) => r.ok && r.data.goal === ${JSON.stringify(goal)} && r.data.level === ${JSON.stringify(level)} && r.data.game === ${JSON.stringify(game)})`;

    // Jogos + VALORANT + Avançado: a escolha é salva e aparecem as regras específicas da GPU, com a nota do jogo
    await go('#/app/objetivo', 'input[name=purpose]');
    await waitFor(`!document.querySelector('fieldset').disabled`, 'formulário de perfil habilitado');
    await choose('input[name=purpose][value=gaming]');
    await waitFor(exists('input[name=game]'), 'lista de jogos');
    check('perfil Jogos: aparecem os 7 jogos, cada um com o seu emblema', (await run(`[document.querySelectorAll('input[name=game]').length, document.querySelectorAll('.game-choice .game-badge').length]`)).join() === '7,7');
    check('perfil Jogos sem jogo escolhido: a tela pede para escolher', await run(`/Escolha um jogo/.test(document.querySelector('[data-testid=game-picker]').textContent)`));
    await choose('input[name=game][value=valorant]');
    await choose('input[name=level][value=advanced]');
    // duas escolhas seguidas não podem se sobrescrever: espera a gravação REAL, e não só o texto da tela
    await waitFor(prefsAre('gaming-fps', 'advanced', 'valorant'), 'preferências salvas');
    const saved = await run(`window.mago.invoke('prefs:get').then((r) => r.data)`);
    check('perfil, jogo e nível escolhidos são gravados', saved.goal === 'gaming-fps' && saved.level === 'advanced' && saved.game === 'valorant', JSON.stringify(saved));
    await shot('p7-01-perfil-valorant');
    await go('#/app/recomendacoes', '.summary-row');
    await waitFor(`document.querySelectorAll('.rec').length > 0`, 'recomendações do nível avançado');
    const adv = await run(`[...document.querySelectorAll('.rec')].map((c) => c.dataset.rule)`);
    check(
      'VALORANT/avançado: com GPU NVIDIA instalada ⇒ aparecem o Reflex e o modo de energia da NVIDIA (e nada de Anti-Lag da AMD)',
      adv.includes('gpu.reflex') === hasNvidia && adv.includes('gpu.nvcp-power-mode') === hasNvidia && !adv.includes('gpu.antilag'),
      `NVIDIA: ${hasNvidia}; regras: ${adv.join(', ')}`
    );
    if (hasNvidia) {
      const note = await run(`document.querySelector('.rec[data-rule="gpu.reflex"] [data-testid=game-note]')?.textContent ?? ''`);
      check('VALORANT: a recomendação do Reflex traz a nota do jogo, com a lista oficial da NVIDIA como fonte', /consta na lista oficial da NVIDIA/.test(note), note.slice(0, 90));
    }
    check('o cabeçalho das recomendações mostra o perfil escolhido', await run(`/Perfil: Jogos: VALORANT/.test(document.querySelector('.page-header, header, .page').textContent)`));
    await shot('p2-04-recomendacoes-avancado');

    // compatibilidade com o jogo: comparada com leituras independentes (WMI e PowerShell), jogo a jogo
    const compatRows = () => run(`Object.fromEntries([...document.querySelectorAll('[data-testid=game-compat] tr[data-check]')].map((tr) => [tr.dataset.check, { status: tr.dataset.status, text: tr.textContent }]))`);
    await go('#/app/objetivo', 'input[name=purpose]');
    await choose('input[name=game][value=warzone]');
    await waitFor(prefsAre('gaming-fps', 'advanced', 'warzone'), 'Warzone salvo');
    await waitFor(exists('[data-testid=game-compat][data-game="warzone"]'), 'cartão de compatibilidade do Warzone');
    const wz = await compatRows();
    if (secureBootNow !== null) {
      check('Warzone: o Secure Boot mostrado bate com o do Windows (Confirm-SecureBootUEFI, lido por fora do app)', (wz['secure-boot']?.status === 'pass') === secureBootNow, 'Windows: ' + (secureBootNow ? 'ativado' : 'desativado') + ' | tela: ' + wz['secure-boot']?.status);
    }
    check('Warzone: a compatibilidade lista RAM, VRAM, espaço, SSD, Windows, TPM e Secure Boot, cada um com a fonte oficial', ['ram', 'vram', 'storage-free', 'storage-kind', 'windows', 'tpm', 'secure-boot'].every((id) => wz[id]) && (await run(`[...document.querySelectorAll('[data-testid=game-compat] tbody a')].every((a) => /activision\\.com/.test(a.href))`)));
    await shot('p7-02-compat-warzone');

    // ARC Raiders: não consta na lista do Reflex, então o Reflex sai das recomendações, com o motivo
    await choose('input[name=game][value=arc-raiders]');
    await waitFor(prefsAre('gaming-fps', 'advanced', 'arc-raiders'), 'ARC Raiders salvo');
    await waitFor(exists('[data-testid=game-compat][data-game="arc-raiders"]'), 'cartão de compatibilidade do ARC Raiders');
    const arc = await compatRows();
    if (installedRamGB !== null) {
      const expected = installedRamGB >= 16 ? 'pass' : installedRamGB >= 12 ? 'below-recommended' : 'below-minimum';
      check('ARC Raiders: a RAM e o veredito batem com a memória instalada lida por fora do app (WMI)', arc['ram']?.status === expected && arc['ram'].text.includes(String(installedRamGB).replace('.', ',')), 'instalada: ' + installedRamGB + ' GB | tela: ' + arc['ram']?.status);
    }
    await go('#/app/recomendacoes', '.summary-row');
    await waitFor(`document.querySelectorAll('.rec').length > 0`, 'recomendações (ARC Raiders)');
    const arcRules = await run(`[...document.querySelectorAll('.rec')].map((c) => c.dataset.rule)`);
    check('ARC Raiders: o Reflex NÃO é recomendado (o jogo não consta na lista oficial da NVIDIA)', !arcRules.includes('gpu.reflex'), arcRules.join(', '));
    if (hasNvidia) {
      check('ARC Raiders: a página explica o que foi deixado de fora e por quê', await run(`/não consta na lista oficial da NVIDIA/.test(document.querySelector('[data-testid=not-applicable]')?.textContent ?? '')`));
    }
    await shot('p7-03-recomendacoes-arc-raiders');

    // Trabalho: sem nada de jogos, e com as garantias de segurança à vista
    await go('#/app/objetivo', 'input[name=purpose]');
    await choose('input[name=purpose][value=work]');
    await waitFor(prefsAre('work', 'advanced', 'arc-raiders'), 'Trabalho salvo (o jogo continua guardado)');
    check('Trabalho: a tela mostra as 6 garantias de segurança e esconde a lista de jogos', await run(`document.querySelectorAll('[data-testid=work-guarantees] li').length === 6 && !document.querySelector('input[name=game]')`));
    await shot('p7-04-perfil-trabalho');
    await go('#/app/recomendacoes', '.summary-row');
    await waitFor(`document.querySelectorAll('.rec').length > 0 || /Nenhuma alteração a recomendar/.test(document.body.textContent)`, 'recomendações (Trabalho)');
    const workRules = await run(`[...document.querySelectorAll('.rec')].map((c) => c.dataset.rule)`);
    check('Trabalho: nenhuma regra de jogos, de GPU para jogos ou de latência aparece, mesmo com um jogo guardado e o nível Avançado', !workRules.some((r) => /^game\\.|^gpu\\.(reflex|antilag|nvcp-power-mode|rebar)$|^win\\.gamemode$/.test(r)), workRules.join(', '));
    check('Trabalho: o plano não tem cartão de compatibilidade de jogo', await run(`!document.querySelector('[data-testid=game-compat-summary]')`));
    await shot('p7-05-recomendacoes-trabalho');
    await run(`document.querySelector('.app-main').scrollTo(0, 99999)`);
    await shot('p2-05-recomendacoes-rodape');

    // ── Fase 4: overclock e undervolt, separado e SOMENTE leitura (visível no nível Avançado) ──
    await go('#/app/overclock', '.oc-section');
    const oc = await run('({ sections: [...document.querySelectorAll(".oc-section")].map((x) => x.dataset.section), cpuVerdict: document.querySelector(".oc-section[data-section=cpu]").dataset.verdict, principles: document.querySelector("[data-testid=oc-principles]").textContent, controls: document.querySelectorAll(".page button, .page input, .page select, .page textarea").length, execItems: document.querySelectorAll(".exec-item").length, hosts: [...document.querySelectorAll(".oc-section .rec-sources a")].map((a) => new URL(a.href).hostname), guidance: [...document.querySelectorAll(".oc-summary, .oc-warnings, .rec-compat")].map((n) => n.textContent).join(" | "), tools: [...document.querySelectorAll(".oc-section")].map((x) => x.textContent).join(" ") })');
    check('overclock (Avançado): três seções (CPU, memória e placa de vídeo)', oc.sections.join() === 'cpu,memory,gpu', oc.sections.join());
    check('overclock: os princípios dizem que o Mago nunca aplica e não sugere valores', /nunca aplica overclock nem undervolt/.test(oc.principles) && /não sugere valores/.test(oc.principles));
    check('overclock: a página é só leitura (nenhum botão, caixa de seleção ou campo) e não oferece execução', oc.controls === 0 && oc.execItems === 0, 'controles: ' + oc.controls);
    check('overclock: todas as fontes são oficiais (microsoft/nvidia/amd/intel)', oc.hosts.length > 0 && oc.hosts.every((h) => /(^|\.)(microsoft|nvidia|amd|intel)\.com$/.test(h)), oc.hosts.join(', '));
    check('overclock: nenhum valor de tensão, frequência ou offset é sugerido no texto de orientação', !/\b\d+([.,]\d+)?\s?(mV|GHz|MHz)\b|offset\s*[-+]?\d/i.test(oc.guidance), oc.guidance.slice(0, 80));
    // fonte independente: o fabricante do processador lido pelo Node deve bater com os avisos exibidos
    const ocVendor = /AMD/i.test(nodeOs.cpus()[0].model) ? 'AMD' : /Intel/i.test(nodeOs.cpus()[0].model) ? 'Intel' : 'outro';
    check(
      'overclock: os avisos e as ferramentas são do fabricante do processador (conferido com o Node)',
      ocVendor === 'AMD' ? /garantia da AMD/.test(oc.tools) && /Ryzen Master/.test(oc.tools) : ocVendor === 'Intel' ? /Intel/.test(oc.tools) : true,
      ocVendor + ' · veredito da CPU: ' + oc.cpuVerdict
    );
    check('overclock: o veredito da CPU nunca é "recomendado" (só compatível, não confirmado, não se aplica ou não recomendado)', ['possible', 'unknown', 'not-applicable', 'not-recommended'].includes(oc.cpuVerdict), oc.cpuVerdict);
    await shot('p4-01-overclock-topo');
    await run('document.querySelector(".oc-section[data-section=cpu] .oc-warnings")?.scrollIntoView({ block: "center" })');
    await shot('p4-02-overclock-avisos');
    // volta ao padrão para não deixar a conta de teste em nível avançado
    await go('#/app/objetivo', 'input[name=purpose]');
    await waitFor(`!document.querySelector('fieldset').disabled`, 'formulário de perfil habilitado');
    await click('input[name=purpose][value=general]');
    await click('input[name=level][value=basic]');
    await waitFor('window.mago.invoke("prefs:get").then((r) => r.ok && r.data.goal === "general" && r.data.level === "basic")', 'preferências voltaram ao padrão');

    // fora do nível Avançado, o guia de overclock não existe (nem na tela, nem no canal)
    await go('#/app/overclock', '[data-testid=oc-gate]');
    check('overclock (Básico): a página explica que só existe no nível Avançado e não mostra nenhuma avaliação', await run('!document.querySelector(".oc-section") && /nível Avançado/.test(document.querySelector("[data-testid=oc-gate]").textContent)'));
    check('overclock (Básico): o canal recusa com LEVEL_REQUIRED', (await run('window.mago.invoke("oc:guide").then((r) => (r.ok ? "abriu" : r.error.code))')) === 'LEVEL_REQUIRED');
    await shot('p4-03-overclock-bloqueado');

    // o painel mostra o resumo das recomendações
    await go('#/app/painel', '.dash-rec');
    check('painel resume as recomendações e reafirma que nada é alterado sem aprovação', await run(`/Nada muda no Windows até você aprovar/.test(document.querySelector('.dash-rec').textContent)`));

    // ── Fase 3: execução com aprovação, conferida por fontes independentes (sistema de arquivos e programas do Windows) ──
    await go('#/app/relatorio', '[data-testid=report-empty]');
    check('relatório sem execução: estado vazio honesto, nada inventado', await run('!document.querySelector(".run-view") && !document.querySelector(".run-change")'));
    await go('#/app/historico', '[data-testid=history-empty]');
    check('histórico sem execução: estado vazio', true);

    await go('#/app/execucao', '.exec-item');
    const SEL = '.exec-item[data-action="storage.clean-user-temp"]';
    const q = (suffix = '') => JSON.stringify(SEL + suffix);
    await waitFor(exists(SEL), 'cartão da limpeza de temporários');
    const TRACKED = ['old-big.bin', path.join('sub', 'old-small-1.tmp'), path.join('sub', 'deep', 'old-small-2.tmp'), 'edge-6days.tmp', 'recent.tmp'];
    const tracked = () => TRACKED.map((rel) => (fs.existsSync(path.join(sandbox, rel)) ? fs.statSync(path.join(sandbox, rel)).size : null)).join(',');
    const present = (rel) => fs.existsSync(path.join(sandbox, rel));
    const trackedAtStart = tracked();
    check('o roteiro criou os 5 arquivos de teste na pasta isolada', trackedAtStart.split(',').every((x) => x !== ''), trackedAtStart);

    const cleanCard = await run('(() => { const c = document.querySelector(' + q() + '); return { applicable: c.dataset.applicable, approved: c.dataset.approved, checked: c.querySelector(".exec-approve input").checked, text: c.querySelector(".exec-state").textContent, meta: c.querySelector("header .rec-tags").textContent }; })()');
    const oldNode = walkFiles(sandbox).filter((x) => x.ageDays > 7);
    check('execução: a limpeza aparece como aplicável e NÃO vem aprovada por padrão', cleanCard.applicable === 'true' && cleanCard.approved === 'false' && cleanCard.checked === false, cleanCard.text.slice(0, 90));
    check('execução: o estado lido agora bate com a contagem independente (3 arquivos, 600 MB, com mais de 7 dias)', oldNode.length === 3 && cleanCard.text.includes(oldNode.length + ' arquivos') && /600 MB/.test(cleanCard.text), cleanCard.text.slice(0, 120));
    check('execução: avisa que não pode ser desfeita e que não pede administrador', /Não pode ser desfeita/.test(cleanCard.meta) && /Sem administrador/.test(cleanCard.meta), cleanCard.meta);

    // o conteúdo do script exibido tem que ser o do arquivo em disco, com o hash certo
    await run('document.querySelector(' + q(' .exec-details > summary') + ').click()');
    await waitFor(exists(SEL + ' .script-viewer button'), 'botão do script');
    await click(SEL + ' .script-viewer button');
    await waitFor(exists(SEL + ' .script-src'), 'conteúdo do script');
    const scriptBytes = fs.readFileSync(path.join(__dirname, '..', 'resources', 'scripts', 'action-clean-temp.ps1'));
    const scriptHash = require('node:crypto').createHash('sha256').update(scriptBytes).digest('hex');
    const shown = await run('({ src: document.querySelector(' + q(' .script-src') + ').textContent, info: [...document.querySelectorAll(' + q(' .rec-block p.muted') + ')].map((p) => p.textContent).join(" ") })');
    check('execução: o script exibido é exatamente o arquivo em disco', shown.src === scriptBytes.toString('utf8'), shown.src.length + ' caracteres');
    check('execução: o hash exibido é o SHA-256 do arquivo em disco (calculado por fora do app)', shown.info.includes(scriptHash.slice(0, 16)), scriptHash.slice(0, 16));
    await run('document.querySelector(' + q() + ').scrollIntoView({ block: "start" })');
    await shot('p3-01-execucao-lista');

    // 1) SIMULAÇÃO: mostra o que faria e não apaga nada
    await click(SEL + ' .exec-approve input');
    const opts = await run('[...document.querySelectorAll(".exec-options .toggle input")].map((i) => ({ checked: i.checked, disabled: i.disabled }))');
    check('execução: só há limpeza ⇒ o ponto de restauração fica desligado e desabilitado (ele não recuperaria arquivos)', opts[0].disabled === true && opts[0].checked === false, JSON.stringify(opts));
    await run('document.querySelectorAll(".exec-options .toggle input")[1].click()');
    await click('.exec-options .btn-primary');
    await waitFor('document.querySelector("dialog[data-testid=confirm-dialog]").open', 'diálogo de confirmação');
    const simDialog = await run('({ irrev: document.querySelectorAll(".confirm-irreversible").length, btn: document.querySelector(".confirm-actions .btn:last-child").textContent, disabled: document.querySelector(".confirm-actions .btn:last-child").disabled })');
    check('simulação: não exige a confirmação de apagar (nada será apagado)', simDialog.irrev === 0 && simDialog.btn === 'Simular agora' && !simDialog.disabled, JSON.stringify(simDialog));
    await shot('p3-02-confirmacao-simulacao');
    await click('.confirm-actions .btn:last-child');
    await waitFor(exists('.run-view[data-run-status=completed]'), 'simulação concluída', 90000);
    const sim = await run('({ status: document.querySelector(".run-change").dataset.status, head: document.querySelector(".run-head").textContent, summary: document.querySelector(".run-summary").textContent })');
    check('simulação: marcada como simulada e diz claramente que nada foi alterado', sim.status === 'simulated' && /Simulação: nada foi alterado/.test(sim.head), sim.summary.slice(0, 100));
    check('simulação: NENHUM arquivo foi apagado (conferido no sistema de arquivos)', tracked() === trackedAtStart, tracked());

    // 2) EXECUÇÃO REAL (somente na pasta isolada)
    await run('[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Voltar às alterações")).click()');
    await waitFor(exists(SEL), 'lista de alterações de volta');
    await waitFor('document.querySelector(' + q() + ').dataset.applicable === "true"', 'limpeza ainda aplicável depois da simulação');
    if (!(await run('document.querySelector(' + q(' .exec-approve input') + ').checked'))) await click(SEL + ' .exec-approve input');
    if (await run('document.querySelectorAll(".exec-options .toggle input")[1].checked')) await run('document.querySelectorAll(".exec-options .toggle input")[1].click()');
    await click('.exec-options .btn-primary');
    await waitFor('document.querySelector("dialog[data-testid=confirm-dialog]").open', 'diálogo de confirmação (real)');
    const realDialog = await run('({ irrev: document.querySelectorAll(".confirm-irreversible input").length, btn: document.querySelector(".confirm-actions .btn:last-child").textContent, disabled: document.querySelector(".confirm-actions .btn:last-child").disabled, text: document.querySelector(".confirm-dialog").textContent })');
    check('execução real: exige a confirmação específica e o botão fica travado até marcá-la', realDialog.irrev === 1 && realDialog.disabled === true && /Aplicar e apagar definitivamente/.test(realDialog.btn) && /não pode ser desfeita/.test(realDialog.text), realDialog.btn);
    await click('.confirm-irreversible input');
    check('execução real: marcar a confirmação libera o botão', (await run('!document.querySelector(".confirm-actions .btn:last-child").disabled')) === true);
    await shot('p3-03-confirmacao-limpeza');
    await click('.confirm-actions .btn:last-child');
    await waitFor(exists('.run-view[data-run-status=completed]'), 'execução concluída', 90000);
    const real = await run('({ status: document.querySelector(".run-change").dataset.status, summary: document.querySelector(".run-summary").textContent, rows: document.querySelectorAll(".run-change .ba-table tbody tr").length, revert: [...document.querySelectorAll(".run-change button")].filter((b) => /Desfazer/.test(b.textContent)).length, restore: document.querySelector(".run-head .kv dd").textContent, head: document.querySelector(".run-change header").textContent })');
    check('execução real: a alteração foi aplicada e CONFERIDA (status "applied")', real.status === 'applied', real.summary.slice(0, 110));
    check('execução real: os 3 arquivos com mais de 7 dias foram apagados (conferido no sistema de arquivos)', !present('old-big.bin') && !present(path.join('sub', 'old-small-1.tmp')) && !present(path.join('sub', 'deep', 'old-small-2.tmp')), tracked());
    check('execução real: o arquivo de 6 dias e o recente foram preservados, com o mesmo tamanho', present('edge-6days.tmp') && present('recent.tmp') && fs.statSync(path.join(sandbox, 'edge-6days.tmp')).size === 1024 && fs.statSync(path.join(sandbox, 'recent.tmp')).size === 2048);
    check('execução real: o resumo informa o que foi apagado', /Apagou 3 arquivos/.test(real.summary), real.summary.slice(0, 80));
    check('execução real: sem botão "Desfazer", marcada como não reversível, com antes/depois', real.revert === 0 && /Não pode ser desfeita/.test(real.head) && real.rows >= 2, 'linhas antes/depois: ' + real.rows);
    check('execução real: o ponto de restauração é "não necessário" e o relatório explica por quê', /Não necessário/.test(real.restore) && /Restauração do Sistema/.test(real.restore), real.restore.slice(0, 60));
    await shot('p3-04-resultado');

    // relatório e histórico
    const reportHref = await run('document.querySelector("a[href^=\\"#/app/relatorio/\\"]").getAttribute("href")');
    await click('a[href^="#/app/relatorio/"]');
    await waitFor(exists('.run-view'), 'relatório');
    const rep = await run('({ hash: location.hash, status: document.querySelector(".run-change").dataset.status })');
    check('relatório: abre a mesma execução e mostra o resultado salvo', rep.hash === reportHref && rep.status === 'applied', rep.hash.slice(0, 40));
    await shot('p3-05-relatorio');
    await go('#/app/historico', 'tr[data-run]');
    const hist = await run('({ rows: document.querySelectorAll("tr[data-run]").length, text: document.querySelector(".history-table").textContent })');
    check('histórico: lista a simulação e a execução real', hist.rows === 2 && /Simulação/.test(hist.text) && /Concluída/.test(hist.text), hist.rows + ' linhas');
    await shot('p3-06-historico');

    // um plano velho nunca é aplicado: a recomendação ainda existe, mas o estado real já não a justifica
    await go('#/app/execucao', '.exec-item');
    await waitFor('document.querySelector(' + q() + ')?.dataset.applicable === "false"', 'limpeza deixa de ser aplicável');
    const stale = await run('({ disabled: document.querySelector(' + q(' .exec-approve input') + ').disabled, text: document.querySelector(' + q(' .exec-state') + ').textContent })');
    check('execução: depois da limpeza o app não oferece aplicar de novo (lê o estado real, não o plano antigo)', stale.disabled === true && /Não será aplicada/.test(stale.text), stale.text.slice(0, 90));

    // segurança do canal: a interface não consegue pedir nada fora do plano nem fora do formato
    const ipc = async (channel, payload) => run('window.mago.invoke(' + JSON.stringify(channel) + ', ' + JSON.stringify(payload) + ').then((r) => (r.ok ? "aceitou" : r.error.code))');
    check('IPC: id de recomendação malformado é recusado', (await ipc('exec:start', { items: [{ recommendationId: '../../x; calc', confirmIrreversible: true }], restorePoint: false, dryRun: false })) === 'VALIDATION');
    check('IPC: recomendação que não está no plano é recusada', (await ipc('exec:start', { items: [{ recommendationId: 'inventada.regra', confirmIrreversible: true }], restorePoint: false, dryRun: false })) === 'VALIDATION');
    check('IPC: pedir o script de uma ação desconhecida é recusado', (await ipc('exec:script', { actionId: 'collect-hardware.ps1' })) === 'VALIDATION');
    check('IPC: identificador de histórico fora do formato é recusado', (await ipc('history:get', { runId: '../../x' })) === 'VALIDATION');
    const runsList = await run('window.mago.invoke("history:list").then((r) => r.data)');
    const realRun = runsList.find((r) => !r.dryRun);
    const realRunFull = await run('window.mago.invoke("history:get", { runId: ' + JSON.stringify(realRun.id) + ' }).then((r) => r.data)');
    const revertTry = await ipc('history:revert', { runId: realRun.id, changeId: realRunFull.changes[0].id });
    check('IPC: tentar desfazer a limpeza (irreversível) é recusado', revertTry === 'VALIDATION', revertTry);
    check('o histórico guardado não contém nomes de arquivos nem caminhos', !/old-big|old-small|edge-6days|mago-e2e-sandbox/.test(JSON.stringify(realRunFull)));

    // ── Fase 14: as ferramentas abrem e LEEM este PC; nenhum botão que altera o Windows é clicado aqui ──
    {
      const regValue = (key, name) => {
        try {
          const out = execFileSync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'), ['query', key, '/v', name], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
          return /REG_DWORD\s+0x([0-9a-f]+)/i.exec(out)?.[1] ?? null;
        } catch {
          return null;
        }
      };
      // Modo Jogo: só a leitura do que está aberto. O canal recusa fechar sem a confirmação e recusa um app fora da lista fixa.
      check('IPC: o Modo Jogo recusa fechar sem a confirmação de que a pessoa salvou o que estava aberto', (await ipc('boost:close', { appIds: ['itunes'] })) === 'VALIDATION');
      check('IPC: o Modo Jogo recusa um app fora da lista fixa', (await ipc('boost:close', { appIds: ['explorer'], confirm: true })) === 'VALIDATION');
      await go('#/app/modo-jogo', '[data-testid=gm-scan]');
      await click('[data-testid=gm-scan]');
      await waitFor(`!!document.querySelector('.tool-summary') || !!document.querySelector('.alert-danger')`, 'leitura do Modo Jogo', 60000);
      const gm = await run(`({ err: document.querySelector('.alert-danger')?.textContent ?? null, apps: [...document.querySelectorAll('[data-testid=gm-app]')].map((r) => r.dataset.id), prot: document.querySelector('[data-testid=gm-protected]')?.textContent ?? '', closeDisabled: document.querySelector('[data-testid=gm-close]')?.disabled ?? null })`);
      check('Modo Jogo: lê os apps abertos sem erro, nunca lista um app de conversa para fechar e o botão Fechar fica travado até a confirmação', gm.err === null && !gm.apps.some((id) => /discord|teamspeak|whatsapp|telegram/i.test(id)) && (gm.apps.length === 0 || gm.closeDisabled === true), `${gm.apps.length} apps: ${gm.apps.join(', ')}${gm.prot ? ' | ' + gm.prot : ''}`);
      await shot('p14-01-modo-jogo');

      // Limpeza: as três abas leem (temporários, dispositivos e programas); as abas trocam pelas setas do teclado.
      await go('#/app/limpeza', '[data-testid=cleanup-temp]');
      await waitFor(`document.querySelectorAll('[data-testid=temp-target]').length === 7`, 'alvos dos temporários', 60000);
      const tmp = await run(`({ err: document.querySelector('.alert-danger')?.textContent ?? null, cleanDisabled: document.querySelector('[data-testid=temp-clean]').disabled, admin: [...document.querySelectorAll('[data-testid=temp-target]')].filter((r) => /administrador/.test(r.textContent)).map((r) => r.dataset.id).sort().join(',') })`);
      check('Limpeza (temporários): mede os 7 alvos sem erro, só o Temp do Windows e o Prefetch pedem administrador, e Limpar fica travado até a confirmação', tmp.err === null && tmp.admin === 'prefetch,temp-win' && tmp.cleanDisabled === true, JSON.stringify(tmp));
      await shot('p14-02-limpeza-temporarios');
      await run(`(() => { const t = document.querySelector('[data-testid=cleanup-tab-temp]'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`);
      await waitFor(exists('[data-testid=cleanup-devices]'), 'aba Dispositivos pela seta');
      const tabKb = await run(`({ focused: document.activeElement?.dataset.testid ?? null, selected: document.querySelector('[data-testid=cleanup-tab-devices]').getAttribute('aria-selected'), tabbable: [...document.querySelectorAll('.seg-tab')].map((b) => b.tabIndex).join(',') })`);
      check('Limpeza: a seta para a direita leva à aba Dispositivos e o foco vai junto; só a aba ativa entra no Tab', tabKb.focused === 'cleanup-tab-devices' && tabKb.selected === 'true' && tabKb.tabbable === '-1,0,-1,-1', JSON.stringify(tabKb));
      await waitFor(`!!document.querySelector('[data-testid=device-row]') || /Nenhum dispositivo/.test(document.querySelector('[data-testid=cleanup-devices]').textContent) || !!document.querySelector('[data-testid=cleanup-devices] .alert-danger')`, 'leitura dos dispositivos', 90000);
      const dev = await run(`({ err: document.querySelector('[data-testid=cleanup-devices] .alert-danger')?.textContent ?? null, rows: document.querySelectorAll('[data-testid=device-row]').length })`);
      check('Limpeza (dispositivos): lê o Gerenciador de Dispositivos sem erro (nada é removido aqui)', dev.err === null, `${dev.rows} desconectados`);
      await shot('p14-03-limpeza-dispositivos');
      await click('[data-testid=cleanup-tab-programs]');
      await waitFor(`document.querySelectorAll('[data-testid=program-row]').length > 0 || !!document.querySelector('[data-testid=cleanup-programs] .alert-danger')`, 'lista de programas', 90000);
      const prog = await run(`({ err: document.querySelector('[data-testid=cleanup-programs] .alert-danger')?.textContent ?? null, rows: document.querySelectorAll('[data-testid=program-row]').length })`);
      check('Limpeza (programas): lista os programas instalados sem erro (nenhum é desinstalado aqui)', prog.err === null && prog.rows > 0, `${prog.rows} programas`);
      await shot('p14-04-limpeza-programas');
      // Apps do Windows (Etapa 4): SÓ leitura. Lista os da conta, nada vem marcado e Remover fica travado (nenhum app sai aqui).
      await click('[data-testid=cleanup-tab-apps]');
      await waitFor(`!!document.querySelector('[data-testid=app-row]') || /Nenhum dos apps/.test(document.querySelector('[data-testid=cleanup-apps]')?.textContent ?? '') || !!document.querySelector('[data-testid=cleanup-apps] .alert-danger')`, 'apps do Windows', 90000);
      const wa = await run(`({ err: document.querySelector('[data-testid=cleanup-apps] .alert-danger')?.textContent ?? null, rows: document.querySelectorAll('[data-testid=app-row]').length, checked: document.querySelectorAll('[data-testid=app-row] input:checked').length, removeDisabled: document.querySelector('[data-testid=apps-remove]')?.disabled ?? true })`);
      check('Limpeza (apps do Windows): lê os apps desta conta sem erro, nenhum vem marcado e Remover fica travado', wa.err === null && wa.checked === 0 && wa.removeDisabled === true, JSON.stringify(wa));
      await shot('p15-01-apps-do-windows');

      // Ajustes de vídeo: o estado do MPO na tela bate com o registro lido por fora do app.
      await go('#/app/video', '[data-testid=mpo]');
      await waitFor(`!!document.querySelector('[data-testid=mpo-state]') || !!document.querySelector('[data-testid=video-page] .alert-danger')`, 'estado do MPO lido', 90000);
      const mpoReg = regValue('HKLM\\SOFTWARE\\Microsoft\\Windows\\Dwm', 'OverlayTestMode');
      const mpoUi = await run(`document.querySelector('[data-testid=mpo-state]')?.textContent ?? document.querySelector('[data-testid=video-page] .alert-danger')?.textContent ?? ''`);
      check('Ajustes de vídeo: o estado do MPO na tela bate com o registro (OverlayTestMode lido pelo reg.exe)', mpoReg !== null && parseInt(mpoReg, 16) === 5 ? /Desativado/.test(mpoUi) : /Ligado/.test(mpoUi), `registro: ${mpoReg ?? 'ausente'} | tela: ${mpoUi}`);
      await shot('p14-05-ajustes-de-video');

      // Instalação limpa: lê o estado do Rufus e da ISO (NÃO baixa nada), recomenda o Windows pela análise e ajusta o esquema de
      // partição ao firmware. Duas partes: antes de formatar (4 passos) e depois de instalar (7 passos).
      await go('#/app/instalacao-limpa', '[data-testid=ci-download-all]');
      await waitFor(`!!document.querySelector('[data-testid=ci-advice-title]')`, 'recomendação do Windows');
      const ci = await run(`window.mago.invoke('scan:latest').then((r) => ({ firmware: r.data?.board.firmware.value ?? null, edition: r.data?.os.edition.value ?? null, title: document.querySelector('[data-testid=ci-advice-title]').textContent, steps: document.querySelectorAll('[data-testid=ci-before] > .step').length, gpt: /Esquema de partição, deixe GPT/.test(document.querySelector('[data-testid=ci-before]').textContent), mbr: /Esquema de partição, deixe MBR/.test(document.querySelector('[data-testid=ci-before]').textContent) }))`);
      const ciMedia = await run(`window.mago.invoke('media:state').then((r) => ({ arch: r.data.arch, lang: r.data.iso.language.name, iso: r.data.iso.status }))`);
      check(
        'Instalação limpa (antes de formatar): 4 passos, recomenda o Windows 11 26H2 na edição da licença lida, Rufus e ISO na arquitetura deste PC, GPT com UEFI e MBR com BIOS, e nada é baixado sozinho',
        ci.steps === 4 &&
          /Windows 11 .*26H2/.test(ci.title) &&
          (ci.edition && /professional/i.test(ci.edition) ? /Pro 26H2/.test(ci.title) : true) &&
          ciMedia.arch === (process.arch === 'arm64' ? 'arm64' : 'x64') &&
          ciMedia.lang.length > 0 &&
          ciMedia.iso !== 'downloading' &&
          (ci.firmware && !/uefi/i.test(ci.firmware) ? ci.mbr : ci.gpt),
        JSON.stringify({ ...ci, ...ciMedia })
      );
      await shot('p14-06-instalacao-limpa');
      await click('[data-testid=ci-go-after]');
      await waitFor(exists('[data-testid=ci-after]'), 'parte depois de instalar');
      const after = await run(`({ steps: document.querySelectorAll('[data-testid=ci-after] > .step').length, extremo: !!document.querySelector('[data-testid=ci-after] a[href$="#/app/extremo"]') })`);
      check('Instalação limpa (depois de instalar): 7 passos na ordem, com o atalho para o Modo Extremo', after.steps === 7 && after.extremo, JSON.stringify(after));
      await shot('p14-07-instalacao-limpa-depois');

      // Placar de FPS: SÓ leitura (medir pede administrador e o jogo aberto). Abre vazio, explica os passos e não mede sem nome.
      await go('#/app/placar', '[data-testid=fps-measure]');
      await waitFor(`!document.querySelector('[data-testid=fps-measure]').disabled`, 'estado do placar');
      const fpsUi = await run(`window.mago.invoke('fps:state').then((r) => ({ ok: r.ok, phase: r.data?.phase, results: r.data?.results.length, empty: !!document.querySelector('[data-testid=fps-empty]'), exportDisabled: document.querySelector('[data-testid=fps-export]').disabled, steps: document.querySelectorAll('.fps-how li').length }))`);
      await click('[data-testid=fps-measure]');
      await waitFor(exists('[data-testid=fps-page] .field-error'), 'pedido de nome');
      const fpsNoName = await run(`({ msg: document.querySelector('[data-testid=fps-page] .field-error').textContent, status: !!document.querySelector('[data-testid=fps-status]') })`);
      check('Placar de FPS: abre sem medições, com os 3 passos, Salvar travado, e não mede enquanto a medição não tem nome', fpsUi.ok && fpsUi.phase === 'idle' && fpsUi.results === 0 && fpsUi.empty && fpsUi.exportDisabled && fpsUi.steps === 3 && /nome/.test(fpsNoName.msg) && !fpsNoName.status, JSON.stringify({ ...fpsUi, ...fpsNoName }));
      await shot('p15-02-placar-de-fps');

      // Modo Extremo: SÓ leitura. Lê este PC, monta a receita adaptada e trava o que é só do administrador (este build não tem um).
      await go('#/app/extremo', '[data-testid=extremo-plan]');
      await waitFor(`document.querySelectorAll('[data-testid=extremo-revios-option]').length === 15 && !!document.querySelector('[data-testid=extremo-reqs] li')`, 'receita adaptada', 90000);
      await waitFor(`/aceito pelo ReviOS|nenhum ReviOS/.test(document.querySelector('[data-testid=extremo-reqs]').textContent) || !!document.querySelector('[data-testid=extremo-error]')`, 'versão do Windows lida (ou o erro na tela)', 90000);
      const xt = await run(`({
        mode: document.querySelector('[data-testid=extremo-page]').dataset.mode,
        seg: !!document.querySelector('#xtreme-mode, [data-testid=extremo-plan] [role=tablist]'),
        lockedRevios: [...document.querySelectorAll('[data-testid=extremo-revios-option][data-locked=true]')].map((e) => e.dataset.id).sort().join(','),
        defender: document.querySelector('[data-testid=extremo-revios-option][data-id=disable-defender] input').checked,
        lockedTweaks: [...document.querySelectorAll('[data-testid=extremo-tweak][data-locked=true]')].map((e) => e.dataset.id).sort().join(','),
        reqs: document.querySelector('[data-testid=extremo-reqs]').textContent,
        err: document.querySelector('[data-testid=extremo-error]')?.textContent ?? null
      })`);
      const build = Number(/CurrentBuildNumber\s+REG_SZ\s+(\d+)/.exec(execFileSync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'), ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', '/v', 'CurrentBuildNumber'], { encoding: 'utf8', windowsHide: true }))?.[1] ?? 0);
      const wantPb = [19044, 19045, 22631, 26100, 26200].includes(build) ? '26.04' : [26300, 28000].includes(build) ? '26.10' : null;
      check(
        'Modo Extremo (sem administrador): receita adaptada, sem a opção da receita exata, Defender mantido e travado junto com GPU, proteções do processador e UAC, e o ReviOS certo para o build deste Windows',
        xt.mode === 'adapted' && !xt.seg && xt.defender === false && /disable-defender/.test(xt.lockedRevios) && xt.lockedTweaks === 'cpu-mitigations-off,gpu-lock-pstate,uac-off' && (wantPb ? xt.reqs.includes(`ReviOS ${wantPb}`) : /nenhum ReviOS/.test(xt.reqs)) && xt.err === null,
        JSON.stringify({ ...xt, build })
      );
      await shot('p14-08-modo-extremo');
    }

    // este computador não foi alterado pelo teste
    const systemAfter = systemState();
    check('o teste NÃO alterou o TRIM, o plano de energia, o estado máximo do processador nem o papel de parede deste PC', JSON.stringify(systemAfter) === JSON.stringify(systemBefore), JSON.stringify(systemAfter));
    void sandboxAtStart;

    // ── Configurações ──
    await go('#/app/configuracoes', '.danger-zone');
    await waitFor(exists('.table tbody tr'), 'inventário de dados');
    const rows = await run(`document.querySelectorAll('.table tbody tr').length`);
    check('privacidade lista o inventário de dados', rows >= 6, `${rows} linhas`);
    // este build não tem acesso de administrador definido (o e2e nunca embute um): a seção nem aparece
    await waitFor(`!!document.querySelector('[data-testid=remember-section]')`, 'seções da conta');
    check('Configurações: sem acesso de administrador neste build (a seção só existe quando o dono define um)', await run(`!document.querySelector('[data-testid=admin-section]')`), 'sem seção');
    check(
      'privacidade declara que as análises do computador estão em uso',
      await run(`[...document.querySelectorAll('.table tbody tr')].some((r) => /Análises do computador/.test(r.textContent) && /Em uso/.test(r.textContent))`)
    );
    await shot('07-settings-top');
    await run(`document.querySelector('.app-main').scrollTo(0, 99999)`);
    await shot('08-settings-bottom');
    // ── Fase 5: tutoriais (a variante certa para ESTE computador, conferida por leituras independentes do app) ──
    const psOut = (script) =>
      execFileSync(path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();
    const boardMaker = psOut('(Get-CimInstance Win32_BaseBoard).Manufacturer');
    const boardIsAsus = /asus/i.test(boardMaker);
    const cpuKind = /AMD/i.test(nodeCpu) ? 'amd' : /Intel/i.test(nodeCpu) ? 'intel' : null;

    // as recomendações manuais deste computador apontam para tutoriais; a lista de tutoriais tem que concordar
    await go('#/app/recomendacoes', '.summary-row');
    await waitFor(`document.querySelectorAll('.rec').length > 0`, 'recomendações para conferir os tutoriais');
    const linkedIds = await run(`[...new Set([...document.querySelectorAll('a[href^="#/app/tutoriais/"]')].map((a) => a.getAttribute('href').split('/').pop()))].sort()`);
    check('recomendações: cada recomendação manual tem o botão "Ver o passo a passo"', linkedIds.length > 0 && (await run(`[...document.querySelectorAll('.rec[data-category=manual]')].every((r) => !!r.querySelector('a[href^="#/app/tutoriais/"]'))`)), linkedIds.join(', '));

    await go('#/app/tutoriais', '[data-tutorial]');
    await waitFor(`!!document.querySelector('[data-testid=tut-computer]')`, 'lista de tutoriais carregada');
    const list = await run(`({
      cards: document.querySelectorAll('article[data-tutorial]').length,
      relevant: [...document.querySelectorAll('[data-testid=tut-relevant] article[data-tutorial]')].map((a) => a.dataset.tutorial).sort(),
      computer: document.querySelector('[data-testid=tut-computer]').textContent,
      notice: document.querySelector('.alert').textContent
    })`);
    check('tutoriais: a lista mostra os 22 tutoriais do catálogo', list.cards === 22, String(list.cards));
    check('tutoriais: os destacados "para este computador" são exatamente os que as recomendações apontam', JSON.stringify(list.relevant) === JSON.stringify(linkedIds), list.relevant.join(', '));
    check('tutoriais: a lista diz qual é a placa-mãe lida deste computador', list.computer.includes(boardMaker.split(' ')[0]), list.computer.slice(0, 90));
    check('tutoriais: avisa a política de BIOS (só fabricantes legíveis) e que os nomes estão em inglês', /só aparecem para fabricantes/.test(list.notice) && /em inglês/.test(list.notice));
    await shot('p5-01-tutoriais-lista');

    // abre pelo botão da recomendação, como o usuário faria
    await go('#/app/recomendacoes', '.summary-row');
    await waitFor(`document.querySelectorAll('.rec').length > 0`, 'recomendações (de novo)');
    const firstLinkId = await run(`document.querySelector('a[href^="#/app/tutoriais/"]').getAttribute('href').split('/').pop()`);
    await click('a[href^="#/app/tutoriais/"]');
    await waitFor(`!!document.querySelector('.page[data-tutorial]')`, 'tutorial aberto pelo botão da recomendação');
    check('tutoriais: o botão da recomendação abre o tutorial certo', (await run(`document.querySelector('.page[data-tutorial]').dataset.tutorial`)) === firstLinkId, firstLinkId);

    // BIOS: o perfil de memória escolhe a variante pelo fabricante da placa e pelo processador (lidos por fora do app)
    await go('#/app/tutoriais/bios.memory-profile', '.page[data-tutorial="bios.memory-profile"] .tut-variant');
    const mem = await run(`({
      primary: [...document.querySelectorAll('.tut-variant[data-primary=true]')].map((v) => v.dataset.variant),
      collapsed: [...document.querySelectorAll('.tut-more .tut-variant')].map((v) => v.dataset.variant),
      moreOpen: !!document.querySelector('.tut-more')?.open,
      allVariants: [...document.querySelectorAll('.tut-variant')].map((v) => v.dataset.variant),
      ui: [...document.querySelectorAll('.tut-variant[data-primary=true] .tut-ui')].map((n) => n.textContent),
      noVendor: !!document.querySelector('[data-testid=tut-no-vendor]'),
      pageText: document.body.textContent,
      context: document.querySelectorAll('[data-testid=tut-context] li').length
    })`);
    const expectedPrimary = cpuKind === null ? null : (boardIsAsus ? 'asus-' : 'generic-') + cpuKind;
    check('tutorial de BIOS: a variante principal é a da placa e do processador reais deste PC', mem.primary.length === 1 && mem.primary[0] === expectedPrimary, `placa: ${boardMaker}; CPU: ${nodeCpu}; principal: ${mem.primary.join(', ')}`);
    check('tutorial de BIOS: variantes de outro processador não aparecem', mem.allVariants.every((v) => v.endsWith(String(cpuKind))), mem.allVariants.join(', '));
    check('tutorial de BIOS: o passo a passo geral fica recolhido', mem.moreOpen === false && (boardIsAsus ? mem.collapsed.includes('generic-' + cpuKind) : mem.collapsed.length === 0), mem.collapsed.join(', '));
    check(
      'tutorial de BIOS: menus da ASUS só aparecem em placa ASUS (e o aviso de "sem passo a passo do fabricante" só nas outras)',
      boardIsAsus ? mem.ui.includes('Ai Tweaker') && mem.noVendor === false : !/Ai Tweaker|EZ Mode/.test(mem.pageText) && mem.noVendor === true,
      `ASUS: ${boardIsAsus}; chips: ${mem.ui.slice(0, 4).join(' | ')}`
    );
    check('tutorial de BIOS: mostra o que o Mago leu deste computador, com selo de confiança', mem.context >= 3);
    const steps = await run(`({
      steps: document.querySelectorAll('.tut-steps > li').length,
      withSource: document.querySelectorAll('.tut-steps > li .tut-source a').length,
      hosts: [...document.querySelectorAll('.page[data-tutorial] .tut-source a, .page[data-tutorial] .rec-sources a')].map((a) => { try { return new URL(a.href).hostname; } catch { return 'inválido'; } }),
      mago: [...document.querySelectorAll('.tut-notes li[data-origin=mago]')].map((n) => n.textContent),
      warnVaries: [...document.querySelectorAll('.tut-notes li[data-kind=warning]')].some((n) => /variam por modelo/.test(n.textContent) && /manual/.test(n.textContent))
    })`);
    check('tutorial: TODO passo mostra a sua fonte oficial', steps.steps > 0 && steps.withSource === steps.steps, `${steps.withSource}/${steps.steps} passos`);
    check('tutorial: as fontes são só dos fabricantes (microsoft, nvidia, amd, intel e asus)', steps.hosts.length > 0 && steps.hosts.every((h) => /(^|\.)(microsoft|nvidia|amd|intel|asus)\.com$/.test(h)), [...new Set(steps.hosts)].join(', '));
    check('tutorial: o que não vem de página oficial aparece como "Observação do Mago"', steps.mago.length > 0 && steps.mago.every((t) => /Observação do Mago/.test(t)), `${steps.mago.length} observações`);
    check('tutorial de BIOS: avisa que nomes e telas variam por modelo e manda ao manual', steps.warnVaries);
    await shot('p5-02-tutorial-memoria');
    await run(`document.querySelector('.tut-variant[data-primary=true] .tut-notes')?.scrollIntoView({ block: 'center' })`);
    await shot('p5-03-tutorial-memoria-avisos');
    await run(`document.querySelector('.tut-more > summary')?.click()`);
    await run(`document.querySelector('.tut-more')?.scrollIntoView({ block: 'start' })`);
    await shot('p5-04-tutorial-memoria-geral');

    // Windows: tutorial simples, e a conferência de que o texto está sempre acompanhado de fonte
    await go('#/app/tutoriais/windows.uac', '.page[data-tutorial="windows.uac"] .tut-variant');
    const uac = await run(`({ variants: document.querySelectorAll('.tut-variant').length, ui: [...document.querySelectorAll('.tut-ui')].map((n) => n.textContent), source: document.querySelector('.tut-source a')?.href ?? '' })`);
    check('tutorial do Windows: traz os nomes de tela da página oficial da Microsoft', uac.variants === 1 && uac.ui.includes('Change User Account Control settings') && /microsoft\.com/.test(uac.source), uac.ui.slice(0, 3).join(' | '));

    // um tutorial que não existe e identificadores malformados
    await go('#/app/tutoriais/nao.existe', '.alert');
    check('tutorial inexistente: mostra erro claro em vez de uma tela vazia', /Tutorial não encontrado/.test(await run(`document.body.textContent`)));
    const tutIpc = async (channel, payload) => run('window.mago.invoke(' + JSON.stringify(channel) + ', ' + JSON.stringify(payload) + ').then((r) => (r.ok ? "aceitou" : r.error.code))');
    for (const bad of ['../x', 'a b', 'A.B', 'x;y', '']) check('IPC: tutorial com identificador malformado (' + JSON.stringify(bad) + ') é recusado', (await tutIpc('tutorials:get', { id: bad })) === 'VALIDATION');
    check('IPC: tutorial com identificador válido mas desconhecido devolve NOT_FOUND', (await tutIpc('tutorials:get', { id: 'nao.existe' })) === 'NOT_FOUND');


    // ── Fase 8: monitoramento em tempo real, conferido contra leituras independentes deste PC ──
    const sys32 = path.join(process.env.SystemRoot, 'System32');
    const samplerCount = () =>
      Number(psRead(`@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -like '*monitor-sampler.ps1*' -and $_.ProcessId -ne $PID }).Count`));
    const waitSamplers = async (predicate, label, timeout = 20000) => {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (predicate(samplerCount())) return true;
        await sleep(500);
      }
      throw new Error(`Tempo esgotado esperando: ${label}`);
    };
    const metric = (id) =>
      run(`(() => { const el = document.querySelector('[data-metric="${id}"]'); return el ? { state: el.dataset.state, value: el.dataset.value === undefined ? null : Number(el.dataset.value), text: el.textContent } : null; })()`);
    const status = () => run(`document.querySelector('[data-testid=monitor-status]')?.textContent ?? null`);
    const cpuNow = () => {
      let idle = 0;
      let total = 0;
      for (const c of os.cpus()) {
        idle += c.times.idle;
        total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
      }
      return { idle, total };
    };
    const busyBetween = (a, b) => 100 * (1 - (b.idle - a.idle) / (b.total - a.total));

    check('antes de abrir o Monitoramento, nenhum leitor roda no Windows', samplerCount() === 0, String(samplerCount()));
    await go('#/app/monitoramento', '[data-testid=monitor-page]');
    await waitFor(exists('[data-testid=card-cpu]'), 'primeira leitura do monitoramento', 60000);
    await waitFor(`document.querySelector('[data-testid=monitor-status]')?.textContent === 'Ao vivo'`, 'estado "Ao vivo"', 30000);
    check('com a página aberta existe EXATAMENTE um leitor (monitor-sampler.ps1) rodando no Windows', samplerCount() === 1, String(samplerCount()));
    await sleep(6000); // algumas leituras: gráficos e custo do leitor
    await shot('p8-01-monitoramento');

    const logical = os.cpus().length;
    const cells = await run(`document.querySelectorAll('[data-testid=cpu-threads] .thread-cell').length`);
    check('CPU: um quadrado por processador lógico (quantidade lida por fora com os.cpus)', cells === logical, `${cells} × ${logical}`);
    const cpuUse = await metric('cpu.usagePct');
    check('CPU: o uso total é um número entre 0 e 100', cpuUse.state === 'live' && cpuUse.value >= 0 && cpuUse.value <= 100, String(cpuUse.value));
    const mhz = await metric('cpu.effectiveMHz');
    const nominal = await metric('cpu.nominalMHz');
    check('CPU: a frequência atual vem rotulada como ESTIMADA e fica numa faixa plausível em torno da nominal', /estimada/.test(mhz.text) && mhz.value > nominal.value * 0.1 && mhz.value < nominal.value * 2, `${mhz.value} MHz (nominal ${nominal.value})`);
    const cpuTemp = await metric('cpu.temperatureC');
    check(
      'CPU: a temperatura é "Indisponível" e explica o motivo (nenhum número inventado)',
      cpuTemp.state === 'unavailable' && cpuTemp.value === null && /Indisponível/.test(cpuTemp.text) && /zona(s)? térmica|zona\(s\) térmica/.test(cpuTemp.text) && /não instala drivers de sensor nem estima/.test(cpuTemp.text)
    );

    const memUsed = await metric('memory.usedMB');
    const memAvail = await metric('memory.availableMB');
    const totalOutside = os.totalmem() / 1048576;
    const freeOutside = os.freemem() / 1048576;
    check(
      'Memória: disponível e em uso batem com o que o Node lê por fora (os.totalmem e os.freemem)',
      Math.abs(memAvail.value - freeOutside) / totalOutside < 0.08 && Math.abs(memUsed.value - (totalOutside - freeOutside)) / totalOutside < 0.08,
      `disponível ${Math.round(memAvail.value)} × ${Math.round(freeOutside)} MB`
    );

    const gpusOutside = (psRead(`@(Get-CimInstance Win32_VideoController | Where-Object { $_.PNPDeviceID -match 'VEN_(10DE|1002|8086)' } | ForEach-Object { $_.Name }) -join '#'`) ?? '').split('#').filter(Boolean).sort();
    const gpusInside = (await run(`[...document.querySelectorAll('[data-testid=card-gpu] h2')].map((h) => h.textContent)`)).sort();
    check('GPUs: os cartões têm os mesmos nomes que o Windows lista por fora (Win32_VideoController)', gpusInside.length > 0 && JSON.stringify(gpusInside) === JSON.stringify(gpusOutside), gpusInside.join(' | '));

    const smiExe = path.join(sys32, 'nvidia-smi.exe');
    if (fs.existsSync(smiExe) && gpusInside.some((n) => /NVIDIA/i.test(n))) {
      const [smiTemp, smiTotal, smiUsed] = execFileSync(smiExe, ['--query-gpu=temperature.gpu,memory.total,memory.used', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true }).trim().split(/\s*,\s*/).map(Number);
      const nvId = await run(`document.querySelector('[data-testid=card-gpu][data-vendor=nvidia]').dataset.gpuId`);
      const nvTemp = await metric(`gpu:${nvId}.temperatureC`);
      const nvTotal = await metric(`gpu:${nvId}.vramTotalMB`);
      const nvUsed = await metric(`gpu:${nvId}.vramUsedMB`);
      check(
        'GPU NVIDIA: temperatura e memória de vídeo batem com o nvidia-smi lido por fora',
        Math.abs(nvTemp.value - smiTemp) <= 8 && nvTotal.value === smiTotal && Math.abs(nvUsed.value - smiUsed) / smiTotal < 0.1,
        `${nvTemp.value} °C × ${smiTemp} °C; ${nvUsed.value} × ${smiUsed} de ${smiTotal} MB`
      );
      const nvFan = await metric(`gpu:${nvId}.fanPct`);
      check('GPU NVIDIA: a ventoinha vem rotulada como velocidade PRETENDIDA (% do máximo), nunca como RPM', /não é RPM/.test(nvFan.text) || nvFan.state === 'unavailable');
    }
    const others = await run(
      `[...document.querySelectorAll('[data-testid=card-gpu]:not([data-vendor=nvidia])')].map((c) => ({ id: c.dataset.gpuId, reasons: c.querySelector('[data-testid=gpu-reasons]')?.textContent ?? '' }))`
    );
    let othersOk = others.length > 0;
    for (const g of others) {
      for (const key of ['temperatureC', 'coreClockMHz', 'powerW', 'fanPct']) {
        const m = await metric(`gpu:${g.id}.${key}`);
        if (m.state !== 'unavailable') othersOk = false;
      }
      if (!/só consegue ler isso de GPUs NVIDIA/.test(g.reasons)) othersOk = false;
    }
    check('GPU que não é NVIDIA: temperatura, clock, consumo e ventoinha são "Indisponível", com o motivo na tela', othersOk, `${others.length} GPU(s)`);

    const disksOutside = (psRead(`@(Get-PhysicalDisk | ForEach-Object { [string]$_.DeviceId + '~' + $_.FriendlyName + '~' + (($_ | Get-StorageReliabilityCounter).Temperature) }) -join '#'`) ?? '')
      .split('#')
      .filter(Boolean)
      .map((l) => l.split('~'));
    const disksInside = await run(`[...document.querySelectorAll('[data-testid=disk]')].map((d) => ({ id: d.dataset.diskId, title: d.querySelector('h3').textContent }))`);
    let disksOk = disksInside.length === disksOutside.length && disksInside.length > 0;
    for (const [id, name, temp] of disksOutside) {
      const inside = disksInside.find((d) => d.id === id);
      if (!inside || !inside.title.includes(name)) {
        disksOk = false;
        continue;
      }
      const t = await metric(`disk:${id}.temperatureC`);
      if (temp === '' ? t.state !== 'unavailable' : t.state !== 'live' || Math.abs(t.value - Number(temp)) > 6) disksOk = false;
    }
    check('Discos: os mesmos discos físicos que o Windows lista por fora, com a temperatura que o próprio disco informa', disksOk, disksOutside.map((d) => `${d[1]} ${d[2]} °C`).join('; '));

    await run(`document.querySelector('[data-testid=card-gpu][data-vendor=nvidia]')?.scrollIntoView({ block: 'start' })`);
    await shot('p8-01b-gpu');
    await run(`document.querySelector('[data-testid=card-storage]')?.scrollIntoView({ block: 'start' })`);
    await shot('p8-01c-discos-ventoinhas');
    const fan = await metric('fan.system');
    check('Ventoinhas da placa-mãe e da CPU: "Indisponível", com o motivo do Windows (Win32_Fan)', fan.state === 'unavailable' && /Win32_Fan|DesiredSpeed/.test(fan.text));

    await run(`document.querySelector('[data-testid=monitor-sources]').open = true`);
    const hosts = await run(`[...document.querySelectorAll('[data-testid=monitor-sources] .source-list a')].map((a) => new URL(a.href).hostname)`);
    check('Fontes: 6 páginas oficiais, só de microsoft.com e nvidia.com', hosts.length === 6 && hosts.every((h) => /(^|\.)(microsoft|nvidia)\.com$/.test(h)), [...new Set(hosts)].join(', '));
    const costText = await run(`document.querySelector('[data-testid=reader-cost]').textContent`);
    check('O custo do próprio monitoramento é mostrado (média, em % de UM núcleo, sem o serviço WMI)', /usa em média [\d,]+% de UM núcleo/.test(costText) && /não inclui o trabalho do serviço WMI/.test(costText), costText.slice(0, 90));

    await click('[data-testid=monitor-pause]');
    await waitFor(`document.querySelector('[data-testid=monitor-status]')?.textContent === 'Pausado'`, 'estado "Pausado"');
    await waitSamplers((n) => n === 0, 'o leitor encerrar ao pausar');
    check('Pausar encerra o leitor no Windows', true);
    await click('[data-testid=monitor-resume]');
    await waitFor(`document.querySelector('[data-testid=monitor-status]')?.textContent === 'Ao vivo'`, 'estado "Ao vivo" ao retomar', 40000);
    check('Retomar inicia o leitor de novo (um só)', samplerCount() === 1, String(samplerCount()));

    // Medições de 30 s: "antes" e "depois", conferidas contra o uso de CPU medido por fora no mesmo intervalo
    const measureOne = async (label) => {
      await fill('.measure-form input', label);
      const before = cpuNow();
      const count = await run(`document.querySelectorAll('[data-testid=measurement-list] li').length`);
      await click('[data-testid=measure-start]');
      await waitFor(exists('[data-testid=measuring]'), 'medição em andamento');
      const running = await run(`document.querySelector('[data-testid=measuring]').textContent`);
      await waitFor(`document.querySelectorAll('[data-testid=measurement-list] li').length === ${count + 1}`, `medição "${label}" salva`, 70000);
      return { busy: busyBetween(before, cpuNow()), running };
    };
    const first = await measureOne('antes e2e');
    check('Medição: mostra o andamento e avisa para manter a página aberta', /Mantenha esta página aberta/.test(first.running) && /Medindo “antes e2e”/.test(first.running));
    const savedText = await run(`document.querySelector('[data-testid=measurement-list] li').textContent`);
    const savedCpu = Number(/CPU\s*([\d.,]+)/.exec(savedText)?.[1]?.replace(',', '.'));
    check('Medição salva: o uso médio de CPU fica perto do medido por fora no mesmo intervalo', Number.isFinite(savedCpu) && Math.abs(savedCpu - first.busy) < 25, `por dentro ${savedCpu} % × por fora ${first.busy.toFixed(1)} %`);
    check('Medição salva: aparece com o nome dado, a data e a quantidade de leituras', /antes e2e/.test(savedText) && /\d+ leituras/.test(savedText), savedText.slice(0, 80));
    await shot('p8-02-medicao');

    await measureOne('depois e2e');
    await run(`document.querySelectorAll('[data-testid=measurement-list] input[type=checkbox]').forEach((c) => c.click())`);
    await waitFor(`!document.querySelector('[data-testid=compare-button]').disabled`, 'botão de comparar habilitado');
    await click('[data-testid=compare-button]');
    await waitFor(exists('[data-testid=comparison]'), 'comparação');
    const cmp = await run(`(() => {
      const row = document.querySelector('[data-metric-row="cpu.usagePct"]');
      const cells = row ? [...row.querySelectorAll('td')].map((td) => td.textContent) : [];
      return { cells, applied: document.querySelector('[data-testid=compare-applied]').textContent, caveats: document.querySelector('[data-testid=compare-caveats]').textContent, all: document.querySelector('[data-testid=comparison]').textContent, rows: document.querySelectorAll('.compare-table tbody tr').length };
    })()`);
    const num = (t) => Number(t.replace(/[^\d,−-]/g, '').replace('−', '-').replace(',', '.'));
    check('Comparação: a variação mostrada é a diferença entre "depois" e "antes" (CPU)', cmp.cells.length === 4 && Math.abs(num(cmp.cells[2]) - num(cmp.cells[1]) - num(cmp.cells[3])) < 0.2, cmp.cells.join(' | '));
    check('Comparação: lista as leituras comuns às duas medições', cmp.rows >= 6, `${cmp.rows} linhas`);
    check('Comparação: diz que o Mago não aplicou nenhuma otimização real entre as duas medições', /Nenhuma otimização real do Mago/.test(cmp.applied));
    check('Comparação: avisa que a diferença não prova a causa e não declara melhor ou pior', /não prova que uma otimização a causou/.test(cmp.caveats) && /não classifica as mudanças como melhores ou piores/.test(cmp.caveats) && !/melhorou|piorou|ganho|mais rápido/i.test(cmp.all));
    await shot('p8-03-comparacao');

    await run(`document.querySelector('[data-testid=measurement-list] li button').click()`);
    check('Apagar medição pede confirmação antes de apagar', /Confirmar: apagar/.test(await run(`document.querySelector('[data-testid=measurement-list] li button').textContent`)));
    await run(`document.querySelector('[data-testid=measurement-list] li button').click()`);
    await waitFor(`document.querySelectorAll('[data-testid=measurement-list] li').length === 1`, 'uma medição apagada');
    check('Apagar medição remove só aquela', true);

    const ipcCode = (channel, payload) => run(`window.mago.invoke(${JSON.stringify(channel)}, ${JSON.stringify(payload)}).then((r) => (r.ok ? 'aceitou' : r.error.code))`);
    check('IPC: nome de medição com mais de 60 caracteres é recusado', (await ipcCode('monitor:measure', { label: 'x'.repeat(61) })) === 'VALIDATION');
    for (const bad of [{ beforeId: '..\\..\\x', afterId: 'y' }, { beforeId: 'a' }, null]) {
      check('IPC: comparar com identificadores fora do formato é recusado (' + JSON.stringify(bad) + ')', (await ipcCode('measurements:compare', bad)) === 'VALIDATION');
    }
    check('IPC: apagar medição com identificador fora do formato é recusado', (await ipcCode('measurements:delete', { id: 'abc' })) === 'VALIDATION');

    await go('#/app/diagnostico', '.page-header');
    await waitSamplers((n) => n === 0, 'o leitor encerrar ao sair da página');
    check('Sair da página encerra o leitor no Windows (nada fica lendo em segundo plano)', true);

    // Uma análise (que mede o computador como ele está) para o monitoramento antes de começar
    await go('#/app/monitoramento', '[data-testid=monitor-page]');
    await waitFor(`document.querySelector('[data-testid=monitor-status]')?.textContent === 'Ao vivo'`, 'estado "Ao vivo" antes da análise', 60000);
    const scanned = await run(`window.mago.invoke('scan:start').then((r) => r.ok)`);
    check('Iniciar uma análise: a análise roda', scanned === true);
    await waitFor(`document.querySelector('[data-testid=monitor-status]')?.textContent === 'Parado'`, 'estado "Parado" depois da análise');
    check('Iniciar uma análise encerrou o monitoramento (a página mostra "Parado" e não há leitor no Windows)', samplerCount() === 0);
    await go('#/app/diagnostico', '.page-header');

    // ── Fase 9: notas dos jogos e consulta à internet (desligada por padrão), conferidas por observação independente da rede ──
    const { shell: electronShell, session: electronSession } = require('electron');
    const openedLinks = [];
    const realOpenExternal = electronShell.openExternal;
    electronShell.openExternal = async (url) => {
      openedLinks.push(url); // o roteiro nunca abre o navegador do usuário
    };
    // Tudo o que o processo principal pedir pela sessão das consultas, e tudo o que a INTERFACE pedir pela internet, visto por fora do app
    const officialRequests = [];
    electronSession.fromPartition('mago-official').webRequest.onBeforeRequest((details, callback) => {
      officialRequests.push(details.url);
      callback({});
    });
    const rendererWebRequests = [];
    electronSession.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
      rendererWebRequests.push(details.url);
      callback({});
    });
    const prefsBefore = await run(`window.mago.invoke('prefs:get').then((r) => JSON.stringify(r.data))`);

    await go('#/app/patch-notes', '[data-testid=patch-page]');
    await waitFor(exists('[data-testid=network-consent]'), 'cartão da consulta à internet');
    const gate = await run(`({ enabled: document.querySelector('[data-testid=network-consent]').dataset.enabled, status: document.querySelector('[data-testid=network-status]').textContent, hosts: [...document.querySelectorAll('[data-testid=network-allowed] code')].map((c) => c.textContent), text: document.querySelector('[data-testid=network-consent]').textContent })`);
    check('Notas: a consulta à internet vem DESLIGADA e a tela diz que hoje o Mago não faz nenhuma conexão', gate.enabled === 'false' && gate.status === 'Desligada' && /Hoje o Mago não faz nenhuma conexão/.test(gate.text), gate.status);
    check('Notas: antes de ligar, a tela lista os dois únicos endereços e diz que nenhum dado seu é enviado', gate.hosts.length === 2 && gate.hosts.some((h) => h.includes('api.steampowered.com')) && gate.hosts.some((h) => h.includes('forum.cfx.re')) && /Nenhum dado seu é enviado/.test(gate.text) && /endereço de IP/.test(gate.text), gate.hosts.join(' | '));
    await shot('p9-01-consentimento');

    // CS2 com a chave desligada: nenhuma conexão
    await click('input[name=patchgame][value=cs2]');
    await waitFor(exists('[data-testid=patch-section][data-source="steam-cs2"][data-status="consent-required"]'), 'CS2 sem permissão');
    const cs2Off = await run(`document.querySelector('[data-testid=patch-section][data-source="steam-cs2"]').textContent`);
    check('Notas (chave desligada): o CS2 mostra "consulta desligada", sem notas, com o link da página oficial', /A consulta à internet está desligada/.test(cs2Off) && (await run(`document.querySelectorAll('[data-testid=patch-section][data-source="steam-cs2"] [data-testid=patch-entry]').length`)) === 0 && /Ver todas as notas no site oficial/.test(cs2Off));

    // as três fontes que só abrem link: o motivo na tela e o link oficial
    const linkOnly = {};
    for (const game of ['valorant', 'fortnite', 'warzone']) {
      await click(`input[name=patchgame][value=${game}]`);
      await waitFor(exists('[data-testid=patch-section][data-status="link-only"]'), `${game}: só link`);
      linkOnly[game] = await run(`(() => { const s = document.querySelector('[data-testid=patch-section][data-status="link-only"]'); return { reason: s.querySelector('[data-testid=patch-link-only-reason]').textContent, href: s.querySelector('.patch-foot a').href, refresh: !!s.querySelector('[data-testid=patch-refresh]'), pills: s.querySelector('.patch-pills').textContent }; })()`);
    }
    check('VALORANT: só abre o link; o motivo cita os termos da Riot sobre "programas de automação"; sem botão de atualizar', /programas de automação/.test(linkOnly.valorant.reason) && /playvalorant\.com/.test(linkOnly.valorant.href) && !linkOnly.valorant.refresh && /Só abre o link/.test(linkOnly.valorant.pills));
    check('Fortnite: só abre o link; o motivo diz que o site responde 403 a programas e que o Mago não contorna bloqueios', /403/.test(linkOnly.fortnite.reason) && /não tenta contornar bloqueios/.test(linkOnly.fortnite.reason) && /fortnite\.com/.test(linkOnly.fortnite.href));
    check('Warzone: só abre o link; o motivo diz que não há API nem feed oficial', /não achou API nem feed oficial/.test(linkOnly.warzone.reason) && /callofduty\.com/.test(linkOnly.warzone.href));
    await run(`document.querySelector('[data-testid=patch-game-picker]')?.scrollIntoView({ block: 'start' })`);
    await shot('p9-02-so-link');

    await click('input[name=patchgame][value=single-player]');
    await waitFor(exists('[data-testid=patch-no-source]'), 'jogos offline');
    check('Jogos offline: a tela explica que não há uma fonte única de notas', /não têm uma fonte única/.test(await run(`document.querySelector('[data-testid=patch-no-source]').textContent`)));

    await click('input[name=patchgame][value=gta-fivem]');
    await waitFor(`document.querySelectorAll('[data-testid=patch-section][data-status="consent-required"]').length === 2`, 'GTA V / FiveM: duas fontes');
    const kinds = await run(`[...document.querySelectorAll('[data-testid=patch-section]')].map((s) => s.dataset.source + ':' + s.querySelector('.patch-pills').textContent)`);
    check('GTA V / FiveM: duas fontes, a da Cfx.re como notas de atualização e a da Rockstar na Steam como anúncios', kinds.some((k) => /cfx-fivem:.*Notas de atualização/.test(k)) && kinds.some((k) => /steam-gta-v:.*Anúncios do desenvolvedor/.test(k)), kinds.join(' | '));

    const netBefore = await run(`window.mago.invoke('network:log').then((r) => r.data.length)`);
    check('SEM a chave ligada, em 7 jogos: nenhuma consulta no registro do Mago, nenhum pedido pela sessão de rede e nenhum pedido da interface', netBefore === 0 && officialRequests.length === 0 && rendererWebRequests.length === 0, `registro ${netBefore}; sessão ${officialRequests.length}; interface ${rendererWebRequests.length}`);
    const prefsAfterSwitch = await run(`window.mago.invoke('prefs:get').then((r) => JSON.stringify(r.data))`);
    check('Trocar de jogo na aba NÃO muda o perfil escolhido', prefsAfterSwitch === prefsBefore, prefsAfterSwitch);

    // Ligar a chave (ação da pessoa) e ler de verdade; o CS2 já está escolhido, então a primeira leitura é só a dele
    await click('input[name=patchgame][value=cs2]');
    await click('[data-testid=network-enable]');
    await waitFor(`document.querySelector('[data-testid=network-status]').textContent === 'Ligada'`, 'chave ligada');
    await click('input[name=patchgame][value=cs2]');
    await waitFor(exists('[data-testid=patch-section][data-source="steam-cs2"][data-status="ok"]'), 'notas do CS2 lidas da Steam', 40000);
    const ui = await run(`(() => { const e = document.querySelector('[data-testid=patch-section][data-source="steam-cs2"] [data-testid=patch-entry]'); return { id: e.dataset.entryId, title: e.querySelector('h4').textContent, lines: [...e.querySelectorAll('[data-testid=patch-lines] li')].map((l) => l.textContent), count: document.querySelectorAll('[data-testid=patch-section][data-source="steam-cs2"] [data-testid=patch-entry]').length }; })()`);
    const steamApi = async (appid) => {
      const r = await fetch(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${appid}&count=8&maxlength=0&feeds=steam_community_announcements&format=json`);
      const j = await r.json();
      return j.appnews.newsitems.reduce((a, b) => (b.date > a.date ? b : a));
    };
    const cs2Outside = await steamApi(730);
    check('CS2: a publicação mais recente na tela é a mesma que a API da Steam devolve lida POR FORA do app (id e título)', ui.id === cs2Outside.gid && ui.title === cs2Outside.title, `${ui.id} "${ui.title}"`);
    check('CS2: a tela mostra as primeiras linhas oficiais (no máximo 8), e no máximo 6 publicações', ui.lines.length > 0 && ui.lines.length <= 8 && ui.count >= 1 && ui.count <= 6, `${ui.lines.length} linhas; ${ui.count} publicações`);
    await run(`document.querySelector('[data-testid=patch-game-picker]')?.scrollIntoView({ block: 'start' })`);
    await shot('p9-03-cs2');

    const log1 = await run(`window.mago.invoke('network:log').then((r) => r.data)`);
    const expectedCs2 = 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=730&count=8&maxlength=0&feeds=steam_community_announcements&format=json';
    check('Registro: exatamente UMA consulta, ao endereço oficial da Steam para o CS2, com resposta 200', log1.length === 1 && log1[0].url === expectedCs2 && log1[0].outcome === 'ok' && log1[0].status === 200, JSON.stringify(log1[0] ?? null).slice(0, 120));
    check('Observação por fora: a sessão de rede do Mago fez só esse pedido; a interface continua sem nenhum pedido pela internet', officialRequests.length <= 1 && rendererWebRequests.length === 0, `sessão ${officialRequests.length}; interface ${rendererWebRequests.length}`);
    const refreshText = await run(`document.querySelector('[data-testid=patch-section][data-source="steam-cs2"] [data-testid=patch-refresh]').textContent`);
    check('"Atualizar agora" respeita o intervalo mínimo de 1 minuto (o botão diz em quantos segundos volta)', /Atualizar de novo em \d+ s/.test(refreshText), refreshText);

    // ARC Raiders (anúncios) e GTA V / FiveM (duas fontes)
    await click('input[name=patchgame][value=arc-raiders]');
    await waitFor(exists('[data-testid=patch-section][data-source="steam-arc-raiders"][data-status="ok"]'), 'ARC Raiders', 40000);
    const arcCard = await run(`(() => { const s = document.querySelector('[data-testid=patch-section][data-source="steam-arc-raiders"]'); return { note: s.querySelector('.patch-note').textContent, pills: s.querySelector('.patch-pills').textContent, id: s.querySelector('[data-testid=patch-entry]').dataset.entryId }; })()`);
    const arcOutside = await steamApi(1808500);
    check('ARC Raiders: rotulado como anúncios do desenvolvedor (não só notas) e a mais recente bate com a Steam lida por fora', /eventos e avisos/.test(arcCard.note) && /Anúncios do desenvolvedor/.test(arcCard.pills) && arcCard.id === arcOutside.gid, `${arcCard.id} × ${arcOutside.gid}`);

    await click('input[name=patchgame][value=gta-fivem]');
    await waitFor(`document.querySelectorAll('[data-testid=patch-section][data-status="ok"]').length === 2`, 'GTA V / FiveM lidos', 40000);
    const fivem = await run(`(() => { const s = document.querySelector('[data-testid=patch-section][data-source="cfx-fivem"]'); return { first: s.querySelector('[data-testid=patch-entry] h4').textContent, id: s.querySelector('[data-testid=patch-entry]').dataset.entryId, count: s.querySelectorAll('[data-testid=patch-entry]').length }; })()`);
    const cfxJson = await (await fetch('https://forum.cfx.re/c/cfxre-announcements/releases-notes/18.json')).json();
    const cfxTop = cfxJson.topic_list.topics.filter((t) => !t.pinned).reduce((a, b) => (Date.parse(b.created_at) > Date.parse(a.created_at) ? b : a));
    check('FiveM: a nota mais recente do fórum da Cfx.re na tela é a mesma lida por fora (id e título)', fivem.id === String(cfxTop.id) && fivem.first === cfxTop.title, `${fivem.id} "${fivem.first}"`);
    const gtaNote = await run(`document.querySelector('[data-testid=patch-section][data-source="steam-gta-v"] .patch-note').textContent`);
    check('GTA V (Steam): a tela avisa que as publicações da Rockstar não são notas de atualização do jogo', /não são notas de atualização/.test(gtaNote));
    await run(`document.querySelector('[data-testid=patch-game-picker]')?.scrollIntoView({ block: 'start' })`);
    await shot('p9-04-fivem-gta');

    // VALORANT de novo, agora com a chave ligada: continua só link e NÃO gera consulta
    await click('input[name=patchgame][value=valorant]');
    await waitFor(exists('[data-testid=patch-section][data-status="link-only"]'), 'VALORANT com a chave ligada');
    const log2 = await run(`window.mago.invoke('network:log').then((r) => r.data)`);
    check('Com a chave ligada, VALORANT/Fortnite/Warzone continuam sem consulta: o registro tem só as 4 fontes lidas (CS2, ARC Raiders, FiveM, GTA V)', log2.length === 4 && log2.every((e) => e.outcome === 'ok' && (/^https:\/\/api\.steampowered\.com\/ISteamNews\//.test(e.url) || e.url === 'https://forum.cfx.re/c/cfxre-announcements/releases-notes/18.json')), `${log2.length} consultas`);

    // abrir publicações e páginas oficiais: o endereço é reconstruído pelo processo principal
    await click('input[name=patchgame][value=cs2]');
    await waitFor(exists('[data-testid=patch-section][data-source="steam-cs2"][data-status="ok"]'), 'CS2 de novo');
    await run(`document.querySelector('[data-testid=patch-section][data-source="steam-cs2"] [data-testid=patch-open]').click()`);
    await sleep(500);
    check('Abrir a publicação: o navegador receberia o endereço da Steam reconstruído pelo Mago (store.steampowered.com/news/app/730/view/<id>)', openedLinks.at(-1) === `https://store.steampowered.com/news/app/730/view/${ui.id}`, String(openedLinks.at(-1)));
    await run(`document.querySelector('[data-testid=patch-section][data-source="steam-cs2"] .patch-foot a').click()`);
    await sleep(500);
    check('"Ver todas as notas no site oficial" abre a página oficial do catálogo (Steam, notícias do CS2)', openedLinks.at(-1) === 'https://store.steampowered.com/news/app/730', String(openedLinks.at(-1)));
    const ipcP9 = (channel, payload) => run(`window.mago.invoke(${JSON.stringify(channel)}, ${JSON.stringify(payload)}).then((r) => (r.ok ? 'aceitou' : r.error.code))`);
    check('IPC: jogo desconhecido, "atualizar" que não é booleano e endereço no lugar de identificador são recusados', (await ipcP9('patchnotes:get', { gameId: 'minecraft' })) === 'VALIDATION' && (await ipcP9('patchnotes:get', { gameId: 'cs2', refresh: 'sim' })) === 'VALIDATION' && (await ipcP9('patchnotes:open', { gameId: 'cs2', sourceId: 'steam-cs2', entryId: 'https://evil.example' })) === 'VALIDATION' && (await ipcP9('network:set', { enabled: 'sim' })) === 'VALIDATION');
    const openedBefore = openedLinks.length;
    check('IPC: publicação que o Mago não guardou é recusada e nada vai ao navegador', (await ipcP9('patchnotes:open', { gameId: 'cs2', sourceId: 'steam-cs2', entryId: '1' })) === 'NOT_FOUND' && (await ipcP9('patchnotes:open', { gameId: 'valorant', sourceId: 'riot-valorant', entryId: '1' })) === 'VALIDATION' && openedLinks.length === openedBefore);

    // Desligar: nenhuma consulta nova; o que estava guardado continua à vista, marcado como guardado
    await go('#/app/configuracoes', '[data-testid=network-consent]');
    await click('[data-testid=network-disable]');
    await waitFor(`document.querySelector('[data-testid=network-status]').textContent === 'Desligada'`, 'chave desligada');
    await waitFor(`/Nenhuma/.test(document.querySelector('[data-testid=privacy-network]')?.textContent ?? '')`, 'resumo de privacidade atualizado depois de desligar');
    check('Configurações: o resumo de privacidade volta a dizer "Nenhuma" conexão de rede', /Nenhuma/.test(await run(`document.querySelector('[data-testid=privacy-network]').textContent`)));
    await go('#/app/patch-notes', '[data-testid=patch-page]');
    await click('input[name=patchgame][value=cs2]');
    await waitFor(exists('[data-testid=patch-section][data-source="steam-cs2"][data-status="consent-required"]'), 'CS2 depois de desligar');
    const afterOff = await run(`(() => { const s = document.querySelector('[data-testid=patch-section][data-source="steam-cs2"]'); return { entries: s.querySelectorAll('[data-testid=patch-entry]').length, fetched: s.querySelector('[data-testid=patch-fetched]')?.textContent ?? '', refresh: !!s.querySelector('[data-testid=patch-refresh]') }; })()`);
    check('Depois de desligar: as notas guardadas continuam aparecendo, marcadas como "Guardado em", sem botão de atualizar', afterOff.entries > 0 && /Guardado em/.test(afterOff.fetched) && !afterOff.refresh, `${afterOff.entries} publicações; ${afterOff.fetched}`);
    const log3 = await run(`window.mago.invoke('network:log').then((r) => r.data.length)`);
    check('Depois de desligar: nenhuma consulta nova (o registro continua com as 4 de antes)', log3 === 4, String(log3));
    await run(`document.querySelector('[data-testid=patch-game-picker]')?.scrollIntoView({ block: 'start' })`);
    await shot('p9-05-desligado-com-guardado');

    // apagar as notas guardadas
    await click('[data-testid=patch-clear]');
    await waitFor(exists('[data-testid=patch-section][data-source="steam-cs2"] [data-testid=patch-consent-note]') + ` && document.querySelectorAll('[data-testid=patch-section][data-source="steam-cs2"] [data-testid=patch-entry]').length === 0`, 'notas apagadas');
    check('"Apagar notas guardadas" remove as notas do banco (a tela volta a não ter nenhuma)', true);

    // ── Fase 10: atualizações do Windows, dos drivers e dos programas. O Mago só detecta e guia; conferido por leituras independentes ──
    // O roteiro NUNCA atualiza nada. Para ter uma conferência independente, ele mesmo LÊ (só lê) o que o Windows, o registro e o winget informam.
    {
      const utf8 = '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); ';
      const psLong = (script, timeout) => {
        try {
          return execFileSync(path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', utf8 + script], { encoding: 'utf8', windowsHide: true, timeout, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        } catch {
          return null;
        }
      };
      const psJson = (script, timeout) => {
        const text = psLong(script, timeout);
        try {
          return text === null ? null : JSON.parse(text);
        } catch {
          return null;
        }
      };
      const regQuery = (key, name) => {
        try {
          const out = execFileSync(path.join(sys32, 'reg.exe'), ['query', key, '/v', name], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
          return new RegExp(`${name}\\s+REG_\\w+\\s+(.+)`, 'i').exec(out)?.[1]?.trim() ?? null;
        } catch {
          return null; // o valor não existe
        }
      };
      const CV = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
      const WU_POLICY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate';
      const hotfixes = () => (psLong(`@(Get-HotFix | ForEach-Object { $_.HotFixID }) -join ','`, 90000) ?? '?').split(',').filter(Boolean).sort().join(',');
      const wuauserv = () => psLong('(Get-Service wuauserv).Status.ToString()', 30000);
      // quantos processos do Windows têm ESSE texto na linha de comando (o próprio leitor é excluído)
      const procs = (names, pattern) =>
        Number(psLong(`@(Get-CimInstance Win32_Process | Where-Object { $_.Name -in @(${names.map((n) => `'${n}'`).join(',')}) -and $_.CommandLine -like '${pattern}' -and $_.ProcessId -ne $PID }).Count`, 30000));
      const wuProcs = () => procs(['powershell.exe'], '*collect-windows-update.ps1*');
      const wingetProcs = () => procs(['winget.exe'], '*upgrade*--source*winget*');
      const wingetExe = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps', 'winget.exe');
      const wingetOutside = () => {
        try {
          const text = execFileSync(wingetExe, ['upgrade', '--source', 'winget', '--disable-interactivity'], { encoding: 'utf8', windowsHide: true, timeout: 150000, stdio: ['ignore', 'pipe', 'ignore'] });
          return { text: text.replace(/\r/g, ''), failed: false };
        } catch (error) {
          return { text: String(error.stdout ?? '').replace(/\r/g, ''), failed: true };
        }
      };
      const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
      // a tabela do winget sem o "girador" de progresso que ele pode escrever na saída
      const wingetTable = (text) =>
        text
          .split('\n')
          .map((l) => l.trimEnd())
          .filter((l) => !/^[-\\|/ ]*$/.test(l) || /^-{10,}$/.test(l))
          .join('\n');
      const netKinds = async () => run(`window.mago.invoke('network:log').then((r) => r.data.map((e) => e.kind))`);

      // ── Estado inicial: nenhuma ferramenta acionada, permissão desligada ──
      const logLengthStart = await run(`window.mago.invoke('network:log').then((r) => r.data.length)`);
      const mainSessionRequestsStart = officialRequests.length;
      const wuauservStart = wuauserv();
      await go('#/app/atualizacoes', '[data-testid=updates-windows]');
      await waitFor(exists('[data-testid=updates-gpus]'), 'seção das placas de vídeo');
      const gate10 = await run(`({ enabled: document.querySelector('[data-testid=tools-consent]').dataset.enabled, status: document.querySelector('[data-testid=tools-status]').textContent, text: document.querySelector('[data-testid=tools-consent]').textContent, tools: [...document.querySelectorAll('[data-testid=tools-list] li')].map((li) => li.dataset.tool), wuDisabled: document.querySelector('[data-testid=check-windows-update]').disabled, wgDisabled: document.querySelector('[data-testid=check-winget]').disabled, page: document.querySelector('[data-testid=updates-page]').textContent })`);
      check('Atualizações: a permissão das ferramentas da Microsoft vem DESLIGADA e a tela diz que hoje o Mago não aciona nenhuma ferramenta', gate10.enabled === 'false' && gate10.status === 'Desligada' && /Hoje o Mago não aciona nenhuma ferramenta/.test(gate10.text) && /separada/.test(gate10.text), gate10.status);
      check('Atualizações: antes de ligar, a tela lista as ferramentas (a consulta e o "Atualizar tudo", que só roda depois da confirmação) e diz que o Mago nunca desinstala nem aceita termos por você', sameSet(gate10.tools, ['winget', 'winget-upgrade', 'windows-update']) && /nunca desinstala nem aceita termos por você/.test(gate10.text) && /só instala algo quando você clica em/.test(gate10.text.replace(/\s+/g, ' ')) && /só detecta e guia/.test(gate10.page), gate10.tools.join(','));
      check('Atualizações (permissão desligada): os dois botões de verificar estão desabilitados', gate10.wuDisabled === true && gate10.wgDisabled === true);
      const ov0 = await run(`window.mago.invoke('updates:overview').then((r) => (r.ok ? { tools: r.data.toolsEnabled, wu: r.data.checks['windows-update'].status, wg: r.data.checks.winget.status, wingetAvailable: r.data.wingetAvailable } : r.error.code))`);
      check('IPC updates:overview sem a permissão: ferramentas desligadas e as duas verificações "consent-required"', ov0.tools === false && ov0.wu === 'consent-required' && ov0.wg === 'consent-required', JSON.stringify(ov0));
      const wingetFile = (() => {
        try {
          fs.lstatSync(wingetExe); // o apelido do winget não pode ser aberto pelo Node (existsSync diria que não existe)
          return true;
        } catch {
          return false;
        }
      })();
      check('Atualizações: "winget encontrado" na tela bate com a existência do apelido do winget no Windows (conferido por lstat, por fora)', ov0.wingetAvailable === wingetFile, `${ov0.wingetAvailable} × ${wingetFile}`);

      const forcedOff = await run(`Promise.all(['windows-update', 'winget'].map((id) => window.mago.invoke('updates:check', { id }).then((r) => (r.ok ? r.data.status : r.error.code))))`);
      check('SEM a permissão, pedir a verificação pelo canal recusa: "consent-required" nas duas, nenhuma entrada no registro e nenhum processo da busca ou do winget no Windows', JSON.stringify(forcedOff) === JSON.stringify(['consent-required', 'consent-required']) && (await run(`window.mago.invoke('network:log').then((r) => r.data.length)`)) === logLengthStart && wuProcs() === 0 && wingetProcs() === 0, JSON.stringify(forcedOff));
      check('Abrir a página de Atualizações (só leitura local) não iniciou o serviço do Windows Update', wuauservStart !== 'Stopped' || wuauserv() === 'Stopped', `antes ${wuauservStart}, depois ${wuauserv()}`);
      await shot('p10-01-permissao-desligada');

      // ── Estado local do Windows: o que a tela mostra contra leituras independentes (registro, Get-Service, Get-HotFix) ──
      const build = regQuery(CV, 'CurrentBuild');
      const display = regQuery(CV, 'DisplayVersion');
      const ubr = regQuery(CV, 'UBR');
      const facts = await run(`document.querySelector('[data-testid=windows-facts]').textContent`);
      check('Windows: versão e compilação na tela são as do registro lido por fora (DisplayVersion, CurrentBuild e UBR)', build !== null && ubr !== null && facts.includes(`${display ?? '—'} (compilação ${build}.${Number(ubr)})`), `${display} ${build}.${Number(ubr)}`);
      const startNames = { Automatic: 'automático', Manual: 'manual', Disabled: 'desativado', Boot: 'na inicialização', System: 'do sistema' };
      const svcOutside = psJson(`ConvertTo-Json -Compress -InputObject @(Get-Service -Name wuauserv, UsoSvc, BITS | ForEach-Object { [pscustomobject]@{ n = $_.Name; t = [string]$_.StartType } })`, 30000) ?? [];
      const svcText = await run(`document.querySelector('[data-testid=windows-services]').textContent`);
      check('Windows: os três serviços (wuauserv, UsoSvc, BITS) aparecem com o tipo de início que o Get-Service informa por fora', svcOutside.length === 3 && svcOutside.every((s) => new RegExp(`${s.n}: [^,]+, início ${startNames[s.t] ?? s.t}`).test(svcText)), svcOutside.map((s) => `${s.n}:${s.t}`).join(' '));
      const policyDrivers = regQuery(WU_POLICY, 'ExcludeWUDriversInQualityUpdate');
      const policyText = await run(`document.querySelector('[data-testid=windows-policies]').textContent`);
      const expectExclude = policyDrivers !== null && Number.parseInt(policyDrivers, 16) === 1;
      check('Windows: a política "não incluir drivers com as atualizações" aparece na tela se e somente se o registro lido por fora a ativa', /Do not include drivers with Windows Updates/.test(policyText) === expectExclude, `registro ${policyDrivers}`);
      if (expectExclude) check('Windows: a tela explica o que a política faz de verdade (não inclui drivers junto das atualizações de qualidade) sem dizer que o Windows Update não oferece drivers', /não inclui drivers junto das atualizações de qualidade/.test(policyText) && !/não oferece drivers/.test(policyText));
      const topKb = (psLong(`@(Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 3 | ForEach-Object { $_.HotFixID }) -join ','`, 90000) ?? '').split(',').filter(Boolean);
      const lastUpdate = await run(`document.querySelector('[data-testid=windows-last-update]').textContent`);
      check('Windows: a "última atualização registrada" é uma das 3 mais recentes que o Get-HotFix lista por fora, e a tela avisa que o histórico (QFE) pode não listar todos os tipos', topKb.some((kb) => lastUpdate.startsWith(kb)) && /QFE/.test(lastUpdate), lastUpdate.slice(0, 60));
      await run(`document.querySelector('[data-testid=updates-windows]').scrollIntoView({ block: 'start' })`);
      await shot('p10-02-estado-local');

      // abrir Configurações > Windows Update: endereço fixo do Mago
      const openedBefore10 = openedLinks.length;
      await click('[data-testid=open-windows-update]');
      await sleep(600);
      check('"Abrir o Windows Update" pede ao Windows o endereço ms-settings:windowsupdate (o roteiro captura o pedido: nenhuma janela abre)', openedLinks.length === openedBefore10 + 1 && openedLinks.at(-1) === 'ms-settings:windowsupdate', String(openedLinks.at(-1)));

      // ── Placas de vídeo: versão e data instaladas, versão mais nova INDISPONÍVEL, link oficial ──
      const gpus10 = await run(`[...document.querySelectorAll('[data-testid=updates-gpu]')].map((g) => ({ name: g.querySelector('h3').textContent, installed: g.querySelector('[data-testid=gpu-installed]').textContent, latest: g.querySelector('[data-testid=gpu-latest]').textContent, links: [...g.querySelectorAll('a')].map((a) => a.getAttribute('href')) }))`);
      const namesOutside = (psLong(`@(Get-CimInstance Win32_VideoController | Where-Object { $_.PNPDeviceID -match 'VEN_(10DE|1002|8086)' } | ForEach-Object { $_.Name }) -join '#'`, 30000) ?? '').split('#').filter(Boolean);
      const smiVersion = (() => {
        try {
          return execFileSync(path.join(sys32, 'nvidia-smi.exe'), ['--query-gpu=driver_version', '--format=csv,noheader'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\r?\n/)[0];
        } catch {
          return null;
        }
      })();
      const wmiVersions = new Set(psLong(`@(Get-CimInstance Win32_VideoController | ForEach-Object { $_.DriverVersion }) -join '#'`, 30000)?.split('#') ?? []);
      check('Placas de vídeo: os nomes na tela são os que o Windows lista por fora (Win32_VideoController)', gpus10.length > 0 && sameSet(gpus10.map((g) => g.name), namesOutside), gpus10.map((g) => g.name).join(' | '));
      check('Placas de vídeo: a versão do driver na tela é a que a fonte independente informa (nvidia-smi ou Win32_VideoController)', gpus10.every((g) => (smiVersion !== null && g.installed.startsWith(smiVersion)) || [...wmiVersions].some((v) => v && g.installed.startsWith(v))), `${gpus10.map((g) => g.installed.slice(0, 40)).join(' | ')} × smi ${smiVersion}`);
      check('Placas de vídeo: a "versão mais nova" aparece como INDISPONÍVEL, com o motivo, e cada placa tem o link da página oficial do fabricante', gpus10.every((g) => /Indisponível/.test(g.latest) && /não consulta a versão mais nova do driver de vídeo/.test(g.latest) && g.links.some((l) => /nvidia\.com|amd\.com|intel\.com/.test(l ?? ''))), gpus10.map((g) => g.links.join(',')).join(' | ').slice(0, 120));
      check('Placas de vídeo: a tela oferece o passo a passo de atualização do driver (tutorial)', gpus10.every((g) => g.links.some((l) => (l ?? '').includes('tutoriais/gpu.update-driver'))));
      await run(`document.querySelector('[data-testid=updates-gpus]').scrollIntoView({ block: 'start' })`);
      await shot('p10-03-placas-de-video');

      // ── Outros drivers: os mais antigos que não são os padrões do Windows, conferidos contra o Win32_PnPSignedDriver ──
      const oldRows = await run(`[...document.querySelectorAll('[data-testid=oldest-drivers] tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent))`);
      const pnp = psJson(`ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName } | ForEach-Object { [pscustomobject]@{ d = [string]$_.DeviceName; v = [string]$_.DriverVersion } })`, 120000) ?? [];
      check('Outros drivers: de 1 a 10 linhas, nenhuma de fabricante "Microsoft" ou "(Standard...)" (esses são os padrões do Windows)', oldRows.length >= 1 && oldRows.length <= 10 && oldRows.every((r) => !/^microsoft|\(standard/i.test(r[1])), `${oldRows.length} linhas`);
      check('Outros drivers: cada linha (dispositivo e versão) existe na lista de drivers assinados que o Windows informa por fora (Win32_PnPSignedDriver)', pnp.length > 0 && oldRows.every((r) => pnp.some((p) => p.d.startsWith(r[0].replace(/…$/, '')) && p.v === r[2])), `${pnp.length} drivers por fora`);
      check('Outros drivers: a tela diz que data antiga não prova problema', /não prova/.test(await run(`document.querySelector('[data-testid=updates-drivers]').textContent`)));
      await run(`document.querySelector('[data-testid=updates-drivers]').scrollIntoView({ block: 'start' })`);
      await shot('p10-04-outros-drivers');

      // ── Linha de base independente ANTES de ligar a permissão ──
      const kbBefore = hotfixes();
      const wingetBefore = wingetOutside();
      check('Linha de base (feita pelo roteiro, por fora): atualizações instaladas lidas e listagem do winget obtida', kbBefore !== '?' && kbBefore.length > 0 && (wingetBefore.text.length > 0), `${kbBefore.split(',').length} atualizações instaladas`);

      // ── Ligar a permissão (ação da pessoa) e checar o efeito no resumo de privacidade ──
      await go('#/app/configuracoes', '[data-testid=tools-consent]');
      await waitFor(exists('[data-testid=privacy-network]'), 'resumo de privacidade');
      check('Configurações: a permissão das ferramentas também aparece aqui, separada, e o resumo de privacidade diz "Nenhuma" conexão', (await run(`document.querySelector('[data-testid=tools-status]').textContent`)) === 'Desligada' && /Nenhuma/.test(await run(`document.querySelector('[data-testid=privacy-network]').textContent`)));
      await click('[data-testid=tools-enable]');
      await waitFor(`document.querySelector('[data-testid=tools-status]').textContent === 'Ligada'`, 'permissão das ferramentas ligada');
      await waitFor(`/winget e o Windows Update/.test(document.querySelector('[data-testid=privacy-network]')?.textContent ?? '')`, 'resumo de privacidade depois de ligar as ferramentas');
      check('Configurações: com só a permissão das ferramentas ligada, o resumo diz que o Mago não se conecta por conta própria e que quem se conecta é o winget/Windows Update', /O Mago não se conecta por conta própria/.test(await run(`document.querySelector('[data-testid=privacy-network]').textContent`)) && (await run(`document.querySelector('[data-testid=network-status]').textContent`)) === 'Desligada');
      check('Ligar a permissão das ferramentas NÃO liga a das notas dos jogos (são separadas)', (await run(`window.mago.invoke('network:get').then((r) => r.data.enabled + ':' + r.data.tools.enabled)`)) === 'false:true');
      check('Ligar a permissão só grava a escolha: nenhuma ferramenta foi acionada (registro igual, nenhum processo)', (await run(`window.mago.invoke('network:log').then((r) => r.data.length)`)) === logLengthStart && wuProcs() === 0 && wingetProcs() === 0);

      // ── Cancelar: desligar a permissão no meio da busca interrompe o processo do Windows ──
      await go('#/app/atualizacoes', '[data-testid=updates-windows]');
      await waitFor(`!document.querySelector('[data-testid=check-windows-update]')?.disabled`, 'botão de procurar liberado');
      await click('[data-testid=check-windows-update]');
      await waitFor(exists('[data-testid=check-windows-update-cancel]'), 'busca em andamento (botão de cancelar)');
      const t0 = Date.now();
      let wuRunning = 0;
      while (Date.now() - t0 < 25000 && wuRunning === 0) {
        wuRunning = wuProcs();
        if (wuRunning === 0) await sleep(250);
      }
      check('Durante a busca, o Windows mostra por fora o processo do script de busca (a verificação é real)', wuRunning >= 1, `${wuRunning} processo(s)`);
      const offMid = await run(`window.mago.invoke('network:set', { tools: false }).then((r) => (r.ok ? r.data.tools.enabled : r.error.code))`);
      await waitFor(`document.querySelector('[data-testid=updates-windows]')?.dataset.status === 'idle' && !!document.querySelector('[data-testid=check-windows-update]')`, 'busca interrompida', 30000);
      let leftover = wuProcs();
      for (let i = 0; i < 20 && leftover > 0; i++) {
        await sleep(500);
        leftover = wuProcs();
      }
      check('Desligar a permissão no meio da busca a interrompe: a tela volta ao repouso, o processo some do Windows e nenhuma consulta é registrada', offMid === false && leftover === 0 && !(await netKinds()).includes('tool'), `permissão ${offMid}; processos restantes ${leftover}`);

      // ── Ligar de novo e fazer as verificações de verdade ──
      await go('#/app/configuracoes', '[data-testid=tools-consent]');
      await waitFor(`document.querySelector('[data-testid=tools-status]').textContent === 'Desligada'`, 'permissão desligada refletida em Configurações');
      await click('[data-testid=tools-enable]');
      await waitFor(`document.querySelector('[data-testid=tools-status]').textContent === 'Ligada'`, 'permissão ligada de novo');
      await go('#/app/atualizacoes', '[data-testid=updates-windows]');
      await waitFor(`!document.querySelector('[data-testid=check-windows-update]')?.disabled`, 'botão de procurar liberado de novo');
      const wuauservBeforeSearch = wuauserv();
      await click('[data-testid=check-windows-update]');
      await waitFor(`['ok', 'none', 'unavailable'].includes(document.querySelector('[data-testid=updates-windows]')?.dataset.status)`, 'busca do Windows Update concluída', 290000);
      const wuUi = await run(`({ status: document.querySelector('[data-testid=updates-windows]').dataset.status, software: [...document.querySelectorAll('[data-testid=wu-software] li strong')].map((s) => s.textContent), drivers: [...document.querySelectorAll('[data-testid=wu-drivers] li strong')].map((s) => s.textContent), notes: [...document.querySelectorAll('[data-testid=check-notes] li')].map((n) => n.textContent), error: document.querySelector('[data-testid=updates-windows] [data-testid=check-error]')?.textContent ?? null, when: document.querySelector('[data-testid=check-when]')?.textContent ?? '', btn: document.querySelector('[data-testid=check-windows-update]')?.textContent ?? '' })`);
      check('Windows Update (busca real): terminou sem erro', wuUi.status === 'ok' || wuUi.status === 'none', `${wuUi.status} ${wuUi.error ?? ''}`.slice(0, 160));
      const wuOutside = psJson(`$s = New-Object -ComObject Microsoft.Update.Session; $r = $s.CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0'); ConvertTo-Json -Compress -InputObject @($r.Updates | ForEach-Object { [pscustomobject]@{ t = [string]$_.Title; y = [int]$_.Type } })`, 290000);
      check('Windows Update: as atualizações e os drivers pendentes na tela são os mesmos que uma busca independente (feita pelo roteiro, mesmo critério) encontra', wuOutside !== null && sameSet(wuUi.software, wuOutside.filter((u) => u.y === 1).map((u) => u.t)) && sameSet(wuUi.drivers, wuOutside.filter((u) => u.y === 2).map((u) => u.t)), `tela ${wuUi.software.length}+${wuUi.drivers.length}; por fora ${wuOutside?.length ?? '?'}`);
      check('Windows Update: as notas da tela dizem que o Mago não baixa nem instala e que "nada na lista" não prova que tudo está em dia' + (expectExclude ? ', e explicam a política de drivers' : ''), /não baixa nem instala/.test(wuUi.notes.join(' ')) && /não prova/.test(wuUi.notes.join(' ')) && (!expectExclude || /pode listar os drivers pendentes/.test(wuUi.notes.join(' '))));
      check('Windows Update: a tela diz quando verificou, que levou alguns segundos e que o resultado fica só na memória; o botão passa a respeitar o intervalo de 1 minuto', /Verificado em/.test(wuUi.when) && /só na memória/.test(wuUi.when) && /Verificar de novo em \d+ s/.test(wuUi.btn), wuUi.when.slice(0, 80));
      const kbAfterSearch = hotfixes();
      check('Nada foi instalado pela busca: a lista de atualizações instaladas lida por fora é a mesma de antes', kbAfterSearch === kbBefore, `${kbBefore.split(',').length} antes; ${kbAfterSearch.split(',').length} depois; wuauserv ${wuauservBeforeSearch} → ${wuauserv()}`);
      await run(`(document.querySelector('[data-testid=wu-software]') ?? document.querySelector('[data-testid=wu-drivers]') ?? document.querySelector('[data-testid=updates-windows]')).scrollIntoView({ block: 'start' })`);
      await shot('p10-05-windows-update');

      // winget
      await click('[data-testid=check-winget]');
      await waitFor(`['ok', 'none', 'unavailable'].includes(document.querySelector('[data-testid=updates-winget]')?.dataset.status)`, 'verificação do winget concluída', 170000);
      const wg = await run(`({ status: document.querySelector('[data-testid=updates-winget]').dataset.status, error: document.querySelector('[data-testid=updates-winget] [data-testid=check-error]')?.textContent ?? null, rows: [...document.querySelectorAll('[data-testid=winget-table] tbody tr')].map((tr) => ({ id: tr.dataset.wingetId, cells: [...tr.children].map((td) => td.textContent), command: tr.querySelector('[data-testid=winget-command]').textContent })), skipped: !!document.querySelector('[data-testid=winget-skipped]'), notes: [...document.querySelectorAll('[data-testid=winget-notes] li')].map((n) => n.textContent), btn: document.querySelector('[data-testid=check-winget]')?.textContent ?? '' })`);
      const wgAfter = wingetOutside();
      check('winget (listagem real): terminou sem erro e nenhuma linha foi descartada', (wg.status === 'ok' || wg.status === 'none') && !wg.skipped, `${wg.status} ${wg.error ?? ''}`.slice(0, 160));
      const printed = /^(\d+) upgrades? available\.$/m.exec(wgAfter.text);
      if (wg.status === 'ok') {
        check('winget: a quantidade de programas na tela é a que o próprio winget imprime ("N upgrades available.") quando o texto está em inglês', !printed || wg.rows.length === Number(printed[1]), `tela ${wg.rows.length}; winget ${printed?.[1] ?? 'frase não encontrada'}`);
        const rawLines = wgAfter.text.split('\n');
        const rowsMatch = wg.rows.every((r) => {
          const name = r.cells[0].slice(0, r.cells[0].length - ` · ${r.id}`.length);
          const line = rawLines.find((l) => l.startsWith(name));
          return line !== undefined && line.includes(` ${r.id} `) && line.includes(r.cells[1]) && line.trimEnd().endsWith(r.cells[2]);
        });
        check('winget: cada linha da tela (nome, id, versão instalada e disponível) existe, igual, no texto bruto do winget lido por fora', wg.rows.length > 0 && rowsMatch, `${wg.rows.length} programas`);
        check('winget: o comando de cada linha é exatamente "winget upgrade --id <id> --source winget", sem aceitar termos e sem a loja', wg.rows.every((r) => r.command === `winget upgrade --id ${r.id} --source winget`) && wg.rows.every((r) => !/accept|msstore|--silent|--all/.test(r.command)));
      } else {
        check('winget: sem programas a atualizar, o texto bruto do winget também não traz tabela', !wgAfter.text.split('\n').some((l) => /^-{10,}$/.test(l)));
      }
      check('winget: as notas dizem que a loja (msstore) não é lida e que o Mago só executa um comando do winget no "Atualizar tudo", depois da confirmação', /Microsoft Store/.test(wg.notes.join(' ')) && /só executa um comando do winget quando você clica em "Atualizar tudo" ou no ▶ de uma linha e confirma/.test(wg.notes.join(' ')));
      check('Nada foi atualizado pelo winget: a listagem independente de antes e a de depois são idênticas, e as atualizações instaladas do Windows também', wingetTable(wingetBefore.text) === wingetTable(wgAfter.text) && hotfixes() === kbBefore, `${wingetBefore.text.length} × ${wgAfter.text.length} caracteres`);
      check('winget: o botão passa a respeitar o intervalo de 1 minuto', /Verificar de novo em \d+ s/.test(wg.btn), wg.btn);
      await run(`document.querySelector('[data-testid=updates-winget]').scrollIntoView({ block: 'start' })`);
      await shot('p10-06-winget');

      // ── Registro: exatamente duas consultas por ferramenta, e só na memória ──
      const log10 = await run(`window.mago.invoke('network:log').then((r) => r.data)`);
      const toolLog = log10.filter((e) => e.kind === 'tool');
      check('Registro: exatamente 2 consultas de ferramentas (a busca do Windows Update e a listagem do winget), do tipo "tool", sem nenhum endereço de internet', toolLog.length === 2 && toolLog.some((e) => /^winget upgrade --source winget --disable-interactivity$/.test(e.url)) && toolLog.some((e) => /^Windows Update Agent: busca de atualizações/.test(e.url)) && toolLog.every((e) => !/^https?:/.test(e.url)), toolLog.map((e) => `${e.outcome}:${e.url.slice(0, 30)}`).join(' | '));
      check('Registro: as consultas de internet da Fase 9 continuam as mesmas 4, sem nenhuma nova', log10.filter((e) => e.kind === 'http').length === logLengthStart && logLengthStart === 4, `${log10.filter((e) => e.kind === 'http').length} http`);
      const secrets = [wg.rows[0]?.id, wuUi.software[0] ?? wuUi.drivers[0]].filter(Boolean);
      const dataFiles = [];
      const collect = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, entry.name);
          if (entry.isDirectory()) collect(p);
          else dataFiles.push(p);
        }
      };
      collect(userData);
      const leaks = [];
      for (const file of dataFiles) {
        let buf;
        try {
          if (fs.statSync(file).size > 64 * 1024 * 1024) continue;
          buf = fs.readFileSync(file);
        } catch {
          continue; // arquivo em uso exclusivo pelo Chromium
        }
        for (const s of secrets) if (buf.includes(Buffer.from(s, 'utf8')) || buf.includes(Buffer.from(s, 'utf16le'))) leaks.push(`${path.basename(file)}:${s.slice(0, 20)}`);
      }
      check('Os resultados ficam só na memória: nenhum arquivo da pasta de dados do app contém o identificador do primeiro programa nem o título da primeira atualização', secrets.length > 0 && leaks.length === 0, `${dataFiles.length} arquivos lidos; ${leaks.join(', ') || 'nenhum achado'}`);

      // ── Desligar: botões bloqueados, canal recusa, resultados em memória continuam à vista ──
      await click('[data-testid=tools-disable]');
      await waitFor(`document.querySelector('[data-testid=tools-status]').textContent === 'Desligada'`, 'permissão desligada na página');
      await waitFor(`document.querySelector('[data-testid=check-winget]')?.disabled === true`, 'botão do winget bloqueado depois de desligar');
      const logBeforeOff = (await run(`window.mago.invoke('network:log').then((r) => r.data.length)`));
      const offChecks = await run(`Promise.all(['windows-update', 'winget'].map((id) => window.mago.invoke('updates:check', { id }).then((r) => (r.ok ? r.data.status : r.error.code))))`);
      const stillShown = await run(`({ table: !!document.querySelector('[data-testid=winget-table]') || document.querySelector('[data-testid=updates-winget]').dataset.status === 'none', wu: document.querySelector('[data-testid=check-windows-update]').disabled, wg: document.querySelector('[data-testid=check-winget]').disabled })`);
      check('Depois de desligar a permissão: os dois botões bloqueiam, o canal responde "consent-required", não há consulta nova e os resultados já lidos continuam na tela', JSON.stringify(offChecks) === JSON.stringify(['consent-required', 'consent-required']) && stillShown.wu && stillShown.wg && stillShown.table && (await run(`window.mago.invoke('network:log').then((r) => r.data.length)`)) === logBeforeOff, JSON.stringify(offChecks));

      // ── Validação dos canais ──
      const ipc10 = (channel, payload) => run(`window.mago.invoke(${JSON.stringify(channel)}, ${JSON.stringify(payload)}).then((r) => (r.ok ? 'aceitou' : r.error.code))`);
      check('IPC: verificação com identificador que não é "windows-update" nem "winget" (inclusive "msstore" e comando no lugar do identificador) é recusada', (await ipc10('updates:check', { id: 'msstore' })) === 'VALIDATION' && (await ipc10('updates:check', { id: 'winget --id x' })) === 'VALIDATION' && (await ipc10('updates:check', {})) === 'VALIDATION' && (await ipc10('updates:check', { id: 1 })) === 'VALIDATION');
      check('IPC: alterar a permissão sem nenhum campo, ou com valor que não é booleano, é recusado', (await ipc10('network:set', {})) === 'VALIDATION' && (await ipc10('network:set', { tools: 'sim' })) === 'VALIDATION' && (await ipc10('network:set', { tools: 1 })) === 'VALIDATION');

      check('Na página de Atualizações inteira: nenhum pedido pela sessão de rede do Mago e nenhum pedido da interface pela internet (quem se conectou foram o winget e o Windows Update)', officialRequests.length === mainSessionRequestsStart && rendererWebRequests.length === 0, `sessão ${officialRequests.length - mainSessionRequestsStart} novos; interface ${rendererWebRequests.length}`);
      // Deixa a permissão LIGADA e os resultados na memória: a saída da conta tem que esquecê-los (verificado depois do login)
      await run(`window.mago.invoke('network:set', { tools: true }).then((r) => r.ok)`);
      await go('#/app/diagnostico', '.page-header');
    }


    // ── Fase 11 (continuação): Home, botão ▶, ações novas, Cuidados, Configurações e "Atualizar tudo" ──
    // O roteiro NUNCA executa uma alteração de verdade no Windows de quem testa: o ▶ é exercitado em SIMULAÇÃO ("Só simular"), e o
    // "Atualizar tudo" roda contra um winget de TESTE (scripts/e2e-fake-winget.cs). O Mago, no fim, tem que ter deixado tudo como estava.
    {
      const psOut = (script, timeout = 60000) => {
        try {
          return execFileSync(path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        } catch {
          return null;
        }
      };
      // a Lixeira lida por FORA do Mago (Shell.Application, a mesma interface que o Windows documenta)
      const binItems = () => Number(psOut('@((New-Object -ComObject Shell.Application).NameSpace(10).Items()).Count'));
      const binBefore = binItems();
      const gameModeRaw = () => {
        const out = psOut(`$i = Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\GameBar' -Name AutoGameModeEnabled -ErrorAction SilentlyContinue; if ($null -eq $i) { 'ausente' } else { [string]$i.AutoGameModeEnabled }`);
        return out;
      };
      const gameModeBefore = gameModeRaw();
      // os seis serviços da lista fixa do Mago, lidos por FORA (somente leitura): a simulação não pode mudar nenhum
      const servicesRaw = () => psOut(`Get-CimInstance Win32_Service | Where-Object { $_.Name -in 'DiagTrack','Fax','XblAuthManager','XblGameSave','XboxNetApiSvc','XboxGipSvc' } | Sort-Object Name | ForEach-Object { $_.Name + ':' + $_.StartMode + ':' + $_.State }`);
      const servicesBefore = servicesRaw();
      const stateBefore11 = systemState();
      const automaticOf = async () => run(`window.mago.invoke('engine:plan').then((r) => (r.ok ? r.data.recommendations.filter((x) => x.category === 'automatic' && x.action).map((x) => x.ruleId) : []))`);
      const ipc11 = (channel, payload) => run(`window.mago.invoke(${JSON.stringify(channel)}, ${JSON.stringify(payload)}).then((r) => (r.ok ? 'aceitou' : r.error.code))`);
      const sameP11 = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

      // ── Home com a análise: o perfil, o ▶ de otimizar e tudo o que o Mago faz ──
      await run(`window.mago.invoke('prefs:set', { goal: 'gaming-fps', level: 'advanced', game: 'cs2' }).then((r) => r.ok)`);
      await go('#/app', '[data-testid=home-page]');
      await waitFor(`!!document.querySelector('[data-testid=home-cta]') && !/Carregando/.test(document.querySelector('[data-testid=home-cta]').textContent)`, 'Home carregada');
      await sleep(1200);
      const automatic11 = await automaticOf();
      const home = await run(`({
        title: document.querySelector('[data-testid=home-hero] h1').textContent,
        cta: document.querySelector('[data-testid=home-cta]').textContent,
        tiles: [...document.querySelectorAll('.home-tile')].map((t) => t.dataset.testid),
        chips: document.querySelector('.home-chips').textContent,
        groups: [...document.querySelectorAll('[data-testid=home-group]')].map((g) => g.dataset.group),
        features: [...document.querySelectorAll('[data-testid=home-feature]')].map((f) => f.dataset.feature),
        hrefs: [...new Set([...document.querySelectorAll('[data-testid=home-feature] a')].map((a) => new URL(a.href).hash))],
        plays: document.querySelectorAll('.home-page .btn-play').length,
        promises: document.querySelectorAll('[data-testid=home-promises] .home-steps li').length
      })`);
      check('Home: cumprimenta pelo nome, mostra o perfil (CS2, Avançada) e as 4 ações rápidas, cada uma com o seu ▶', /Ana Souza/.test(home.title) && /Counter-Strike 2/.test(home.chips) && /Avançada/.test(home.chips) && sameP11(home.tiles, ['home-tile-scan', 'home-tile-optimize', 'home-tile-upgrade', 'home-tile-guided']) && home.plays >= 6, JSON.stringify({ tiles: home.tiles, plays: home.plays }));
      check('Home: apresenta as funcionalidades em 4 grupos, 18 funcionalidades, e a seção "Como o Mago trabalha"', sameP11(home.groups, ['analisar', 'otimizar', 'manter', 'aprender']) && sameP11(home.features, ['scan', 'dashboard', 'monitoring', 'engine', 'apply', 'goal-level', 'report', 'system-updates', 'patch-notes', 'tutorials', 'care', 'advanced', 'input-lag', 'game-boost', 'video-tweaks', 'cleanup', 'clean-install', 'fps-score']) && home.promises === 4, home.features.join(','));
      check('Home: o botão principal reflete o plano (alterações automáticas recomendadas = as do plano) ou diz que não há nada a aplicar', automatic11.length > 0 ? new RegExp('Otimizar agora \\(' + automatic11.length + '\\)').test(home.cta) : /Nada a aplicar automaticamente/.test(home.cta), `${automatic11.length} automáticas: ${automatic11.join(', ')}`);
      await shot('p11-10-home');
      // cada atalho da Home leva a uma página que existe (rota desconhecida redireciona para a Home, e isso apareceria aqui)
      const brokenRoutes = [];
      for (const hash of home.hrefs) {
        await run(`location.hash = ${JSON.stringify(hash)}`);
        await sleep(450);
        if ((await run(`location.hash`)) !== hash) brokenRoutes.push(hash);
      }
      check('Home: todos os atalhos das funcionalidades abrem a página certa (nenhum cai de volta na Home)', brokenRoutes.length === 0 && home.hrefs.length >= 10, brokenRoutes.join(',') || `${home.hrefs.length} rotas`);

      // ── Aba Input lag (Etapa 2): só no perfil Jogos, com o texto honesto e os cinco ajustes ──
      await go('#/app/input-lag', '[data-testid=input-lag-page]');
      await waitFor(`!!document.querySelector('[data-testid=il-item]') || !!document.querySelector('[data-testid=il-not-gaming]')`, 'lista do Input lag', 60000);
      const IL_RULES = ['win.gamemode', 'input.mouse-acceleration', 'input.usb-selective-suspend', 'input.hags', 'input.fullscreen-optimizations'];
      const il = await run(`({
        items: [...document.querySelectorAll('[data-testid=il-item]')].map((i) => i.dataset.rule),
        states: [...document.querySelectorAll('[data-testid=il-item]')].map((i) => i.dataset.state),
        honesty: document.querySelector('[data-testid=il-honesty]')?.textContent ?? '',
        nav: [...document.querySelectorAll('.sidebar .nav-link')].some((a) => new URL(a.href).hash === '#/app/input-lag'),
        plays: [...document.querySelectorAll('[data-testid=il-play]')].map((b) => b.dataset.rule),
        tutorials: document.querySelectorAll('[data-testid=il-tutorial]').length
      })`);
      check('Input lag (perfil Jogos): aparece no menu, mostra os 5 ajustes na ordem e o texto honesto (o ganho depende da máquina; o Mago não mede latência de entrada)', il.nav && JSON.stringify(il.items) === JSON.stringify(IL_RULES) && /não mede latência de entrada/.test(il.honesty) && /depende do seu computador/.test(il.honesty), il.states.join(','));
      check('Input lag: HAGS e tela cheia só orientam (passo a passo, sem ▶ de execução) e cada ▶ vai só para um ajuste automático', il.tutorials >= 2 && il.plays.every((r) => ['input.mouse-acceleration', 'input.usb-selective-suspend'].includes(r)), il.plays.join(',') || 'nenhum ▶ (mouse e USB já estão desligados neste PC)');
      await shot('p12-01-input-lag');
      // perfil Trabalho: o item some do menu e a página explica (sai da página antes: a mesma rota não remonta)
      await go('#/app', '[data-testid=home-page]');
      await run(`window.mago.invoke('prefs:set', { goal: 'work', level: 'advanced', game: 'cs2' }).then((r) => r.ok)`);
      await go('#/app/input-lag', '[data-testid=input-lag-page]');
      await waitFor(`!!document.querySelector('[data-testid=il-not-gaming]')`, 'aviso do Input lag fora do perfil Jogos', 30000);
      check('Input lag: no perfil Trabalho o menu não mostra a aba e a página diz que ela é do perfil Jogos', !(await run(`[...document.querySelectorAll('.sidebar .nav-link')].some((a) => new URL(a.href).hash === '#/app/input-lag')`)) && (await run(`document.querySelectorAll('[data-testid=il-item]').length`)) === 0);
      await run(`window.mago.invoke('prefs:set', { goal: 'gaming-fps', level: 'advanced', game: 'cs2' }).then((r) => r.ok)`);
      await go('#/app', '[data-testid=home-page]');

      // ── A logo da barra lateral leva à Home ──
      await go('#/app/configuracoes', '[data-testid=game-setting]');
      const logo = await run(`({ href: new URL(document.querySelector('[data-testid=logo-home]').href).hash, title: document.querySelector('[data-testid=logo-home]').title, name: document.querySelector('[data-testid=logo-home]').getAttribute('aria-label') })`);
      await click('[data-testid=logo-home]');
      await waitFor(exists('[data-testid=home-page]'), 'Home pela logo');
      check('Clicar na logo (canto esquerdo) leva à Home, de qualquer página', logo.href === '#/app' && (await run(`location.hash`)) === '#/app' && /Home/.test(logo.title) && /Home/.test(logo.name), JSON.stringify(logo));
      check('o item "Home" do menu fica marcado na Home, e "Painel" é outra página (#/app/painel)', (await run(`document.querySelector('[data-testid=nav-home]').classList.contains('active') && [...document.querySelectorAll('.sidebar .nav-link')].some((a) => new URL(a.href).hash === '#/app/painel' && a.textContent === 'Painel')`)) === true);

      // ── O ▶ de "Otimizar agora": a janela lê o Windows, mostra o que vai mudar e só a SIMULAÇÃO é executada aqui ──
      check('Lixeira: o que o Mago leu na análise bate com a Lixeira lida por fora (Shell.Application)', await (async () => {
        const planBin = await run(`window.mago.invoke('scan:latest').then((r) => (r.ok && r.data ? r.data.storage.temp.recycleBinItems.value : null))`);
        return planBin === binBefore;
      })(), `por fora: ${binBefore}`);
      if (automatic11.length > 0) {
        await click('[data-testid=home-play-optimize]');
        await waitFor(`document.querySelector('[data-testid=play-dialog]')?.open === true && !!document.querySelector('[data-testid=play-items]')`, 'janela do ▶', 90000);
        const dlg = await run(`({
          items: [...document.querySelectorAll('[data-testid=play-item]')].map((i) => ({ rule: i.dataset.rule, applicable: i.dataset.applicable })),
          goDisabled: document.querySelector('[data-testid=play-go]')?.disabled ?? null,
          irreversible: document.querySelectorAll('[data-testid=play-confirm-irreversible]').length,
          text: document.querySelector('[data-testid=play-dialog]').textContent
        })`);
        check('▶ da Home: a janela mostra exatamente as alterações automáticas do plano, lidas do Windows agora, cada uma com o que vai mudar', sameP11(dlg.items.map((i) => i.rule), automatic11) && /Lido do Windows agora/.test(dlg.text) && /Vai mudar|Não será aplicada/.test(dlg.text), dlg.items.map((i) => i.rule + ':' + i.applicable).join(' '));
        if (dlg.irreversible > 0) check('▶ da Home: com uma alteração irreversível, o botão de executar fica TRAVADO até a confirmação específica', dlg.goDisabled === true, `irreversíveis: ${dlg.irreversible}`);
        const svcDlg = await run(`({
          xbox: !!document.querySelector('[data-testid=play-item][data-rule="services.xbox"]'),
          cautions: [...document.querySelectorAll('[data-testid=play-confirm-caution]')].map((c) => ({ rule: c.dataset.rule, checked: c.checked, text: c.parentElement.textContent })),
          restore: { checked: document.querySelector('[data-testid=play-restore]')?.checked ?? null, disabled: document.querySelector('[data-testid=play-restore]')?.disabled ?? null }
        })`);
        if (svcDlg.xbox) {
          check('▶ da Home (Etapa 1): as alterações de serviços do Xbox pedem a confirmação "não uso o app Xbox", desmarcada, e travam o botão até marcá-la', svcDlg.cautions.length === 1 && svcDlg.cautions[0].rule === 'services.xbox' && svcDlg.cautions[0].checked === false && /não uso o app Xbox/.test(svcDlg.cautions[0].text) && dlg.goDisabled === true, JSON.stringify(svcDlg.cautions));
          check('▶ da Home (Etapa 1): para serviços o ponto de restauração fica marcado e BLOQUEADO (obrigatório)', svcDlg.restore.checked === true && svcDlg.restore.disabled === true, JSON.stringify(svcDlg.restore));
        } else {
          check('▶ da Home (Etapa 1): sem serviços ativos para desativar neste computador, a janela não pede a confirmação do Xbox', svcDlg.cautions.length === 0, JSON.stringify(svcDlg.cautions));
        }
        await shot('p11-11-play-dialogo');
        // simulação: nada é alterado
        await click('[data-testid=play-dry]');
        await waitFor(`document.querySelectorAll('[data-testid=play-confirm-irreversible]').length === 0 && !document.querySelector('[data-testid=play-go]').disabled`, 'simulação libera o botão');
        check('▶ da Home: "Só simular" não exige a confirmação de apagar e libera o botão', /Simular \(/.test(await run(`document.querySelector('[data-testid=play-go]').textContent`)));
        await click('[data-testid=play-go]');
        await waitFor(`!!document.querySelector('[data-testid=play-run] [data-run-status]') && document.querySelector('[data-testid=play-run] [data-run-status]').dataset.runStatus !== 'running'`, 'simulação terminou', 120000);
        const sim = await run(`({ status: document.querySelector('[data-testid=play-run] [data-run-status]').dataset.runStatus, text: document.querySelector('[data-testid=play-run]').textContent, changes: [...document.querySelectorAll('[data-testid=play-run] .run-change')].map((c) => c.dataset.status) })`);
        check('▶ da Home: a simulação termina, diz "nada foi alterado" e cada alteração aparece como simulada (ou pulada, se já não faz sentido)', /Simulação: nada foi alterado/.test(sim.text) && sim.changes.length > 0 && sim.changes.every((s) => s === 'simulated' || s === 'skipped'), sim.changes.join(','));
        await shot('p11-12-play-simulacao');
        const stateAfterSim = systemState();
        check('depois da simulação o Windows está IGUAL (TRIM, plano de energia, limite do processador, Lixeira e Modo de Jogo lidos por fora)', JSON.stringify(stateAfterSim) === JSON.stringify(stateBefore11) && binItems() === binBefore && gameModeRaw() === gameModeBefore, JSON.stringify(stateAfterSim));
        check('depois da simulação os seis serviços da lista fixa estão IGUAIS (início e estado, lidos por fora)', servicesRaw() === servicesBefore, servicesBefore?.replace(/\r?\n/g, ' | '));
        await click('[data-testid=play-close]');
        await waitFor(`!document.querySelector('[data-testid=play-dialog]')`, 'janela do ▶ fechada');
        const histDry = await run(`window.mago.invoke('history:list').then((r) => (r.ok ? r.data[0] : null))`);
        check('a simulação do ▶ entra no histórico como simulação (dryRun), e a janela fecha sem deixar execução pendurada', histDry?.dryRun === true && (await run(`window.mago.invoke('exec:status').then((r) => r.data)`)) === null, JSON.stringify(histDry?.counts));
      }

      // ── ▶ nas Recomendações ──
      await go('#/app/recomendacoes', '.summary-row');
      await waitFor(`document.querySelectorAll('.rec').length > 0`, 'recomendações');
      const recs11 = await run(`({
        plays: [...document.querySelectorAll('[data-testid=rec-play]')].map((b) => b.dataset.rule),
        automatic: [...document.querySelectorAll('.rec[data-category=automatic]')].map((c) => c.dataset.rule),
        all: !!document.querySelector('[data-testid=rec-play-all]'),
        settings: [...document.querySelectorAll('[data-testid=rec-open-settings]')].map((b) => b.dataset.rule),
        intro: document.querySelector('.cat-intro')?.textContent ?? '',
        info: document.querySelector('.alert-info')?.textContent ?? ''
      })`);
      check('Recomendações: cada recomendação automática tem o seu ▶, e há um ▶ para executar todas', sameP11(recs11.plays, recs11.automatic) && recs11.all === (recs11.automatic.length > 0) && /Nada é alterado até você apertar um ▶/.test(recs11.info), `${recs11.automatic.join(',')}`);
      if (recs11.plays.length > 0) {
        await run(`document.querySelector('[data-testid=rec-play]').click()`);
        await waitFor(`document.querySelector('[data-testid=play-dialog]')?.open === true && !!document.querySelector('[data-testid=play-items]')`, 'janela do ▶ de uma recomendação', 90000);
        const one = await run(`[...document.querySelectorAll('[data-testid=play-item]')].map((i) => i.dataset.rule)`);
        check('▶ de uma recomendação: a janela traz SÓ aquela alteração', one.length === 1 && one[0] === recs11.plays[0], one.join(','));
        await click('[data-testid=play-cancel]');
        await waitFor(`!document.querySelector('[data-testid=play-dialog]')`, 'janela fechada');
        check('cancelar a janela do ▶ não executa nada (Windows igual, histórico sem execução nova)', JSON.stringify(systemState()) === JSON.stringify(stateBefore11) && binItems() === binBefore);
      }
      await shot('p11-13-recomendacoes-play');
      // ▶ "Abrir no Windows" nas manuais com página documentada: o endereço sai da lista fixa do Mago
      const linksBefore = openedLinks.length;
      if (recs11.settings.length > 0) {
        const rule = recs11.settings[0];
        await run(`document.querySelector('[data-testid=rec-open-settings][data-rule=${JSON.stringify(rule)}]').click()`);
        await sleep(400);
        const expected = { 'startup.review': 'ms-settings:startupapps', 'storage.low-space': 'ms-settings:storagesense', 'win.eol': 'ms-settings:windowsupdate', 'sec.firewall-off': 'ms-settings:windowsdefender', 'sec.antivirus': 'ms-settings:windowsdefender' }[rule];
        check('▶ "Abrir no Windows" de uma recomendação manual abre a página das Configurações da lista fixa do Mago (o roteiro captura o pedido)', openedLinks.length === linksBefore + 1 && openedLinks.at(-1) === expected, `${rule} → ${openedLinks.at(-1)}`);
      } else {
        check('Recomendações manuais com página das Configurações: este computador não tem nenhuma agora (nada a abrir)', true);
      }

      // ── ▶ na Execução ──
      await go('#/app/execucao', '.exec-item, [data-testid=exec-empty]');
      await sleep(1500);
      const exec11 = await run(`({ one: [...document.querySelectorAll('[data-testid=exec-play-one]')].map((b) => b.dataset.rule), applicable: [...document.querySelectorAll('.exec-item[data-applicable=true]')].map((c) => c.dataset.rule), all: !!document.querySelector('[data-testid=exec-play-all]') })`);
      check('Execução: cada alteração aplicável tem o ▶ "Executar só esta", e há o ▶ de todas as aplicáveis', sameP11(exec11.one, exec11.applicable) && exec11.all === (exec11.applicable.length > 0), exec11.applicable.join(','));

      // ── Ajustes guiados e tutoriais com a página do Windows ──
      await go('#/app', '[data-testid=home-page]');
      for (const [page, uri] of [['game-mode', 'ms-settings:gaming-gamemode'], ['startup-apps', 'ms-settings:startupapps'], ['storage', 'ms-settings:storagesense'], ['graphics', 'ms-settings:display-advancedgraphics']]) {
        const before = openedLinks.length;
        await click(`[data-testid=home-open-${page}]`);
        await sleep(350);
        check(`Home, ajuste guiado "${page}": abre ${uri} (o roteiro captura o pedido)`, openedLinks.length === before + 1 && openedLinks.at(-1) === uri, String(openedLinks.at(-1)));
      }
      await go('#/app/tutoriais/windows.game-mode', '.page[data-tutorial="windows.game-mode"]');
      const beforeTut = openedLinks.length;
      await click('[data-testid=tut-open-settings-play]');
      await sleep(350);
      check('Tutorial do Modo de Jogo: o ▶ "Abrir no Windows" abre ms-settings:gaming-gamemode', openedLinks.length === beforeTut + 1 && openedLinks.at(-1) === 'ms-settings:gaming-gamemode', String(openedLinks.at(-1)));
      await go('#/app/tutoriais/bios.memory-profile', '.page[data-tutorial="bios.memory-profile"]');
      check('Tutorial de BIOS: não há ▶ de abrir o Windows (a BIOS não tem página nas Configurações; nada é inventado)', await run(`!document.querySelector('[data-testid=tut-open-settings]')`));
      check('IPC: "app:open-settings" recusa endereço no lugar do id, id desconhecido e pedido sem sessão válida', (await ipc11('app:open-settings', { page: 'ms-settings:privacy' })) === 'VALIDATION' && (await ipc11('app:open-settings', { page: 'evil' })) === 'VALIDATION' && (await ipc11('app:open-settings', {})) === 'VALIDATION' && openedLinks.length === beforeTut + 1);

      // ── Cuidados com o PC ──
      await go('#/app/cuidados', '[data-testid=care-page]');
      await waitFor(exists('[data-testid=care-panel]'), 'categoria dos cuidados');
      const careCounts = {};
      for (const id of ['practices', 'caution', 'low-impact']) {
        await click(`[data-testid=care-tab-${id}]`);
        await waitFor(`document.querySelector('[data-testid=care-panel]').dataset.category === ${JSON.stringify(id)}`, 'aba ' + id);
        careCounts[id] = await run(`({ items: document.querySelectorAll('[data-testid=care-item]').length, origin: [...document.querySelectorAll('[data-testid=care-item]')].filter((a) => a.querySelector('[data-testid=care-source]') || /Sem página oficial/.test(a.textContent)).length, brands: /\\b(CCleaner|Razer Cortex|Wise|IObit|Driver Booster|Advanced SystemCare|BleachBit)\\b/i.test(document.querySelector('[data-testid=care-panel]').textContent) })`);
        await shot('p11-14-cuidados-' + id);
      }
      check('Cuidados: 3 categorias com 8, 6 e 4 itens, cada um com a fonte oficial ou dito como orientação geral do Mago', careCounts.practices.items === 8 && careCounts.caution.items === 6 && careCounts['low-impact'].items === 4 && Object.values(careCounts).every((c) => c.origin === c.items), JSON.stringify(careCounts));
      check('Cuidados: nenhum programa de terceiros é citado pelo nome, e o rodapé diz que o benefício depende da configuração', Object.values(careCounts).every((c) => !c.brands) && /depende da configuração/.test(await run(`document.querySelector('[data-testid=care-footer]').textContent`)));
      const linksBeforeCare = openedLinks.length;
      await run(`document.querySelector('[data-testid=care-source] a').click()`);
      await sleep(350);
      check('Cuidados: a fonte oficial de um item abre uma página do catálogo oficial (Microsoft, NVIDIA, AMD ou Intel)', openedLinks.length === linksBeforeCare + 1 && /^https:\/\/([a-z0-9-]+\.)*(microsoft|nvidia|amd|intel)\.com\//.test(String(openedLinks.at(-1))), String(openedLinks.at(-1)).slice(0, 60));

      // ── Configurações: o jogo, a sessão mantida e a apresentação ──
      await go('#/app/configuracoes', '[data-testid=game-setting]');
      await waitFor(`document.querySelector('[data-testid=remember-section]').dataset.active !== 'loading'`, 'sessão mantida consultada');
      check('Configurações: a sessão ainda não está mantida (ninguém marcou "Manter-me conectado")', (await run(`document.querySelector('[data-testid=remember-section]').dataset.active`)) === 'false');
      await waitFor(`!document.querySelector('[data-testid=game-setting] fieldset').disabled`, 'jogos habilitados');
      check('Configurações: mostra o jogo atual (Counter-Strike 2) e os 7 jogos para escolher', /Counter-Strike 2/.test(await run(`document.querySelector('[data-testid=game-current]').textContent`)) && (await run(`document.querySelectorAll('input[name=settings-game]').length`)) === 7);
      await click('input[name=settings-game][value=single-player]');
      await waitFor(`window.mago.invoke('prefs:get').then((r) => r.ok && r.data.game === 'single-player' && r.data.goal === 'gaming-fps')`, 'jogo de história salvo');
      check('Configurações: trocar para jogos de história salva na hora e atualiza o texto, sem refazer a configuração inicial', /história/.test(await run(`document.querySelector('[data-testid=game-current]').textContent`)) && (await run(`location.hash`)) === '#/app/configuracoes');
      const storyPlan = await run(`window.mago.invoke('engine:plan').then((r) => (r.ok ? { game: r.data.profile.game?.id ?? null, recs: r.data.recommendations.map((x) => x.ruleId), na: r.data.notApplicable.map((x) => x.ruleId + ': ' + x.reason) } : r.error.code))`);
      check('Jogos de história: as recomendações já mudaram (o Reflex, de latência competitiva, sai e o motivo é dito)', storyPlan.game === 'single-player' && !storyPlan.recs.includes('gpu.reflex') && (!hasNvidia || storyPlan.na.some((n) => /^gpu\.reflex: .*história/.test(n))), JSON.stringify({ game: storyPlan.game, reflex: storyPlan.recs.includes('gpu.reflex') }));
      await click('input[name=settings-game][value=valorant]');
      await waitFor(`window.mago.invoke('prefs:get').then((r) => r.ok && r.data.game === 'valorant')`, 'VALORANT salvo');
      const compPlan = await run(`window.mago.invoke('engine:plan').then((r) => (r.ok ? { game: r.data.profile.game?.id ?? null, recs: r.data.recommendations.map((x) => x.ruleId) } : r.error.code))`);
      check('VALORANT (competitivo): o Reflex volta às recomendações quando há GPU NVIDIA, e o jogo escolhido fica salvo', compPlan.game === 'valorant' && compPlan.recs.includes('gpu.reflex') === hasNvidia, JSON.stringify({ game: compPlan.game, reflex: compPlan.recs.includes('gpu.reflex'), hasNvidia }));
      await shot('p11-15-configuracoes-jogo');
      await click('[data-testid=replay-onboarding]');
      await waitFor(exists('[data-testid=onboarding]'), 'apresentação revista');
      check('Configurações: "Ver a apresentação de novo" abre os 6 passos (sem a escolha do jogo) e não mexe em nada salvo', /Apresentação · etapa 1 de 6/.test(await run(`document.querySelector('[data-testid=onb-count]').textContent`)));
      await click('[data-testid=onb-skip]');
      await waitFor(exists('.sidebar'), 'volta ao app');
      check('fechar a apresentação revista volta ao app, e a apresentação continua marcada como concluída (pulada)', (await run(`window.mago.invoke('onboarding:get').then((r) => r.data.done && r.data.skipped)`)) === true && (await run(`window.mago.invoke('prefs:get').then((r) => r.data.game)`)) === 'valorant');
    }

    // ── Fase 11: "Atualizar tudo", conferido com um winget de TESTE (nenhum programa do usuário é atualizado) ──
    // O winget de teste (scripts/e2e-fake-winget.cs) é compilado aqui, numa pasta temporária, e o LOCALAPPDATA do teste aponta para ela só
    // durante este bloco. O Mago roda o processo DE VERDADE (a mesma classe que roda o winget real); o que muda é o programa chamado.
    {
      const csc = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
      const fakeRoot = fs.mkdtempSync(path.join(path.dirname(userData), 'mago-e2e-winget-'));
      const fakeDir = path.join(fakeRoot, 'Microsoft', 'WindowsApps');
      fs.mkdirSync(fakeDir, { recursive: true });
      const fakeExe = path.join(fakeDir, 'winget.exe');
      const callsFile = path.join(fakeDir, 'calls.log');
      const stateFile = path.join(fakeDir, 'state.txt');
      let compiled = false;
      try {
        execFileSync(csc, ['/nologo', '/optimize+', '/out:' + fakeExe, '/target:exe', path.join(__dirname, 'e2e-fake-winget.cs')], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        compiled = fs.existsSync(fakeExe);
      } catch (error) {
        console.log('AVISO  não foi possível compilar o winget de teste: ' + String(error.stderr ?? error.message).slice(0, 200));
      }
      check('(preparo) o winget de teste foi compilado (o C# do .NET Framework do Windows faz isso)', compiled, fakeExe.slice(-40));
      const realLocalAppData = process.env.LOCALAPPDATA;
      const calls = () => (fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8').split('\n').filter(Boolean) : []);
      const installed = () => (fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8').split('\n').filter(Boolean) : []);
      const sameU = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
      const ipcU = (channel, payload) => run(`window.mago.invoke(${JSON.stringify(channel)}, ${JSON.stringify(payload)}).then((r) => (r.ok ? 'aceitou' : r.error.code))`);
      if (compiled) {
        try {
          // 1) sem o winget no computador: a tela explica e não executa nada
          const emptyRoot = fs.mkdtempSync(path.join(path.dirname(userData), 'mago-e2e-semwinget-'));
          process.env.LOCALAPPDATA = emptyRoot;
          await go('#/app/atualizacoes', '[data-testid=updates-winget]');
          await waitFor(`!!document.querySelector('[data-testid=upgrade-all]')`, 'botão Atualizar tudo');
          const noWinget = await run(`({ disabled: document.querySelector('[data-testid=upgrade-all]').disabled, panel: document.querySelector('[data-testid=upgrade-panel]').textContent, pill: document.querySelector('[data-testid=updates-winget] header .pill')?.textContent ?? '' })`);
          const preview0 = await run(`window.mago.invoke('updates:upgrade-preview').then((r) => (r.ok ? r.data : r.error))`);
          check('Atualizar tudo SEM winget no computador: o botão fica bloqueado com o motivo, e a pré-visualização explica como obter o winget pela documentação oficial (e não executa nada)', noWinget.disabled === true && /winget não foi encontrado/.test(noWinget.panel) && /winget não encontrado/.test(noWinget.pill) && /winget não foi encontrado/.test(preview0.unavailableReason ?? '') && /learn\.microsoft\.com/.test((preview0.notes ?? []).join(' ')) && calls().length === 0, preview0.unavailableReason ?? '');
          fs.rmSync(emptyRoot, { recursive: true, force: true });

          // 2) com o winget de teste: lista, confirmação, execução e conferência
          process.env.LOCALAPPDATA = fakeRoot;
          // a página lê "winget encontrado?" ao abrir: sair e voltar (mesmo hash não recarrega nada)
          await go('#/app/configuracoes', '[data-testid=remember-section]');
          await go('#/app/atualizacoes', '[data-testid=updates-winget]');
          await waitFor(`!!document.querySelector('[data-testid=upgrade-all]') && !document.querySelector('[data-testid=upgrade-all]').disabled`, 'botão Atualizar tudo liberado');
          check('Atualizar tudo: com a permissão ligada e o winget encontrado, o botão ▶ está liberado e o texto diz que só roda depois da confirmação', /só roda "winget upgrade --all" depois que você confirmar/.test(await run(`document.querySelector('[data-testid=upgrade-panel]').textContent`)));
          const callsBefore = calls().length;
          await click('[data-testid=upgrade-all]');
          await waitFor(`document.querySelector('[data-testid=upgrade-confirm]')?.open === true`, 'janela de confirmação');
          const conf = await run(`({ title: document.querySelector('#upgrade-title').textContent, ids: [...document.querySelectorAll('[data-testid=upgrade-confirm-list] li')].map((li) => li.dataset.id), command: document.querySelector('[data-testid=upgrade-command]').textContent, accept: document.querySelector('[data-testid=upgrade-accept]').checked, go: document.querySelector('[data-testid=upgrade-go]').textContent, warnings: document.querySelector('[data-testid=upgrade-warnings]').textContent })`);
          check('Atualizar tudo, confirmação: lista os 4 programas lidos AGORA, mostra o comando exato sem aceitar contratos, com a caixa dos contratos DESMARCADA e os avisos', sameU(conf.ids, ['Fake.Alpha', 'Fake.Beta', 'Fake.Gamma', 'Fake.Delta']) && conf.command === 'winget upgrade --all --source winget --disable-interactivity' && conf.accept === false && /Atualizar agora \(4\)/.test(conf.go) && /Não feche o Mago/.test(conf.warnings) && /administrador/.test(conf.warnings), conf.command);
          check('Atualizar tudo: até a confirmação o winget só foi chamado para LISTAR (nenhuma chamada com --all, nenhum programa atualizado)', calls().slice(callsBefore).every((c) => !c.includes('--all')) && installed().length === 0, calls().slice(callsBefore).join(' | '));
          await shot('p11-20-atualizar-tudo-confirmacao');
          await click('[data-testid=upgrade-accept]');
          check('marcar a caixa dos contratos acrescenta --accept-package-agreements ao comando mostrado', (await run(`document.querySelector('[data-testid=upgrade-command]').textContent`)).endsWith('--accept-package-agreements'));
          await click('[data-testid=upgrade-accept]');
          await click('[data-testid=upgrade-back]');
          await waitFor(`!document.querySelector('[data-testid=upgrade-confirm]').open`, 'janela fechada');
          check('"Voltar" fecha a janela sem rodar nada', !calls().some((c) => c.includes('--all')) && installed().length === 0);

          // execução 1: SEM aceitar os contratos
          await click('[data-testid=upgrade-all]');
          await waitFor(`document.querySelector('[data-testid=upgrade-confirm]')?.open === true`, 'janela de confirmação (execução)');
          await click('[data-testid=upgrade-go]');
          const seen = { activities: new Set(), statuses: new Set(), navBusy: false, btnDisabled: false, counts: new Set(), checking: false };
          let busyProbe = null;
          let logoutText = null;
          const t0 = Date.now();
          let finalStatus = null;
          while (Date.now() - t0 < 90000) {
            const snap = await run(`({ status: document.querySelector('[data-testid=upgrade-run]')?.dataset.status ?? null, activity: document.querySelector('[data-testid=upgrade-activity]')?.textContent ?? null, count: document.querySelector('[data-testid=upgrade-count]')?.textContent ?? null, nav: !!document.querySelector('[data-testid=nav-upgrading]'), btn: document.querySelector('[data-testid=upgrade-all]')?.disabled ?? null, pkgs: [...document.querySelectorAll('[data-testid=upgrade-pkg]')].map((p) => p.dataset.id + ':' + p.dataset.status) })`);
            if (snap.status === 'running') {
              if (snap.activity) seen.activities.add(snap.activity.replace(/[0-9.,]+ [KMG]B/g, 'N MB'));
              for (const p of snap.pkgs) seen.statuses.add(p.split(':')[1]);
              seen.navBusy ||= snap.nav;
              seen.btnDisabled ||= snap.btn === true;
              if (snap.count) seen.counts.add(snap.count);
              if (busyProbe === null) {
                busyProbe = await run(`Promise.all([window.mago.invoke('updates:upgrade-start', { previewId: '7c1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6', acceptPackageAgreements: false }), window.mago.invoke('updates:check', { id: 'winget' }), window.mago.invoke('scan:start'), window.mago.invoke('exec:start', { items: [{ recommendationId: 'storage.temp-cleanup', confirmIrreversible: false }], restorePoint: false, dryRun: true })]).then((r) => r.map((x) => (x.ok ? 'aceitou' : x.error.code)).join(','))`);
                await click('[data-testid=logout]');
                await waitFor(exists('[data-testid=logout-error]'), 'recusa de sair');
                logoutText = await run(`document.querySelector('[data-testid=logout-error]').textContent`);
                await shot('p11-21-atualizar-tudo-andamento');
              }
            } else if (snap.status === 'finished' || snap.status === 'error') {
              finalStatus = snap.status;
              break;
            }
            await sleep(120);
          }
          check('Atualizar tudo, andamento: mostra o programa atual e o que o winget faz (baixando, instalando), "N de 4 processados", o botão desabilitado e o aviso no menu em qualquer página', [...seen.activities].some((a) => /Baixando|Instalando|Processando/.test(a)) && seen.btnDisabled && seen.navBusy && [...seen.counts].some((c) => /de 4 processados/.test(c)), [...seen.activities].slice(0, 3).join(' / '));
          check('Atualizar tudo: durante a execução o resultado de cada programa é só provisório ("processado, a conferir"), nunca "atualizado" antes da conferência', seen.statuses.has('running') && seen.statuses.has('checking') && !seen.statuses.has('updated'), [...seen.statuses].join(','));
          check('Atualizar tudo: uma segunda atualização, nova verificação, análise e otimização são recusadas (BUSY) enquanto roda; sair da conta é recusado com a explicação e a sessão continua', busyProbe === 'BUSY,BUSY,BUSY,BUSY' && /atualização de programas em andamento/.test(logoutText ?? '') && (await run(`window.mago.invoke('auth:session').then((r) => r.data !== null)`)) === true, `${busyProbe} | ${logoutText}`);
          check('Atualizar tudo terminou ("finished") sem erro geral', finalStatus === 'finished', String(finalStatus));
          let logoutNoticeGone = true;
          try {
            await waitFor(`!document.querySelector('[data-testid=logout-error]')`, 'aviso de sair some', 5000);
          } catch {
            logoutNoticeGone = false;
          }
          check('o aviso "espere terminar para sair da conta" some do menu quando a atualização termina (não fica falso até a próxima tentativa)', logoutNoticeGone);
          const res = await run(`({ summary: document.querySelector('[data-testid=upgrade-summary]')?.textContent ?? '', pkgs: Object.fromEntries([...document.querySelectorAll('[data-testid=upgrade-pkg]')].map((p) => [p.dataset.id, { status: p.dataset.status, text: p.textContent }])), verified: !!document.querySelector('[data-testid=upgrade-verified]'), ran: document.querySelector('[data-testid=upgrade-ran-command]')?.textContent ?? '', log: document.querySelector('[data-testid=upgrade-log] pre')?.textContent ?? '', logged: document.querySelector('[data-testid=upgrade-log] summary')?.textContent ?? '' })`);
          await shot('p11-22-atualizar-tudo-resultado');
          check('Atualizar tudo, resultado 1 (sem aceitar contratos): Alpha e Beta atualizados; Gamma falhou com o código 1603; Delta falhou por contrato não aceito; "2 atualizados · 2 falharam · 0 ignorados"', res.pkgs['Fake.Alpha']?.status === 'updated' && res.pkgs['Fake.Beta']?.status === 'updated' && res.pkgs['Fake.Gamma']?.status === 'failed' && /código 1603/.test(res.pkgs['Fake.Gamma']?.text ?? '') && res.pkgs['Fake.Delta']?.status === 'failed' && /contrato de licença/.test(res.pkgs['Fake.Delta']?.text ?? '') && /2 atualizados · 2 falharam · 0 ignorados/.test(res.summary), res.summary);
          check('Atualizar tudo: o resultado foi CONFERIDO por uma nova listagem do winget (e a tela diz isso)', res.verified === true);
          const allCalls = calls();
          const allRuns = allCalls.filter((c) => c.includes('--all'));
          check('Conferência por fora: o winget de teste recebeu UM comando de atualizar, exatamente "upgrade --all --source winget --disable-interactivity" (sem aceitar contratos e sem nenhuma opção perigosa)', allRuns.length === 1 && allRuns[0] === 'upgrade --all --source winget --disable-interactivity' && !/--force|--uninstall|--include-unknown|--silent|--accept-source|--ignore-security/.test(allRuns[0]), allRuns.join(' | '));
          check('Conferência por fora: o que o winget de teste registrou como instalado (Alpha e Beta) é exatamente o que a tela mostra como atualizado', sameU(installed(), ['Fake.Alpha', 'Fake.Beta']), installed().join(','));
          check('Atualizar tudo: a saída do winget fica guardada sem barras de progresso e o comando executado aparece na tela', /Successfully installed/.test(res.log) && !/[█▒░]/.test(res.log) && res.ran === 'winget upgrade --all --source winget --disable-interactivity' && /linhas/.test(res.logged));
          const ov = await run(`window.mago.invoke('updates:overview').then((r) => r.data.checks.winget.winget.map((w) => w.id))`);
          check('depois da execução, a lista de programas com atualização na tela de verificação é a NOVA (só sobraram Gamma e Delta)', sameU(ov, ['Fake.Gamma', 'Fake.Delta']), ov.join(','));
          const netTools = await run(`window.mago.invoke('network:log').then((r) => r.data.filter((e) => e.kind === 'tool').map((e) => e.url))`);
          check('o registro de consultas guarda o comando do "Atualizar tudo" (e só o comando)', netTools.filter((u) => u === 'winget upgrade --all --source winget --disable-interactivity').length === 1);

          // execução 2: ACEITANDO os contratos; Delta passa e Gamma falha de novo
          await click('[data-testid=upgrade-all]');
          await waitFor(`document.querySelector('[data-testid=upgrade-confirm]')?.open === true`, 'janela de confirmação (2ª execução)');
          const ids2 = await run(`[...document.querySelectorAll('[data-testid=upgrade-confirm-list] li')].map((li) => li.dataset.id)`);
          check('2ª confirmação: a lista é a de AGORA (só Gamma e Delta)', sameU(ids2, ['Fake.Gamma', 'Fake.Delta']), ids2.join(','));
          await click('[data-testid=upgrade-accept]');
          await click('[data-testid=upgrade-go]');
          await waitFor(`document.querySelector('[data-testid=upgrade-run]')?.dataset.status === 'finished'`, '2ª atualização terminou', 90000);
          const res2 = await run(`({ summary: document.querySelector('[data-testid=upgrade-summary]').textContent, pkgs: Object.fromEntries([...document.querySelectorAll('[data-testid=upgrade-pkg]')].map((p) => [p.dataset.id, p.dataset.status])), ran: document.querySelector('[data-testid=upgrade-ran-command]').textContent, agreements: document.querySelector('[data-testid=upgrade-ran-command]').parentElement.textContent })`);
          const runs2 = calls().filter((c) => c.includes('--all'));
          check('Atualizar tudo aceitando os contratos: Delta passa a ser atualizado, Gamma falha de novo; o comando leva --accept-package-agreements e a tela diz que você aceitou', res2.pkgs['Fake.Delta'] === 'updated' && res2.pkgs['Fake.Gamma'] === 'failed' && /1 atualizado · 1 falhou · 0 ignorados/.test(res2.summary) && res2.ran.endsWith('--accept-package-agreements') && /contratos de licença aceitos por você/.test(res2.agreements) && runs2.length === 2 && runs2[1].endsWith('--accept-package-agreements') && sameU(installed(), ['Fake.Alpha', 'Fake.Beta', 'Fake.Delta']), res2.summary);
          const lastRun = await run(`window.mago.invoke('updates:upgrade-status').then((r) => (r.ok && r.data ? { status: r.data.status, verified: r.data.verified, summary: r.data.summary, agreed: r.data.acceptedAgreements } : null))`);
          check('o resultado da última operação fica guardado na conta (updates:upgrade-status)', lastRun?.status === 'finished' && lastRun.verified === true && lastRun.agreed === true && lastRun.summary?.updated === 1, JSON.stringify(lastRun));
          check('IPC: pedido de atualização com identificador falso, campo faltando ou argumentos extras é recusado ou ignorado, e nada roda', (await ipcU('updates:upgrade-start', { previewId: 'x', acceptPackageAgreements: true })) === 'VALIDATION' && (await ipcU('updates:upgrade-start', { previewId: '7c1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6' })) === 'VALIDATION' && (await ipcU('updates:upgrade-start', { previewId: '7c1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6', acceptPackageAgreements: false, args: ['--force'] })) === 'NOT_FOUND' && calls().filter((c) => c.includes('--all')).length === 2);
          // 3) UM programa só: o ▶ de cada linha da tabela (Epsilon sempre atualiza; Gamma sempre falha com o código 1603)
          fs.writeFileSync(path.join(fakeDir, 'extra.txt'), 'Fake.Epsilon\n');
          const allBefore = calls().filter((c) => c.includes('--all')).length;
          const preview3 = await run(`window.mago.invoke('updates:upgrade-preview').then((r) => (r.ok ? r.data.packages.map((p) => p.id) : r.error.code))`); // listagem NOVA: a tabela passa a ter o Epsilon
          check('(preparo) o winget de teste passa a listar o Fake.Epsilon além do Fake.Gamma (listagem nova, nada instalado)', sameU(preview3, ['Fake.Gamma', 'Fake.Epsilon']) && installed().length === 3, JSON.stringify(preview3));
          await go('#/app/configuracoes', '[data-testid=remember-section]');
          await go('#/app/atualizacoes', '[data-testid=updates-winget]');
          await waitFor(`document.querySelectorAll('[data-testid=winget-table] tr[data-winget-id]').length === 2`, 'tabela com 2 programas');
          const rows3 = await run(`({ header: [...document.querySelectorAll('[data-testid=winget-table] th')].map((th) => th.textContent), ones: [...document.querySelectorAll('[data-testid=upgrade-one]')].map((b) => ({ id: b.dataset.id, disabled: b.disabled, name: b.getAttribute('aria-label'), inRow: b.closest('tr')?.dataset.wingetId, copy: !!b.closest('tr').querySelector('[data-testid=winget-command]') })) })`);
          check('Atualizar um programa: cada linha da tabela tem o seu ▶ "Atualizar <nome>", habilitado, ao lado do comando para copiar', rows3.header.includes('Atualizar') && rows3.ones.length === 2 && rows3.ones.every((o) => o.disabled === false && o.id === o.inRow && o.copy && /^Atualizar Fake /.test(o.name ?? '')), JSON.stringify(rows3.ones.map((o) => o.id)));
          await run(`document.querySelector('[data-testid=winget-table]').scrollIntoView({ block: 'center' })`);
          await sleep(400);
          await shot('p11-23-atualizar-um-programa-tabela');

          // ▶ do Epsilon: a janela traz só ele
          const callsBefore3 = calls().length;
          await click('[data-testid=upgrade-one][data-id="Fake.Epsilon"]');
          await waitFor(`document.querySelector('[data-testid=upgrade-confirm]')?.open === true`, 'janela de confirmação (um programa)');
          const one = await run(`({ title: document.querySelector('#upgrade-title').textContent, ids: [...document.querySelectorAll('[data-testid=upgrade-confirm-list] li')].map((li) => li.dataset.id), command: document.querySelector('[data-testid=upgrade-command]').textContent, accept: document.querySelector('[data-testid=upgrade-accept]').checked, go: document.querySelector('[data-testid=upgrade-go]').textContent, label: document.querySelector('[data-testid=upgrade-confirm] .upg-command-label').textContent, warnings: document.querySelector('[data-testid=upgrade-warnings]').textContent })`);
          check('Atualizar um programa, confirmação: título com o nome, só o Epsilon na lista, o comando exato com --id e --exact (sem --all), contrato DESMARCADO e botão "Atualizar agora (1)"', /Atualizar Fake Epsilon com o winget\?/.test(one.title) && sameU(one.ids, ['Fake.Epsilon']) && one.command === 'winget upgrade --id Fake.Epsilon --exact --source winget --disable-interactivity' && one.accept === false && /Atualizar agora \(1\)/.test(one.go) && one.label === 'Comando que será executado:' && /Feche este programa/.test(one.warnings), JSON.stringify({ title: one.title, command: one.command }));
          check('Atualizar um programa: até a confirmação o winget só foi chamado para LISTAR (nenhuma chamada com --id ou --all, nada instalado)', calls().slice(callsBefore3).every((c) => !c.includes('--id') && !c.includes('--all')) && !installed().includes('Fake.Epsilon'), calls().slice(callsBefore3).join(' | '));
          const goVisible = await run(`(() => { const r = document.querySelector('[data-testid=upgrade-go]').getBoundingClientRect(); const d = document.querySelector('[data-testid=upgrade-confirm]'); return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: window.innerHeight, rolaJanela: d.scrollHeight > d.clientHeight }; })()`);
          check('Atualizar um programa: o botão "Atualizar agora" fica à vista sem rolar a janela, mesmo quando ela é mais alta que a tela (os botões ficam grudados no fim)', goVisible.top >= 0 && goVisible.bottom <= goVisible.height, JSON.stringify(goVisible));
          await shot('p11-24-atualizar-um-programa-confirmacao');
          await click('[data-testid=upgrade-go]');
          await waitFor(`document.querySelector('[data-testid=upgrade-run]')?.dataset.status === 'running'`, 'atualização do Epsilon começou', 30000);
          // durante a execução: os ▶ de todas as linhas e o "Atualizar tudo" ficam bloqueados, e outra atualização é recusada com o motivo
          const busy3 = await run(`Promise.all([window.mago.invoke('updates:upgrade-preview', { packageId: 'Fake.Gamma' }), window.mago.invoke('updates:upgrade-preview')]).then(([one, all]) => ({ rows: [...document.querySelectorAll('[data-testid=upgrade-one]')].map((b) => b.disabled), all: document.querySelector('[data-testid=upgrade-all]').disabled, oneReason: one.ok ? one.data.unavailableReason : one.error.code, allReason: all.ok ? all.data.unavailableReason : all.error.code }))`);
          check('Atualizar um programa, durante a execução: o ▶ de todas as linhas e o "Atualizar tudo" ficam bloqueados, e outra atualização (de um programa ou de todos) é recusada com o motivo', busy3.rows.length === 2 && busy3.rows.every(Boolean) && busy3.all === true && /em andamento/.test(busy3.oneReason ?? '') && /em andamento/.test(busy3.allReason ?? ''), JSON.stringify(busy3));
          await waitFor(`document.querySelector('[data-testid=upgrade-run]')?.dataset.status === 'finished'`, 'atualização do Epsilon terminou', 90000);
          const res3 = await run(`({ summary: document.querySelector('[data-testid=upgrade-summary]').textContent, pkgs: Object.fromEntries([...document.querySelectorAll('[data-testid=upgrade-pkg]')].map((p) => [p.dataset.id, p.dataset.status])), ran: document.querySelector('[data-testid=upgrade-ran-command]').textContent, verified: !!document.querySelector('[data-testid=upgrade-verified]'), log: document.querySelector('[data-testid=upgrade-log] pre')?.textContent ?? '' })`);
          const idCalls = calls().filter((c) => c.includes('--id'));
          check('Atualizar um programa, resultado: só o Epsilon, "Tudo certo: 1 programa atualizado", conferido por nova listagem, e o comando executado é o mostrado', JSON.stringify(Object.keys(res3.pkgs)) === '["Fake.Epsilon"]' && res3.pkgs['Fake.Epsilon'] === 'updated' && /Tudo certo: 1 programa atualizado/.test(res3.summary) && res3.verified && res3.ran === 'winget upgrade --id Fake.Epsilon --exact --source winget --disable-interactivity', JSON.stringify({ pkgs: res3.pkgs, summary: res3.summary }));
          check('Conferência por fora: o winget de teste recebeu UMA chamada com --id (exatamente "upgrade --id Fake.Epsilon --exact --source winget --disable-interactivity"), nenhuma nova com --all, e só o Epsilon foi instalado', idCalls.length === 1 && idCalls[0] === 'upgrade --id Fake.Epsilon --exact --source winget --disable-interactivity' && calls().filter((c) => c.includes('--all')).length === allBefore && sameU(installed(), ['Fake.Alpha', 'Fake.Beta', 'Fake.Delta', 'Fake.Epsilon']) && /Successfully installed/.test(res3.log), `${idCalls.join(' | ')}; ${installed().join(',')}`);
          await shot('p11-25-atualizar-um-programa-resultado');
          await waitFor(`document.querySelectorAll('[data-testid=winget-table] tr[data-winget-id]').length === 1`, 'tabela só com o Gamma depois da atualização');
          check('Atualizar um programa: depois da execução a tabela mostra a listagem NOVA (só o Gamma)', (await run(`document.querySelector('[data-testid=winget-table] tr[data-winget-id]').dataset.wingetId`)) === 'Fake.Gamma');

          // ▶ do Gamma: o instalador dele falha, e o resultado diz isso
          await click('[data-testid=upgrade-one][data-id="Fake.Gamma"]');
          await waitFor(`document.querySelector('[data-testid=upgrade-confirm]')?.open === true`, 'janela de confirmação (Gamma)');
          await click('[data-testid=upgrade-go]');
          await waitFor(`document.querySelector('[data-testid=upgrade-run]')?.dataset.status === 'running'`, 'atualização do Gamma começou', 30000);
          await waitFor(`document.querySelector('[data-testid=upgrade-run]')?.dataset.status === 'finished'`, 'atualização do Gamma terminou', 90000);
          const res4 = await run(`({ summary: document.querySelector('[data-testid=upgrade-summary]').textContent, pkg: document.querySelector('[data-testid=upgrade-pkg]').dataset.status, text: document.querySelector('[data-testid=upgrade-pkg]').textContent, count: document.querySelectorAll('[data-testid=upgrade-pkg]').length })`);
          check('Atualizar um programa que falha (Gamma): "0 atualizados · 1 falhou", com o código 1603 explicado, e nada foi instalado', res4.count === 1 && res4.pkg === 'failed' && /0 atualizados · 1 falhou · 0 ignorados/.test(res4.summary) && /código 1603/.test(res4.text) && !installed().includes('Fake.Gamma'), `${res4.summary} | ${res4.text}`.slice(0, 200));
          const last3 = await run(`window.mago.invoke('updates:upgrade-status').then((r) => (r.ok && r.data ? { target: r.data.target, status: r.data.status, command: r.data.command } : null))`);
          check('o resultado da última operação guarda de qual programa foi (updates:upgrade-status → target)', last3?.target === 'Fake.Gamma' && last3.status === 'finished' && /--id Fake\.Gamma --exact/.test(last3.command), JSON.stringify(last3));

          // IPC: o id vem da linha, mas só vale se o winget também o lista; opções e lixo são recusados
          const callsBefore5 = calls().length;
          const bad5 = [];
          for (const payload of [{ packageId: '--all' }, { packageId: '-e' }, { packageId: 'a b' }, { packageId: 'a;calc' }, { packageId: 5 }, { packageId: 'Fake.Gamma', args: ['--force'] }, {}, null, 'Fake.Gamma']) bad5.push(await ipcU('updates:upgrade-preview', payload));
          const unknown5 = await run(`window.mago.invoke('updates:upgrade-preview', { packageId: 'Fake.Nope' }).then((r) => (r.ok ? { reason: r.data.unavailableReason, packages: r.data.packages.length } : r.error.code))`);
          check('IPC: "updates:upgrade-preview" só aceita { packageId } com um identificador válido (opção, espaço, lixo e argumentos extras são recusados) e um programa que o winget não lista é recusado sem executar nada', bad5.every((r) => r === 'VALIDATION') && /não aparece mais na lista/.test(unknown5.reason ?? '') && unknown5.packages === 0 && calls().slice(callsBefore5).every((c) => !c.includes('--id') && !c.includes('--all')), `${bad5.join(',')} | ${JSON.stringify(unknown5)}`);
        } finally {
          process.env.LOCALAPPDATA = realLocalAppData;
          fs.rmSync(fakeRoot, { recursive: true, force: true });
        }
        check('(limpeza) o LOCALAPPDATA do teste voltou ao real e a pasta do winget de teste foi apagada', process.env.LOCALAPPDATA === realLocalAppData && !fs.existsSync(fakeRoot));
      }
    }

    // ── Logout e login ──
    await click('.sidebar-user button');
    await waitFor(exists('.auth-card'), 'tela de login após sair');
    check('logout leva ao login e encerra a sessão', (await run(`window.mago.invoke('auth:session').then((r) => r.data)`)) === null);
    check('sem sessão, os canais de tutoriais respondem AUTH_REQUIRED', (await run(`Promise.all([window.mago.invoke('tutorials:list'), window.mago.invoke('tutorials:get', { id: 'windows.uac' })]).then((r) => r.map((x) => (x.ok ? 'aceitou' : x.error.code)).join())`)) === 'AUTH_REQUIRED,AUTH_REQUIRED');
    check('sem sessão, os canais do monitoramento e das medições respondem AUTH_REQUIRED e nenhum leitor roda', (await run(`Promise.all([window.mago.invoke('monitor:start'), window.mago.invoke('monitor:measure', {}), window.mago.invoke('measurements:list'), window.mago.invoke('measurements:delete', { id: '11111111-1111-4111-8111-111111111111' })]).then((r) => r.map((x) => (x.ok ? 'aceitou' : x.error.code)).join(','))`)) === 'AUTH_REQUIRED,AUTH_REQUIRED,AUTH_REQUIRED,AUTH_REQUIRED' && samplerCount() === 0);
    check('sem sessão, os canais da rede e das notas respondem AUTH_REQUIRED (nenhuma permissão é lida ou alterada e nada é consultado)', (await run(`Promise.all([window.mago.invoke('network:get'), window.mago.invoke('network:set', { enabled: true }), window.mago.invoke('network:log'), window.mago.invoke('patchnotes:catalog'), window.mago.invoke('patchnotes:get', { gameId: 'cs2' }), window.mago.invoke('patchnotes:open', { gameId: 'cs2', sourceId: 'steam-cs2', entryId: '1' }), window.mago.invoke('patchnotes:clear')]).then((r) => r.map((x) => (x.ok ? 'aceitou' : x.error.code)).join(','))`)) === Array(7).fill('AUTH_REQUIRED').join(','));
    const openedAtLogout = openedLinks.length;
    check('sem sessão, os canais das atualizações e a permissão das ferramentas respondem AUTH_REQUIRED, nada é aberto e nenhuma ferramenta roda', (await run(`Promise.all([window.mago.invoke('updates:overview'), window.mago.invoke('updates:check', { id: 'winget' }), window.mago.invoke('updates:check', { id: 'windows-update' }), window.mago.invoke('updates:cancel'), window.mago.invoke('updates:open-windows-update'), window.mago.invoke('network:set', { tools: true })]).then((r) => r.map((x) => (x.ok ? 'aceitou' : x.error.code)).join(','))`)) === Array(6).fill('AUTH_REQUIRED').join(',') && openedLinks.length === openedAtLogout);
    electronShell.openExternal = realOpenExternal;
    await fill('input[name=email]', EMAIL);
    await fill('input[name=password]', PASSWORD);
    // Fase 11: a caixa "Manter-me conectado" existe, vem desmarcada, e é marcada só neste login
    const rememberBox = await run(`({ exists: !!document.querySelector('input[name=rememberMe]'), checked: document.querySelector('input[name=rememberMe]')?.checked, disabled: document.querySelector('input[name=rememberMe]')?.disabled })`);
    check('login: a caixa "Manter-me conectado" existe, vem DESMARCADA e habilitada (o Windows oferece o cofre de credenciais)', rememberBox.exists && rememberBox.checked === false && rememberBox.disabled === false, JSON.stringify(rememberBox));
    await shot('p11-29-login-manter-conectado');
    await click('input[name=rememberMe]');
    await click('button[type=submit]');
    await waitFor(exists('.sidebar'), 'login com senha correta');
    check('login com a senha correta', true);
    // ── Fase 11: "Manter-me conectado" (conferido por fora, com o token decifrado pelo Windows) ──
    const tokenPath = path.join(userData, 'remembered-session.bin');
    const remembered = { token: null };
    {
      const DAY = 86_400_000;
      const rem = await run(`window.mago.invoke('auth:remember-info').then((r) => r.data)`);
      check('Manter-me conectado: a sessão fica ativa neste computador e vale 30 dias sem uso (a validade é de 30 dias a partir de agora)', rem.supported === true && rem.active === true && Math.abs(rem.expiresAt - rem.since - 30 * DAY) < 5 * 60_000, JSON.stringify(rem));
      const bin = fs.existsSync(tokenPath) ? fs.readFileSync(tokenPath) : Buffer.alloc(0);
      const { safeStorage } = require('electron');
      let plain = null;
      try {
        plain = JSON.parse(safeStorage.decryptString(bin));
      } catch {
        /* não decifrou */
      }
      remembered.token = plain?.token ?? null;
      check('Manter-me conectado: o token fica num arquivo CIFRADO pelo Windows (nenhum "token" legível no arquivo) e o cofre do Windows o decifra', bin.length > 20 && !bin.toString('utf8').includes('token') && !bin.toString('utf16le').includes('token') && typeof plain?.token === 'string' && plain.token.length >= 32, `${bin.length} bytes`);
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(userData, 'mago.db'), { readOnly: true });
      const rows = db.prepare('SELECT user_id, token_hash, created_at, last_used_at, expires_at FROM remembered_sessions').all();
      db.close();
      const sha = plain ? require('node:crypto').createHash('sha256').update(plain.token).digest('hex') : '';
      check('Manter-me conectado: o banco guarda só o SHA-256 do token (conferido por fora com o token decifrado) e as datas, uma sessão só', rows.length === 1 && rows[0].token_hash === sha && /^[0-9a-f]{64}$/.test(rows[0].token_hash) && rows[0].expires_at > rows[0].created_at, rows.length ? rows[0].token_hash.slice(0, 12) : 'sem linha');
      const leaks = [];
      for (const file of fs.readdirSync(userData, { withFileTypes: true, recursive: true })) {
        if (!file.isFile() || file.name === 'remembered-session.bin') continue;
        let buf;
        try {
          buf = fs.readFileSync(path.join(file.parentPath ?? file.path, file.name));
        } catch {
          continue; // arquivo em uso pelo Chromium
        }
        if (plain && (buf.includes(Buffer.from(plain.token, 'utf8')) || buf.includes(Buffer.from(plain.token, 'utf16le')))) leaks.push(file.name);
      }
      check('Manter-me conectado: o token em texto puro não aparece em nenhum outro arquivo da pasta de dados (banco, logs, cache)', plain !== null && leaks.length === 0, leaks.join(',') || 'nenhum achado');
      await go('#/app/configuracoes', '[data-testid=remember-section]');
      await waitFor(`document.querySelector('[data-testid=remember-section]').dataset.active !== 'loading'`, 'sessão mantida consultada');
      check('Configurações: mostra a sessão mantida (ativa) com a data de validade e o botão "Esquecer este computador"', (await run(`document.querySelector('[data-testid=remember-section]').dataset.active`)) === 'true' && (await run(exists('[data-testid=remember-revoke]'))));
      await shot('p11-30-sessao-mantida');
      // o usuário ainda está logado no processo principal e o Mago NUNCA devolve o token à interface
      check('a interface nunca recebe o token: nem a informação da sessão nem o resumo de privacidade trazem o valor', !(JSON.stringify(rem) + JSON.stringify(await run(`window.mago.invoke('privacy:summary').then((r) => r.data)`))).includes(plain?.token ?? '@@'));
    }

    const ovAfterLogin = await run(`window.mago.invoke('updates:overview').then((r) => (r.ok ? { tools: r.data.toolsEnabled, wu: r.data.checks['windows-update'].status, wg: r.data.checks.winget.status, n: r.data.checks.winget.winget.length + r.data.checks['windows-update'].windowsUpdate.length } : r.error.code))`);
    check('Sair da conta esquece os resultados das verificações (ficam só na memória): depois do login as duas voltam a "idle", sem nenhum item, e a permissão continua ligada', ovAfterLogin.tools === true && ovAfterLogin.wu === 'idle' && ovAfterLogin.wg === 'idle' && ovAfterLogin.n === 0, JSON.stringify(ovAfterLogin));
    await run(`window.mago.invoke('network:set', { tools: false }).then((r) => r.ok)`);
    await click('.sidebar-user button');
    await waitFor(exists('.auth-card'), 'login após segundo logout');
    {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(userData, 'mago.db'), { readOnly: true });
      const left = db.prepare('SELECT COUNT(*) AS n FROM remembered_sessions').get().n;
      db.close();
      const info = await run(`window.mago.invoke('auth:remember-info').then((r) => r.data)`);
      check('Sair da conta encerra a sessão mantida: o arquivo do token some, o banco não guarda mais a sessão e a informação pública diz "inativa"', !fs.existsSync(tokenPath) && left === 0 && info.active === false && info.supported === true, `arquivo: ${fs.existsSync(tokenPath)}; linhas: ${left}`);
    }

    // ── Bloqueio por tentativas ──
    for (let i = 1; i <= 5; i++) {
      await fill('input[name=email]', EMAIL);
      await fill('input[name=password]', `errada-numero-${i}`);
      await click('button[type=submit]');
      if (i < 5) await waitFor(`/incorretos/.test(document.body.textContent) && !document.querySelector('button[type=submit]').disabled`, `falha ${i}`);
      if (i === 1) await shot('10-login-wrong-password');
    }
    await waitFor(`/Tente de novo em/.test(document.body.textContent)`, 'aviso de bloqueio');
    check('5 senhas erradas bloqueiam com contagem regressiva', true);
    check('botão de entrar desabilitado durante o bloqueio', await run(`document.querySelector('button[type=submit]').disabled`));
    await shot('11-login-locked');

    // ── Recuperação (tela) ──
    await go('#/recuperar', 'input[name=recoveryCode]');
    await shot('12-recover');

    check('nenhuma página teve rolagem horizontal em 1280 px (nenhum texto passa da borda)', overflowPages.length === 0, overflowPages.length === 0 ? 'todas as capturas' : overflowPages.join(', '));
    exitCode = checks.every((c) => c.pass) ? 0 : 1;
  } catch (error) {
    console.log(`ERRO  ${error instanceof Error ? error.message : error}`);
    checks.push({ name: 'execução do roteiro', pass: false, detail: String(error) });
    try {
      const image = await BrowserWindow.getAllWindows()[0]?.webContents.capturePage();
      if (image) fs.writeFileSync(path.join(outDir, '99-failure.png'), image.toPNG());
    } catch {
      /* sem captura */
    }
  } finally {
    const failed = checks.filter((c) => !c.pass).length;
    console.log(`\nRESUMO  ${checks.length - failed}/${checks.length} verificações passaram`);
    try {
      fs.writeFileSync(path.join(outDir, 'resultado.json'), JSON.stringify(checks, null, 2));
    } catch (error) {
      console.log(`AVISO  não foi possível gravar resultado.json: ${error.code ?? error}`);
    }
    // Sair pelo caminho normal fecha o SQLite (will-quit do app).
    app.once('quit', () => app.exit(exitCode));
    app.quit();
  }
});
