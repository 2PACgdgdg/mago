// Roteiro do `npm run e2e:dono` (veja scripts/e2e-owner.mjs). Só lê telas e grava capturas; nada no Windows é alterado.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const outDir = process.env.E2E_OUT;
app.setPath('userData', process.env.E2E_USER_DATA);
require('../dist/main/main.js');

setTimeout(() => {
  console.log('ERRO  tempo total excedido (watchdog)');
  app.exit(2);
}, 240_000).unref();

const checks = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    let win = null;
    for (let i = 0; i < 100 && !win; i++) {
      win = BrowserWindow.getAllWindows()[0] ?? null;
      if (!win) await sleep(100);
    }
    if (!win) throw new Error('A janela principal não foi criada.');
    const wc = win.webContents;
    win.setSize(1280, 820);
    await new Promise((r) => (wc.isLoading() ? wc.once('did-finish-load', r) : r()));
    const run = (js) => wc.executeJavaScript(js, true);
    const waitFor = async (js, label, timeout = 30000) => {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        try {
          if (await run(js)) return;
        } catch {
          /* a página pode estar trocando */
        }
        await sleep(100);
      }
      throw new Error(`Tempo esgotado esperando: ${label}`);
    };
    const shot = async (name) => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await sleep(400);
          fs.writeFileSync(path.join(outDir, `${name}.png`), (await wc.capturePage()).toPNG());
          return;
        } catch {
          await sleep(400 * attempt);
        }
      }
    };
    const go = async (hash, sel) => {
      await run(`location.hash = ${JSON.stringify(hash)}`);
      await waitFor(`!!document.querySelector(${JSON.stringify(sel)})`, `${hash} → ${sel}`);
    };

    // A primeira conta deste perfil novo: no instalador pessoal, ela é a do dono.
    await waitFor(`!!window.mago`, 'ponte do app');
    const reg = await run(`window.mago.invoke('auth:register', { email: 'dono@exemplo.com', displayName: 'Dono', password: 'uma senha longa de teste 123' })`);
    check('cria a primeira conta', reg.ok === true, reg.ok ? '' : JSON.stringify(reg.error));
    await run(`window.mago.invoke('auth:login', { email: 'dono@exemplo.com', password: 'uma senha longa de teste 123', rememberMe: false })`);
    await run(`window.mago.invoke('onboarding:finish', { skipped: true })`);
    const st = await run(`window.mago.invoke('admin:status')`);
    check('a primeira conta é a do dono, com todos os privilégios e sem senha', st.ok && st.data.active && st.data.owner && st.data.via === 'owner', JSON.stringify(st.data ?? st.error));

    // a conta foi criada direto pelo app: a tela relê a sessão ao recarregar
    await run(`location.hash = '#/app'; location.reload()`).catch(() => undefined);
    await sleep(500);
    await waitFor(`!!document.querySelector('.sidebar')`, 'app aberto na conta');
    await waitFor(`!!document.querySelector('[data-testid=nav-privileges]')`, 'item Privilégios no menu');
    check('o menu mostra a aba Privilégios logo abaixo da Home', await run(`document.querySelector('.nav-group-top').textContent.includes('Privilégios')`));

    await go('#/app/privilegios', '[data-testid=privileges-admin-list]');
    await waitFor(`document.querySelector('[data-testid=privileges-page]').dataset.active === 'true'`, 'privilégios ativos');
    const priv = await run(`({ items: document.querySelectorAll('[data-testid=privileges-admin-list] li').length, liberados: [...document.querySelectorAll('[data-testid=privileges-admin-list] li')].filter((li) => /liberado/.test(li.textContent)).length, texto: document.querySelector('[data-testid=privileges-status]').textContent })`);
    check('a aba Privilégios lista os 6 privilégios do administrador, todos liberados, e diz que é a conta do dono', priv.items === 6 && priv.liberados === 6 && /conta do dono/.test(priv.texto), JSON.stringify(priv));
    await shot('dono-01-privilegios');

    await go('#/app/extremo', '[data-testid=extremo-plan]');
    await waitFor(`document.querySelector('[data-testid=extremo-page]').dataset.mode === 'exact'`, 'receita exata');
    await waitFor(`document.querySelectorAll('[data-testid=extremo-revios-option]').length === 15`, 'opções do ReviOS');
    const exact = await run(`({ seg: !!document.querySelector('[data-testid=extremo-plan] [role=tablist]'), marcadas: document.querySelectorAll('[data-testid=extremo-revios-option] input:checked').length, defender: document.querySelector('[data-testid=extremo-revios-option][data-id=disable-defender] input').checked, ajustes: document.querySelectorAll('[data-testid=extremo-tweak-check]:checked').length })`);
    check('o Modo Extremo abre na receita EXATA do Mago Tweaks: as 15 opções e os 6 ajustes marcados, inclusive tirar o Defender', exact.seg && exact.marcadas === 15 && exact.defender && exact.ajustes === 6, JSON.stringify(exact));
    await shot('dono-02-extremo-exata');

    await run(`[...document.querySelectorAll('[data-testid=extremo-plan] [role=tab]')].find((b) => /Adaptada/.test(b.textContent)).click()`);
    await waitFor(`document.querySelector('[data-testid=extremo-page]').dataset.mode === 'adapted'`, 'receita adaptada');
    const adapted = await run(`({ travados: document.querySelectorAll('[data-testid=extremo-revios-option][data-locked=true], [data-testid=extremo-tweak][data-locked=true]').length })`);
    check('na receita adaptada, o administrador pode mudar tudo (nada travado)', adapted.travados === 0, JSON.stringify(adapted));

    await go('#/app/configuracoes', '[data-testid=admin-section]');
    check('Configurações reconhece a conta do dono e leva aos privilégios', await run(`/conta do dono/.test(document.querySelector('[data-testid=admin-section]').textContent) && !!document.querySelector('[data-testid=admin-privileges]')`));
    await shot('dono-03-configuracoes');

    const failed = checks.filter((c) => !c.pass).length;
    console.log(`RESUMO  ${checks.length - failed}/${checks.length} verificações passaram (instalador pessoal)`);
    app.exit(failed ? 1 : 0);
  } catch (error) {
    console.log(`ERRO  ${error instanceof Error ? error.message : error}`);
    app.exit(1);
  }
});
