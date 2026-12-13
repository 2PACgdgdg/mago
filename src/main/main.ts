import { execFile } from 'node:child_process';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { MS_ISO_HASH_PAGE } from '@shared/install-media';
import path from 'node:path';
import { app, BrowserWindow, dialog, Menu, safeStorage, session as electronSession, shell, type IpcMainInvokeEvent } from 'electron';
import { BRAND } from '@shared/brand';
import type { AppInfo } from '@shared/ipc-channels';
import { ElevatedLauncher } from './actions/elevation';
import { HistoryRepo } from './actions/history-repo';
import { ExecutionService } from './actions/service';
import { ScriptStepRunner } from './actions/step-runner';
import { LocalAuthProvider } from './auth/local-auth-provider';
import { RememberedSessions, type SecretVault, type TokenFile } from './auth/remembered-session';
import { careContent } from './care/content';
import { OnboardingRepo } from './onboarding/repo';
import { openDatabase, type Db } from './db/database';
import { createHandlers } from './ipc/handlers';
import { registerIpc } from './ipc/register';
import { initLogger, log } from './log';
import { PrefsRepo } from './engine/prefs-repo';
import { EngineService } from './engine/service';
import { MeasurementRepo } from './monitor/measurement-repo';
import { NvidiaSmiLiveProbe } from './monitor/nvidia-live';
import { MonitorService } from './monitor/service';
import { PowerShellMonitorSource } from './monitor/source';
import { NetLog } from './net/net-log';
import { ConsentRepo, NetworkService } from './net/network-service';
import { OfficialHttp } from './net/official-http';
import { PatchCacheRepo } from './patchnotes/cache-repo';
import { PatchNotesService } from './patchnotes/service';
import { allowRules } from './patchnotes/sources';
import { UpdatesService } from './updates/service';
import { UpgradeRunRepo } from './updates/upgrade-repo';
import { ExecWingetProbe } from './updates/winget';
import { SpawnUpgradeProcess } from './updates/winget-upgrade';
import { UserDataService } from './privacy/user-data';
import { downloadLarge, downloadPinned, type DownloadResponse } from './extreme/download';
import { ExtremeService, type ExtractFn, type LaunchConsoleFn } from './extreme/service';
import { AdminAccess, isAdminCredential } from './auth/admin';
import { RemovedAppsRepo, WindowsAppsService } from './tools/windows-apps';
import { CleanupService } from './tools/cleanup';
import { GameBoostService } from './tools/game-boost';
import { detectArch, InstallMediaService } from './tools/install-media';
import { FpsService } from './fps/service';
import { joinArgs } from './fps/presentmon';
import { prepareWallpaper, sha256OfFile } from './tools/wallpaper-file';
import { NvidiaSmiProbe } from './scan/nvidia-smi';
import { PowerShellRunner, powershellPath } from './scan/runner';
import { ScanRepo } from './scan/scan-repo';
import { ScanService } from './scan/scan-service';
import { Scanner } from './scan/scanner';
import { isTrustedUrl } from './security';
import { SessionStore } from './session';
import { TutorialService } from './tutorials/service';
import { createMainWindow } from './window';

app.setAppUserModelId(BRAND.appUserModelId);

// Um app empacotado nunca aceita URL de desenvolvimento vinda do ambiente.
const devUrl = app.isPackaged ? undefined : process.env['MAGO_DEV_URL'];
const indexFile = path.join(__dirname, '..', 'renderer', 'index.html');
const preload = path.join(__dirname, '..', 'preload', 'preload.js');
// Scripts de coleta (somente leitura): empacotados em resources/scripts; em desenvolvimento ficam na raiz do projeto.
const scriptsDir = app.isPackaged
  ? path.join(process.resourcesPath, 'scripts')
  : path.join(__dirname, '..', '..', 'resources', 'scripts');

let mainWindow: BrowserWindow | null = null;
let db: Db | null = null;
let execService: ExecutionService | null = null;
let monitorService: MonitorService | null = null;
let updatesService: UpdatesService | null = null;

function appInfo(): AppInfo {
  return {
    name: BRAND.name,
    version: __APP_VERSION__,
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
    platform: `${process.platform} ${process.arch}`,
    isDev: Boolean(devUrl)
  };
}

async function saveExport(json: string, title = 'Exportar meus dados', fileName = 'mago-meus-dados.json'): Promise<{ saved: boolean; path: string | null }> {
  const options = {
    title,
    defaultPath: path.join(app.getPath('documents'), fileName),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  };
  const choice = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  if (choice.canceled || !choice.filePath) return { saved: false, path: null };
  await writeFile(choice.filePath, json, 'utf8');
  return { saved: true, path: choice.filePath };
}

/** Abre um placar de FPS escolhido pela pessoa (só .json, no máximo 1 MB). O conteúdo é validado depois, no serviço. */
async function openFpsFile(): Promise<{ canceled: true } | { canceled: false; data: unknown }> {
  const options = {
    title: 'Abrir placar de FPS',
    defaultPath: app.getPath('documents'),
    filters: [{ name: 'Placar do Mago (JSON)', extensions: ['json'] }],
    properties: ['openFile' as const]
  };
  const choice = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  const file = choice.filePaths[0];
  if (choice.canceled || !file) return { canceled: true };
  try {
    if ((await stat(file)).size > 1024 * 1024) return { canceled: false, data: null };
    return { canceled: false, data: JSON.parse(await readFile(file, 'utf8')) as unknown };
  } catch {
    return { canceled: false, data: null };
  }
}

function start(): void {
  const dataDir = app.getPath('userData');
  initLogger(path.join(dataDir, 'logs'));
  const databaseFile = path.join(dataDir, 'mago.db');
  db = openDatabase(databaseFile);

  const session = new SessionStore();
  const auth = new LocalAuthProvider(db);
  // "Manter-me conectado": o token fica cifrado pelo Windows (DPAPI) num arquivo da pasta de dados; o banco guarda só o hash dele.
  const rememberFile = path.join(dataDir, 'remembered-session.bin');
  const vault: SecretVault = {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data)
  };
  const tokenFile: TokenFile = {
    read: () => {
      try {
        return readFileSync(rememberFile);
      } catch {
        return null;
      }
    },
    write: (data) => {
      const temp = `${rememberFile}.tmp`;
      writeFileSync(temp, data, { mode: 0o600 });
      renameSync(temp, rememberFile);
    },
    remove: () => rmSync(rememberFile, { force: true })
  };
  const remembered = new RememberedSessions(db, vault, tokenFile);
  const restoredUser = remembered.restore();
  if (restoredUser) {
    session.start(restoredUser);
    log.info('Sessão mantida restaurada.');
  }
  const onboarding = new OnboardingRepo(db);
  const userData = new UserDataService(db, { dataDir, databaseFile });
  const trust = { devUrl, indexFile };

  const scanner = new Scanner({
    runner: new PowerShellRunner({ scriptsDir, hashes: __SCRIPT_HASHES__ }),
    nvidia: new NvidiaSmiProbe(),
    appVersion: __APP_VERSION__
  });
  const scan = new ScanService(scanner, new ScanRepo(db), (progress) => {
    mainWindow?.webContents.send('scan:progress', progress);
  });

  const scanRepo = new ScanRepo(db);
  const engine = new EngineService((userId) => scanRepo.latest(userId), new PrefsRepo(db));

  // Execução das otimizações (Fase 3). Uma execução que ficou "em andamento" de uma sessão anterior foi interrompida.
  const history = new HistoryRepo(db);
  const interrupted = history.markInterrupted(Date.now());
  if (interrupted > 0) log.warn(`${interrupted} execução(ões) de uma sessão anterior foi/foram marcada(s) como interrompida(s).`);
  const runner = new PowerShellRunner({ scriptsDir, hashes: __SCRIPT_HASHES__ });
  execService = new ExecutionService({
    steps: new ScriptStepRunner(runner, new ElevatedLauncher({ scriptsDir, hashes: __SCRIPT_HASHES__ }), __SCRIPT_HASHES__),
    repo: history,
    plan: (userId) => engine.plan(userId),
    scriptsDir,
    isScanBusy: () => scan.isRunning(),
    emit: (run) => {
      mainWindow?.webContents.send('exec:progress', run);
    }
  });
  const exec = execService;
  // Monitoramento em tempo real (Fase 8): só lê enquanto a página está aberta; o leitor é um script somente leitura com hash conferido.
  monitorService = new MonitorService({
    source: new PowerShellMonitorSource(runner),
    nvidia: new NvidiaSmiLiveProbe(),
    repo: new MeasurementRepo(db),
    runs: (userId) => history.list(userId, 200),
    emitSample: (sample) => {
      if (!mainWindow || mainWindow.isDestroyed()) return monitorService?.stop();
      mainWindow.webContents.send('monitor:sample', sample);
    },
    emitState: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('monitor:state', state);
    }
  });
  const monitor = monitorService;
  // Consulta à internet (Fase 9): desligada por padrão. Só este processo se conecta, e só aos endereços EXATOS de allowRules().
  // A partição sem "persist:" guarda cookies e cache só na memória; os pedidos não levam credenciais nem dado nenhum da pessoa.
  const officialSession = electronSession.fromPartition('mago-official');
  const netLog = new NetLog();
  const http = new OfficialHttp({
    log: netLog,
    fetch: (url, init) => officialSession.fetch(url, init),
    rules: allowRules(),
    userAgent: `Mago/${__APP_VERSION__} (leitor de notas oficiais; sem dados pessoais)`
  });
  const consent = new ConsentRepo(db);
  const network = new NetworkService(consent, http);
  const patchNotes = new PatchNotesService({
    http,
    cache: new PatchCacheRepo(db),
    isEnabled: (userId) => consent.enabled(userId),
    openUrl: (url) => shell.openExternal(url)
  });
  // Atualizações (Fase 10): detecta e guia. As ferramentas da Microsoft só são acionadas com a permissão da pessoa (conferida a cada chamada).
  // Fase 11: o winget também atualiza os programas, mas só depois de a pessoa ver a lista e confirmar ("Atualizar tudo").
  updatesService = new UpdatesService({
    runner,
    winget: new ExecWingetProbe(),
    toolsEnabled: (userId) => consent.toolsEnabled(userId),
    latestScan: (userId) => scanRepo.latest(userId),
    log: netLog,
    openSettings: () => shell.openExternal('ms-settings:windowsupdate'),
    upgrader: new SpawnUpgradeProcess(),
    runs: new UpgradeRunRepo(db),
    emitUpgrade: (run) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updates:upgrade-progress', run);
    }
  });
  const updates = updatesService;
  const tutorials = new TutorialService((userId) => scanRepo.latest(userId), (userId) => engine.plan(userId));
  const openExternal = (url: string) => shell.openExternal(url);

  // Modo Extremo (Etapa 5): otimização "pesada" (ReviOS + ajustes + limpeza), separada do resto, atrás de aviso e frase digitada.
  // Baixa pela mesma sessão de rede isolada (sem cookies/credenciais), confere o hash, extrai com o 7za baixado e dispara o AME.
  // Acesso de administrador embutido no build (só hashes; null = esta versão não tem administrador).
  const admin = new AdminAccess(db, isAdminCredential(__ADMIN_CREDENTIAL__) ? __ADMIN_CREDENTIAL__ : null);
  const extremeDir = path.join(dataDir, 'extreme');
  const extremeExtract: ExtractFn = (sevenZipPath, args, signal) =>
    new Promise((resolve) => {
      execFile(sevenZipPath, [...args], { windowsHide: true, timeout: 5 * 60_000, ...(signal ? { signal } : {}) }, (error, _stdout, stderr) => {
        if (!error) return resolve({ ok: true, code: 0, message: '' });
        const e = error as NodeJS.ErrnoException & { code?: number | string };
        resolve({ ok: false, code: typeof e.code === 'number' ? e.code : 1, message: (stderr?.toString() || e.message || '').split(/\r?\n/)[0]?.slice(0, 200) ?? '' });
      });
    });
  // Abre o AME num console elevado e VISÍVEL: a pessoa precisa ver a janela e, se ela pedir, apertar uma tecla; o AME reinicia sozinho.
  const extremeLaunch: LaunchConsoleFn = (exePath, args) =>
    new Promise((resolve) => {
      const quoted = args.map((a) => `'${a.replaceAll("'", "''")}'`).join(',');
      const command = `Start-Process -FilePath '${exePath.replaceAll("'", "''")}'${args.length ? ` -ArgumentList ${quoted}` : ''} -Verb RunAs`;
      execFile(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { windowsHide: true, timeout: 60_000 }, (error) => {
        if (!error) return resolve({ launched: true, message: '' });
        resolve({ launched: false, message: error instanceof Error ? error.message.split(/\r?\n/)[0] ?? 'erro' : 'erro' });
      });
    });
  const extreme = new ExtremeService({
    steps: new ScriptStepRunner(runner, new ElevatedLauncher({ scriptsDir, hashes: __SCRIPT_HASHES__ }), __SCRIPT_HASHES__),
    downloadOne: (spec, destDir, onProgress, signal) =>
      downloadPinned(
        spec,
        destDir,
        {
          fetch: async (url, init) => {
            const response = await officialSession.fetch(url, init);
            return { status: response.status, headers: { get: (n) => response.headers.get(n) }, body: response.body } satisfies DownloadResponse;
          },
          userAgent: `Mago/${__APP_VERSION__} (Modo Extremo; sem dados pessoais)`,
          onProgress: (fraction) => onProgress(Math.round(fraction * spec.sizeBytes))
        },
        signal
      ),
    extract: extremeExtract,
    launchConsole: extremeLaunch,
    downloadsDir: path.join(extremeDir, 'downloads'),
    workDir: path.join(extremeDir, 'work'),
    emit: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('extreme:progress', state);
    }
  });

  // Ferramentas (Modo Jogo, Limpeza, Instalação limpa): o mesmo executor de passos, com hash conferido e UAC só quando o passo exige.
  const toolSteps = new ScriptStepRunner(runner, new ElevatedLauncher({ scriptsDir, hashes: __SCRIPT_HASHES__ }), __SCRIPT_HASHES__);
  const boost = new GameBoostService({ runner, openProgram: (exe) => shell.openPath(exe) });
  const cleanup = new CleanupService({ steps: toolSteps });
  const apps = new WindowsAppsService({ steps: toolSteps });
  const removedApps = new RemovedAppsRepo(db);
  const media = new InstallMediaService({
    downloadOne: (spec, destDir, onProgress, signal) =>
      downloadPinned(
        spec,
        destDir,
        {
          fetch: async (url, init) => {
            const response = await officialSession.fetch(url, init);
            return { status: response.status, headers: { get: (n) => response.headers.get(n) }, body: response.body } satisfies DownloadResponse;
          },
          userAgent: `Mago/${__APP_VERSION__} (Instalação limpa; sem dados pessoais)`,
          onProgress: (fraction) => onProgress(Math.round(fraction * spec.sizeBytes))
        },
        signal
      ),
    downloadLarge: (spec, destDir, onProgress, signal) =>
      downloadLarge(
        spec,
        destDir,
        {
          fetch: async (url, init) => {
            const response = await officialSession.fetch(url, init);
            return { status: response.status, headers: { get: (n) => response.headers.get(n) }, body: response.body } satisfies DownloadResponse;
          },
          userAgent: `Mago/${__APP_VERSION__} (Instalação limpa; sem dados pessoais)`,
          onProgress
        },
        signal
      ),
    folder: path.join(app.getPath('downloads'), 'Mago'),
    toolsDir: path.join(dataDir, 'media'),
    arch: detectArch(),
    locale: app.getPreferredSystemLanguages()[0] ?? app.getLocale() ?? null,
    sha256Of: sha256OfFile,
    // O Fido (conferido) só pede o link à Microsoft: modo linha de comando, sem janela, com tempo limite.
    runFido: (fidoPath, args) =>
      new Promise((resolve) => {
        execFile(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fidoPath, ...args], { windowsHide: true, timeout: 180_000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
          const out = `${stdout?.toString() ?? ''}\n${stderr?.toString() ?? ''}`;
          resolve({ ok: !error, out, message: error ? (error.message.split(/\r?\n/)[0] ?? '').slice(0, 200) : '' });
        });
      }),
    fetchText: async (url) => {
      if (url !== MS_ISO_HASH_PAGE) throw new Error('endereço fora da lista');
      const response = await officialSession.fetch(url, { headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, credentials: 'omit' });
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      return (await response.text()).slice(0, 2_000_000);
    },
    freeBytes: async (dir) => {
      await mkdir(dir, { recursive: true });
      const s = await statfs(dir);
      return Number(s.bavail) * Number(s.bsize);
    },
    listIsos: async (dir) => (await readdir(dir).catch(() => [] as string[])).filter((f) => /\.iso$/i.test(f)),
    // Start-Process deixa o Windows pedir administrador (o Rufus exige); os argumentos vão numa string só, com o caminho entre aspas.
    launch: (exe, args) =>
      new Promise((resolve) => {
        const command = `Start-Process -FilePath '${exe.replaceAll("'", "''")}' -ArgumentList '${args.replaceAll("'", "''")}'`;
        execFile(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { windowsHide: true, timeout: 60_000 }, (error) =>
          resolve(error ? (error.message.split(/\r?\n/)[0] ?? 'erro') : '')
        );
      }),
    openPath: (target) => shell.openPath(target),
    openExternal: (url) => shell.openExternal(url),
    emit: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('media:progress', state);
    }
  });

  // Placar de FPS: o PresentMon (Intel, MIT) fixado por hash, rodado com administrador (os eventos de quadro do Windows exigem) e
  // sem janela. Ele só LÊ. O CSV fica na pasta de dados e é apagado depois de resumido.
  const fps = new FpsService(db, {
    downloadOne: (spec, destDir, onProgress) =>
      downloadPinned(spec, destDir, {
        fetch: async (url, init) => {
          const response = await officialSession.fetch(url, init);
          return { status: response.status, headers: { get: (n) => response.headers.get(n) }, body: response.body } satisfies DownloadResponse;
        },
        userAgent: `Mago/${__APP_VERSION__} (Placar de FPS; sem dados pessoais)`,
        onProgress: (fraction) => onProgress(Math.round(fraction * spec.sizeBytes))
      }),
    sha256Of: sha256OfFile,
    runElevated: (exe, args, timeoutMs) =>
      new Promise((resolve) => {
        const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;
        const command = `$p = Start-Process -FilePath ${quote(exe)} -ArgumentList ${quote(joinArgs(args))} -Verb RunAs -WindowStyle Hidden -Wait -PassThru; [Console]::Out.Write([string]$p.ExitCode)`;
        execFile(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { windowsHide: true, timeout: timeoutMs }, (error, stdout) => {
          if (error) {
            const lines = error.message.split(/\r?\n/);
            return resolve((lines.find((l) => /cancel|recus|1223/i.test(l)) ?? lines[0] ?? 'erro').slice(0, 200));
          }
          const code = String(stdout ?? '').trim();
          resolve(code === '0' || code === '' ? '' : `o PresentMon terminou com o código ${code}`);
        });
      }),
    readText: async (file) => readFile(file, 'utf8').catch(() => null),
    removeFile: async (file) => rm(file, { force: true }),
    dir: path.join(dataDir, 'fps'),
    emit: (userId, state) => {
      if (session.userId === userId && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('fps:progress', state);
    }
  });
  const fpsFiles = { save: (json: string) => saveExport(json, 'Salvar placar de FPS', 'mago-placar-fps.json'), open: openFpsFile };

  // Papel de parede do Mago (última ação da otimização): uma cópia estável na pasta de dados, que o script lê por MAGO_WALLPAPER.
  prepareWallpaper(dataDir);

  registerIpc(createHandlers({ auth, session, userData, scan, engine, exec, tutorials, monitor, network, patchNotes, updates, extreme, admin, apps, removedApps, boost, cleanup, media, fps, fpsFiles, remembered, onboarding, care: careContent, openExternal, appInfo, saveExport }), (event: IpcMainInvokeEvent) => {
    const frame = event.senderFrame;
    return (
      mainWindow !== null &&
      event.sender === mainWindow.webContents &&
      frame !== null &&
      frame === event.sender.mainFrame &&
      isTrustedUrl(frame.url, trust)
    );
  });

  if (!devUrl) Menu.setApplicationMenu(null);
  mainWindow = createMainWindow({ preload, ...trust });
  // Fechar no meio de uma alteração deixaria o Windows sem a conferência final daquela etapa: pergunta antes.
  mainWindow.on('close', (event) => {
    if (!mainWindow) return;
    const upgrading = updatesService?.isUpgrading() === true;
    if (!execService?.isBusy() && !upgrading) return;
    // Atualização de programas: o winget é um processo à parte e continua depois que o Mago fecha, mas o Mago não vai mais conferir o resultado.
    const choice = dialog.showMessageBoxSync(mainWindow, upgrading
      ? {
          type: 'warning',
          buttons: ['Continuar aqui', 'Fechar mesmo assim'],
          defaultId: 0,
          cancelId: 0,
          title: 'Atualização de programas em andamento',
          message: 'O winget está atualizando programas.',
          detail: 'Se você fechar agora, o winget pode continuar atualizando por conta própria, e o Mago não vai conferir o resultado. Um programa pode ficar com a instalação pela metade se o computador for desligado. Para conferir depois, rode "winget upgrade" em um terminal.'
        }
      : {
          type: 'warning',
          buttons: ['Continuar aqui', 'Fechar mesmo assim'],
          defaultId: 0,
          cancelId: 0,
          title: 'Otimização em andamento',
          message: 'Há uma otimização em andamento.',
          detail: 'Se você fechar agora, a etapa atual pode ficar sem a conferência final. O histórico vai registrar que a execução foi interrompida.'
        });
    if (choice === 0) event.preventDefault();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    monitorService?.stop();
  });
  // Recarregar a página ou perder o processo da interface também encerra o leitor (a página pede de novo ao abrir).
  // 'did-navigate' é só de documento: trocar de página dentro do app (#/...) não conta.
  mainWindow.webContents.on('did-navigate', () => monitorService?.stop());
  mainWindow.webContents.on('render-process-gone', () => monitorService?.stop());
  log.info(`${BRAND.name} ${__APP_VERSION__} iniciado (${process.platform} ${process.arch})`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(start).catch((error: unknown) => {
    log.error('Falha ao iniciar', error);
    dialog.showErrorBox(
      `${BRAND.name} não conseguiu iniciar`,
      error instanceof Error ? error.message : 'Erro desconhecido ao abrir o banco de dados local.'
    );
    app.quit();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    monitorService?.stop();
    db?.close();
    db = null;
  });
}
