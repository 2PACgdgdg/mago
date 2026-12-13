// Abre um Mago.exe empacotado e o conduz pelo protocolo de depuração do Chromium (--remote-debugging-port).
// Usado só pelos testes (scripts/e2e-packaged.mjs). Sempre com perfil (userData) e TEMP isolados.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });

/**
 * Abre o app e espera a janela. Devolve a janela já conectada e as ferramentas para conduzi-la; `close()` encerra tudo.
 * `options.userData`: reabre um perfil que já existe (para testar o que sobrevive a fechar o app); nesse caso o chamador apaga o perfil.
 */
export async function launchApp(exe, options = {}) {
  const reused = options.userData !== undefined;
  const userData = options.userData ?? mkdtempSync(path.join(os.tmpdir(), 'mago-pkg-data-'));
  const sandboxRoot = mkdtempSync(path.join(os.tmpdir(), 'mago-pkg-sandbox-'));
  const sandboxTemp = path.join(sandboxRoot, 'Temp');
  mkdirSync(sandboxTemp, { recursive: true });
  const port = await freePort();

  const child = spawn(exe, ['--user-data-dir=' + userData, '--remote-debugging-port=' + port], {
    env: Object.fromEntries(Object.entries({ ...process.env, TEMP: sandboxTemp, TMP: sandboxTemp }).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE')),
    stdio: 'ignore'
  });
  let exited = false;
  child.on('exit', () => {
    exited = true;
  });

  let socket = null;
  let nextId = 1;
  const pending = new Map();

  const app = {
    userData,
    port,
    hasExited: () => exited,
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      }),
    async run(expression) {
      const reply = await app.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
      return reply.result.value;
    },
    async waitFor(expression, label, timeout = 20000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        try {
          if (await app.run(expression)) return true;
        } catch {
          /* a página pode estar trocando */
        }
        await sleep(150);
      }
      throw new Error('Tempo esgotado esperando: ' + label);
    },
    exists: (sel) => '!!document.querySelector(' + JSON.stringify(sel) + ')',
    click: (sel) => app.run('document.querySelector(' + JSON.stringify(sel) + ').click()'),
    async fill(sel, text) {
      await app.run('(() => { const el = document.querySelector(' + JSON.stringify(sel) + '); el.focus(); el.select(); })()');
      await app.send('Input.insertText', { text });
    },
    async go(hash, readySel) {
      await app.run('location.hash = ' + JSON.stringify(hash));
      await app.waitFor(app.exists(readySel), hash + ' -> ' + readySel);
    },
    /**
     * Cadastra uma conta de teste pela interface e entra no painel. Por padrão pula a apresentação inicial do primeiro acesso
     * (sem escolher jogo, para não mudar o perfil); com `{ onboarding: 'stay' }` para na apresentação, para o roteiro conduzi-la.
     */
    async signUp(name, email, password, options = {}) {
      await app.go('#/cadastro', 'input[name=email]');
      await app.fill('input[name=name]', name);
      await app.fill('input[name=email]', email);
      await app.fill('input[name=password]', password);
      await app.click('button[type=submit]');
      await app.waitFor(app.exists('[data-testid=recovery-code]'), 'código de recuperação');
      const code = await app.run("document.querySelector('[data-testid=recovery-code]').textContent");
      await app.click('.recovery input[type=checkbox]');
      await app.click('.recovery .btn-primary');
      await app.waitFor(app.exists('.sidebar') + ' || ' + app.exists('[data-testid=onboarding]'), 'painel ou apresentação inicial');
      if (options.onboarding === 'stay') return code;
      if (await app.run(app.exists('[data-testid=onboarding]'))) {
        await app.click('[data-testid=onb-skip]'); // "Pular a apresentação" leva à escolha do jogo
        await app.waitFor(app.exists('[data-testid=onb-games]'), 'escolha do jogo');
        await app.click('[data-testid=onb-skip]'); // "Escolher o jogo depois"
      }
      await app.waitFor(app.exists('.sidebar'), 'painel');
      return code;
    },
    /** Entra numa conta que já existe pela tela de login (com ou sem "Manter-me conectado"). */
    async signIn(email, password, { remember = false } = {}) {
      await app.go('#/entrar', 'input[name=email]');
      await app.fill('input[name=email]', email);
      await app.fill('input[name=password]', password);
      if (remember) {
        await app.waitFor('!!document.querySelector("input[name=rememberMe]") && !document.querySelector("input[name=rememberMe]").disabled', 'caixa "Manter-me conectado" habilitada');
        await app.click('input[name=rememberMe]');
      }
      await app.click('button[type=submit]');
      await app.waitFor(app.exists('.sidebar') + ' || ' + app.exists('[data-testid=onboarding]'), 'painel após o login');
    },
    async close({ keepData = false } = {}) {
      try {
        if (socket && socket.readyState === 1) {
          const info = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json();
          const browser = new WebSocket(info.webSocketDebuggerUrl);
          await new Promise((resolve) => {
            browser.onopen = resolve;
            browser.onerror = resolve;
          });
          if (browser.readyState === 1) browser.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
        }
      } catch {
        /* cai no encerramento forçado */
      }
      for (let i = 0; i < 40 && !exited; i++) await sleep(250);
      if (child.pid && !exited) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      await sleep(300);
      if (!keepData && !reused) rmSync(userData, { recursive: true, force: true });
      rmSync(sandboxRoot, { recursive: true, force: true });
    }
  };

  // espera a janela aparecer no protocolo de depuração
  let target = null;
  for (let i = 0; i < 150 && !target && !exited; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      target = list.find((t) => t.type === 'page' && t.url.startsWith('file:')) ?? null;
    } catch {
      /* o app ainda está abrindo */
    }
    if (!target) await sleep(200);
  }
  app.windowUrl = target ? target.url : null;
  if (!target) return app;

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('Falha ao conectar no protocolo de depuração.'));
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    const waiter = pending.get(message.id);
    if (waiter) {
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    }
  };
  await app.send('Runtime.enable');
  return app;
}
