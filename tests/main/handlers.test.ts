import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { IPC_CHANNELS, PUBLIC_CHANNELS, type AppInfo } from '../../src/shared/ipc-channels';
import { LocalAuthProvider } from '../../src/main/auth/local-auth-provider';
import type { ScryptParams } from '../../src/main/auth/password';
import { openDatabase } from '../../src/main/db/database';
import { createHandlers, type HandlerDeps, type Handlers } from '../../src/main/ipc/handlers';
import { UserDataService } from '../../src/main/privacy/user-data';
import type { ExecApi } from '../../src/main/actions/service';
import type { TutorialApi } from '../../src/main/tutorials/service';
import type { MonitorApi } from '../../src/main/monitor/service';
import type { NetworkApi } from '../../src/main/net/network-service';
import type { PatchNotesApi } from '../../src/main/patchnotes/service';
import type { UpdatesApi } from '../../src/main/updates/service';
import type { ExtremeApi } from '../../src/main/extreme/service';
import type { AdminApi } from '../../src/main/auth/admin';
import type { RemovedRecord, WindowsAppsApi } from '../../src/main/tools/windows-apps';
import type { ExtremeState } from '../../src/shared/extreme';
import type { GameBoostApi } from '../../src/main/tools/game-boost';
import type { CleanupApi } from '../../src/main/tools/cleanup';
import type { InstallMediaApi } from '../../src/main/tools/install-media';
import type { FpsApi } from '../../src/main/fps/service';
import type { FpsState } from '../../src/shared/fps';
import type { RememberedSessionsApi } from '../../src/main/auth/remembered-session';
import { careContent } from '../../src/main/care/content';
import type { OnboardingApi } from '../../src/main/onboarding/repo';
import type { EngineApi } from '../../src/main/engine/service';
import { SOURCES } from '../../src/main/engine/sources';
import type { ScanApi } from '../../src/main/scan/scan-service';
import { SessionStore } from '../../src/main/session';
import type { Preferences, RecommendationPlan } from '../../src/shared/recommendations';
import type { ScanResult } from '../../src/shared/scan';
import { SETTINGS_PAGES } from '../../src/shared/settings-pages';

const FAST: ScryptParams = { N: 2 ** 10, r: 8, p: 1, keylen: 32 };
const PASSWORD = 'correct horse battery';
const PREVIEW_ID = '7c1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6';
const APP_INFO: AppInfo = {
  name: 'Mago',
  version: '0.0.0-test',
  electron: 'x',
  node: 'x',
  chrome: 'x',
  platform: 'win32 x64',
  isDev: false
};

let handlers: Handlers;
let admin: { [K in keyof AdminApi]: Mock<AdminApi[K]> };
let apps: { [K in keyof WindowsAppsApi]: Mock<WindowsAppsApi[K]> };
let removedStore: RemovedRecord[] = [];
let fps: { [K in keyof FpsApi]: Mock<FpsApi[K]> };
let fpsFiles: { save: Mock<HandlerDeps['fpsFiles']['save']>; open: Mock<HandlerDeps['fpsFiles']['open']> };
const fpsState: FpsState = { phase: 'idle', until: null, presentMonReady: true, results: [], error: null };
let extreme: { [K in keyof ExtremeApi]: Mock<ExtremeApi[K]> };
/** O fake do acesso de administrador responde com isto. */
let adminActive = false;
let session: SessionStore;
let saveExport: Mock<HandlerDeps['saveExport']>;
let scan: { start: Mock<ScanApi['start']>; cancel: Mock<ScanApi['cancel']>; latest: Mock<ScanApi['latest']>; isRunning: Mock<ScanApi['isRunning']> };
let exec: { [K in keyof ExecApi]: Mock<ExecApi[K]> };
let tutorials: { [K in keyof TutorialApi]: Mock<TutorialApi[K]> };
let monitor: { [K in keyof MonitorApi]: Mock<MonitorApi[K]> };
let network: { [K in keyof NetworkApi]: Mock<NetworkApi[K]> };
let patchNotes: { [K in keyof PatchNotesApi]: Mock<PatchNotesApi[K]> };
let updates: { [K in keyof UpdatesApi]: Mock<UpdatesApi[K]> };
let engine: { getPreferences: Mock<EngineApi['getPreferences']>; setPreferences: Mock<EngineApi['setPreferences']>; plan: Mock<EngineApi['plan']>; overclockGuide: Mock<EngineApi['overclockGuide']> };
let remembered: { [K in keyof RememberedSessionsApi]: Mock<RememberedSessionsApi[K]> };
let onboarding: { [K in keyof OnboardingApi]: Mock<OnboardingApi[K]> };
let openExternal: Mock<HandlerDeps['openExternal']>;
let boost: { [K in keyof GameBoostApi]: Mock<GameBoostApi[K]> };
let cleanup: { [K in keyof CleanupApi]: Mock<CleanupApi[K]> };

beforeEach(() => {
  const db = openDatabase(':memory:');
  session = new SessionStore();
  saveExport = vi.fn<HandlerDeps['saveExport']>(async () => ({ saved: true, path: 'C:\\temp\\dados.json' }));
  scan = {
    start: vi.fn<ScanApi['start']>(async () => ({ ok: true, data: { id: 'scan-fake' } as ScanResult })),
    cancel: vi.fn<ScanApi['cancel']>(() => true),
    latest: vi.fn<ScanApi['latest']>(() => null),
    isRunning: vi.fn<ScanApi['isRunning']>(() => false)
  };
  exec = {
    preview: vi.fn<ExecApi['preview']>(async () => ({ ok: true, data: { items: [] } as never })),
    scriptSource: vi.fn<ExecApi['scriptSource']>(async () => ({ ok: true, data: { file: 'a.ps1', sha256: 'x', source: '' } })),
    start: vi.fn<ExecApi['start']>(async () => ({ ok: true, data: { id: 'run-fake' } as never })),
    cancel: vi.fn<ExecApi['cancel']>(() => true),
    status: vi.fn<ExecApi['status']>(() => null),
    isBusy: vi.fn<ExecApi['isBusy']>(() => false),
    list: vi.fn<ExecApi['list']>(() => []),
    get: vi.fn<ExecApi['get']>(() => null),
    revert: vi.fn<ExecApi['revert']>(async () => ({ ok: true, data: { id: 'c' } as never })),
    delete: vi.fn<ExecApi['delete']>(() => ({ ok: true, data: null }))
  };
  let stored: Preferences = { goal: 'general', level: 'basic', game: null };
  engine = {
    getPreferences: vi.fn<EngineApi['getPreferences']>(() => stored),
    setPreferences: vi.fn<EngineApi['setPreferences']>((_userId, prefs) => (stored = prefs)),
    plan: vi.fn<EngineApi['plan']>(() => ({ ok: true, data: { scanId: 'x', recommendations: [] } as unknown as RecommendationPlan })),
    overclockGuide: vi.fn<EngineApi['overclockGuide']>(() => ({ ok: true, data: { sections: [] } as never }))
  };
  tutorials = {
    list: vi.fn<TutorialApi['list']>(() => ({ ok: true, data: { hasScan: false, boardLabel: null, tutorials: [] } })),
    get: vi.fn<TutorialApi['get']>(() => ({ ok: true, data: { id: 'windows.uac' } as never }))
  };
  monitor = {
    start: vi.fn<MonitorApi['start']>(async () => ({ ok: true, data: { state: { running: true } as never, latest: null, sources: [] } })),
    stop: vi.fn<MonitorApi['stop']>(() => undefined),
    isRunning: vi.fn<MonitorApi['isRunning']>(() => false),
    measure: vi.fn<MonitorApi['measure']>(async () => ({ ok: true, data: { running: true } as never })),
    cancelMeasure: vi.fn<MonitorApi['cancelMeasure']>(() => ({ running: true }) as never),
    list: vi.fn<MonitorApi['list']>(() => []),
    compare: vi.fn<MonitorApi['compare']>(() => ({ ok: true, data: { changes: [] } as never })),
    delete: vi.fn<MonitorApi['delete']>(() => ({ ok: true, data: null }))
  };
  network = {
    state: vi.fn<NetworkApi['state']>(() => ({ enabled: false, since: null, allowed: [], tools: { enabled: false, since: null, tools: [] } })),
    set: vi.fn<NetworkApi['set']>((_userId, change) => ({ enabled: change.enabled === true, since: change.enabled ? 1 : null, allowed: [], tools: { enabled: change.tools === true, since: change.tools ? 1 : null, tools: [] } })),
    log: vi.fn<NetworkApi['log']>(() => []),
    isEnabled: vi.fn<NetworkApi['isEnabled']>(() => false),
    toolsEnabled: vi.fn<NetworkApi['toolsEnabled']>(() => false)
  };
  updates = {
    overview: vi.fn<UpdatesApi['overview']>(async () => ({ toolsEnabled: false }) as never),
    check: vi.fn<UpdatesApi['check']>(async (_userId, id) => ({ id, status: 'consent-required' }) as never),
    cancel: vi.fn<UpdatesApi['cancel']>(() => undefined),
    openWindowsUpdate: vi.fn<UpdatesApi['openWindowsUpdate']>(async () => undefined),
    clear: vi.fn<UpdatesApi['clear']>(() => undefined),
    isUpgrading: vi.fn<UpdatesApi['isUpgrading']>(() => false),
    upgradePreview: vi.fn<UpdatesApi['upgradePreview']>(async () => ({ previewId: PREVIEW_ID, at: 1, packages: [], command: 'winget upgrade --all --source winget --disable-interactivity', target: null, unavailableReason: null, skippedLines: 0, notes: [] })),
    upgradeStart: vi.fn<UpdatesApi['upgradeStart']>(() => ({ ok: true, data: { id: 'r1' } as never })),
    upgradeStatus: vi.fn<UpdatesApi['upgradeStatus']>(() => null)
  };
  patchNotes = {
    catalog: vi.fn<PatchNotesApi['catalog']>(() => []),
    get: vi.fn<PatchNotesApi['get']>(async () => ({ game: { gameId: 'cs2', name: 'CS2', sources: [], noSourceNote: null }, sections: [] })),
    open: vi.fn<PatchNotesApi['open']>(async () => ({ ok: true, data: null })),
    clear: vi.fn<PatchNotesApi['clear']>(() => undefined)
  };
  remembered = {
    supported: vi.fn<RememberedSessionsApi['supported']>(() => true),
    remember: vi.fn<RememberedSessionsApi['remember']>(() => ({ ok: true, expiresAt: 123 })),
    restore: vi.fn<RememberedSessionsApi['restore']>(() => null),
    forget: vi.fn<RememberedSessionsApi['forget']>(() => undefined),
    info: vi.fn<RememberedSessionsApi['info']>(() => ({ supported: true, active: false, since: null, expiresAt: null }))
  };
  onboarding = {
    get: vi.fn<OnboardingApi['get']>(() => ({ done: false, doneAt: null, skipped: false })),
    finish: vi.fn<OnboardingApi['finish']>((_userId, skipped) => ({ done: true, doneAt: 1, skipped }))
  };
  openExternal = vi.fn<HandlerDeps['openExternal']>(async () => undefined);
  const extremeState: ExtremeState = { phase: 'intro', isElevated: null, downloads: [], defenderPresent: null, toggles: [], tweaks: [], note: null, busy: false, recipe: null, facts: null, playbook: null };
  extreme = {
    status: vi.fn<ExtremeApi['status']>(() => extremeState),
    refreshToggles: vi.fn<ExtremeApi['refreshToggles']>(async () => ({ ok: true, data: extremeState })),
    refreshRecipe: vi.fn<ExtremeApi['refreshRecipe']>(async () => ({ ok: true, data: extremeState })),
    refreshFacts: vi.fn<ExtremeApi['refreshFacts']>(async () => ({ ok: true, data: extremeState })),
    download: vi.fn<ExtremeApi['download']>(async () => ({ ok: true, data: extremeState })),
    prepareAmelioration: vi.fn<ExtremeApi['prepareAmelioration']>(async () => ({ ok: true, data: extremeState })),
    launchAmelioration: vi.fn<ExtremeApi['launchAmelioration']>(async () => ({ ok: true, data: { launched: true } })),
    applyTweaks: vi.fn<ExtremeApi['applyTweaks']>(async () => ({ ok: true, data: extremeState })),
    revertTweak: vi.fn<ExtremeApi['revertTweak']>(async () => ({ ok: true, data: extremeState }))
  };
  boost = {
    scan: vi.fn<GameBoostApi['scan']>(async () => ({ ok: true, data: { at: 1, running: [], protectedRunning: [] } })),
    close: vi.fn<GameBoostApi['close']>(async () => ({ ok: true, data: { at: 1, items: [], freedBytes: 0, reopenable: [] } })),
    reopen: vi.fn<GameBoostApi['reopen']>(async () => ({ ok: true, data: { reopened: [], failed: [] } }))
  };
  cleanup = {
    tempScan: vi.fn<CleanupApi['tempScan']>(async () => ({ ok: true, data: { targets: [], isElevated: null } })),
    tempClean: vi.fn<CleanupApi['tempClean']>(async () => ({ ok: true, data: { targets: [], freedBytes: 0, recycleEmptied: null, declined: false } })),
    deviceScan: vi.fn<CleanupApi['deviceScan']>(async () => ({ ok: true, data: { devices: [], canRemove: true, isElevated: null } })),
    deviceRemove: vi.fn<CleanupApi['deviceRemove']>(async () => ({ ok: true, data: { removed: 0, failed: 0, remaining: 0, declined: false } })),
    programList: vi.fn<CleanupApi['programList']>(async () => ({ ok: true, data: [] })),
    uninstall: vi.fn<CleanupApi['uninstall']>(async () => ({ ok: true, data: { launched: true, removed: false } })),
    programStatus: vi.fn<CleanupApi['programStatus']>(async () => ({ ok: true, data: { installed: false } })),
    leftovers: vi.fn<CleanupApi['leftovers']>(async () => ({ ok: true, data: [] })),
    cleanLeftovers: vi.fn<CleanupApi['cleanLeftovers']>(async () => ({ ok: true, data: { removed: 0, failed: [], declined: false } }))
  };
  const mediaState = { arch: 'x64' as const, rufus: { status: 'pending' as const, bytes: 0, totalBytes: 1, version: '4.16', folder: null, detail: '' }, iso: { status: 'pending' as const, bytes: 0, totalBytes: 0, language: { name: 'Brazilian Portuguese', label: 'Português (Brasil)' }, fileName: null, release: null, verified: null, detail: '' } };
  const media: InstallMediaApi = {
    state: vi.fn<InstallMediaApi['state']>(async () => ({ ok: true, data: mediaState })),
    downloadRufus: vi.fn<InstallMediaApi['downloadRufus']>(async () => ({ ok: true, data: mediaState })),
    downloadIso: vi.fn<InstallMediaApi['downloadIso']>(async () => ({ ok: true, data: mediaState })),
    cancelIso: vi.fn<InstallMediaApi['cancelIso']>(() => ({ ok: true, data: mediaState })),
    openRufus: vi.fn<InstallMediaApi['openRufus']>(async () => ({ ok: true, data: { opened: true } })),
    openFolder: vi.fn<InstallMediaApi['openFolder']>(async () => ({ ok: true, data: { opened: true } })),
    openLink: vi.fn<InstallMediaApi['openLink']>(async () => ({ ok: true, data: { opened: true } }))
  };
  admin = {
    status: vi.fn<AdminApi['status']>(() => ({ configured: true, active: adminActive, since: adminActive ? 1 : null, owner: false, via: adminActive ? 'password' : null })),
    isAdmin: vi.fn<AdminApi['isAdmin']>(() => adminActive),
    unlock: vi.fn<AdminApi['unlock']>(async () => ({ ok: true, data: { configured: true, active: true, since: 1, owner: false, via: 'password' } })),
    lock: vi.fn<AdminApi['lock']>(() => ({ configured: true, active: false, since: null, owner: false, via: null })),
    ownerOn: vi.fn<AdminApi['ownerOn']>(() => ({ ok: true, data: { configured: true, active: true, since: 1, owner: true, via: 'owner' } }))
  };
  removedStore = [];
  apps = {
    scan: vi.fn<WindowsAppsApi['scan']>(async () => ({ ok: true, data: [{ id: 'clipchamp', label: 'Clipchamp', what: 'Editor', advice: 'pouco-usado', note: null }] })),
    remove: vi.fn<WindowsAppsApi['remove']>(async (ids) => ({ ok: true, data: { result: { removed: [...ids], failed: [] }, records: ids.map((id) => ({ id, label: id, fullName: id + '_1.0_x64__abc', family: id + '_abc', location: 'C:\\Program Files\\WindowsApps\\' + id, removedAt: 1 })) } })),
    restore: vi.fn<WindowsAppsApi['restore']>(async () => ({ ok: true, data: { restored: true, notStaged: false } }))
  };
  fps = {
    state: vi.fn<FpsApi['state']>(async () => fpsState),
    measure: vi.fn<FpsApi['measure']>(async (_u, input) => ({ ok: true, data: { id: 'aaaaaaaa-0000', label: input.label, at: 1, app: 'Game.exe', frames: 6000, seconds: 60, avgFps: 100, low1Fps: 70, low01Fps: 50, medianMs: 10, p99Ms: 14.3 } })),
    remove: vi.fn<FpsApi['remove']>(async () => fpsState),
    exportFile: vi.fn<FpsApi['exportFile']>(() => ({ mago: 'placar-fps', v: 1, results: [] })),
    importFile: vi.fn<FpsApi['importFile']>(async () => ({ ok: true, data: { added: 2, state: fpsState } }))
  };
  fpsFiles = {
    save: vi.fn<HandlerDeps['fpsFiles']['save']>(async () => ({ saved: true, path: 'C:\\placar.json' })),
    open: vi.fn<HandlerDeps['fpsFiles']['open']>(async () => ({ canceled: false, data: { mago: 'placar-fps' } }))
  };
  handlers = createHandlers({
    admin,
    apps,
    fps,
    fpsFiles,
    removedApps: { list: () => removedStore, add: (_u, r) => void (removedStore = [...r, ...removedStore]), remove: (_u, f) => void (removedStore = removedStore.filter((x) => x.fullName !== f)) },
    boost,
    cleanup,
    media,
    auth: new LocalAuthProvider(db, { params: FAST }),
    session,
    userData: new UserDataService(db, { dataDir: 'C:\\dados', databaseFile: 'C:\\dados\\mago.db' }),
    scan,
    engine,
    exec,
    tutorials,
    monitor,
    network,
    patchNotes,
    updates,
    extreme,
    remembered,
    onboarding,
    care: careContent,
    openExternal,
    appInfo: () => APP_INFO,
    saveExport
  });
});

const signUp = () =>
  handlers['auth:register']({ email: 'Ana@Exemplo.com ', displayName: ' Ana ', password: PASSWORD });

describe('proteção por sessão', () => {
  it('todo canal fora da lista pública recusa quem não está logado', async () => {
    const privateChannels = IPC_CHANNELS.filter((c) => !PUBLIC_CHANNELS.has(c));
    expect(privateChannels.length).toBeGreaterThan(0);
    for (const channel of privateChannels) {
      const result = await handlers[channel]({});
      expect(result.ok === false && result.error.code, channel).toBe('AUTH_REQUIRED');
    }
    expect(saveExport).not.toHaveBeenCalled();
    expect(scan.start).not.toHaveBeenCalled(); // sem sessão, nenhuma análise é iniciada
    expect(scan.latest).not.toHaveBeenCalled();
    expect(engine.plan).not.toHaveBeenCalled();
    expect(engine.overclockGuide).not.toHaveBeenCalled();
    expect(engine.setPreferences).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled(); // sem sessão, nenhum endereço é aberto
    // sem sessão, NADA do módulo de execução é tocado: nem leitura, nem alteração, nem desfazer
    for (const [name, fn] of Object.entries(exec)) expect(fn, 'exec.' + name).not.toHaveBeenCalled();
    for (const [name, fn] of Object.entries(tutorials)) expect(fn, 'tutorials.' + name).not.toHaveBeenCalled();
    // nem o monitoramento: sem sessão, nenhum leitor é iniciado, nenhuma medição lida, comparada ou apagada
    for (const [name, fn] of Object.entries(monitor)) expect(fn, 'monitor.' + name).not.toHaveBeenCalled();
    // nem a rede: sem sessão, a permissão não é lida nem alterada e nenhuma nota é consultada
    for (const [name, fn] of Object.entries(network)) expect(fn, 'network.' + name).not.toHaveBeenCalled();
    for (const [name, fn] of Object.entries(patchNotes)) expect(fn, 'patchNotes.' + name).not.toHaveBeenCalled();
    // nem as atualizações: sem sessão, nada é lido, verificado ou aberto
    for (const [name, fn] of Object.entries(updates)) expect(fn, 'updates.' + name).not.toHaveBeenCalled();
  });

  it('canais públicos respondem sem sessão', async () => {
    expect((await handlers['app:info'](undefined)).ok).toBe(true);
    expect(await handlers['auth:session'](undefined)).toEqual({ ok: true, data: null });
  });
});

describe('cadastro e sessão', () => {
  it('normaliza os dados, inicia a sessão e devolve o código uma única vez', async () => {
    const result = await signUp();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.user.email).toBe('ana@exemplo.com');
    expect(result.data.user.displayName).toBe('Ana');
    expect(result.data.recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(JSON.stringify(result.data.user)).not.toContain('hash');
    const current = await handlers['auth:session'](undefined);
    expect(current.ok && current.data?.id).toBe(result.data.user.id);
  });

  it('devolve erros por campo quando os dados são inválidos', async () => {
    const result = await handlers['auth:register']({ email: 'isso-nao-e-email', displayName: 'A', password: 'curta' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('VALIDATION');
    expect(Object.keys(result.error.fields ?? {}).sort()).toEqual(['displayName', 'email', 'password']);
    expect(session.userId).toBeNull();
  });

  it('aplica a política de senha (senha comum, senha com o e-mail)', async () => {
    const common = await handlers['auth:register']({ email: 'a@b.com', displayName: 'Ana', password: 'password123' });
    expect(common.ok === false && common.error.fields?.['password']).toMatch(/comum/);
    const withEmail = await handlers['auth:register']({
      email: 'carlos.silva@x.com',
      displayName: 'Carlos',
      password: 'Carlos.Silva-2024!'
    });
    expect(withEmail.ok === false && withEmail.error.fields?.['password']).toMatch(/e-mail/);
  });

  it('login após logout, e logout encerra a sessão', async () => {
    await signUp();
    await handlers['auth:logout'](undefined);
    expect(session.userId).toBeNull();
    const bad = await handlers['auth:login']({ email: 'ana@exemplo.com', password: 'senha errada aqui' });
    expect(bad.ok).toBe(false);
    expect(session.userId).toBeNull();
    const good = await handlers['auth:login']({ email: 'ANA@exemplo.com', password: PASSWORD });
    expect(good.ok).toBe(true);
    expect(session.userId).not.toBeNull();
  });

  it('não vaza detalhes internos: payload absurdo vira erro de validação, não exceção', async () => {
    for (const payload of [undefined, null, 42, 'texto', [], { email: { $ne: null } }]) {
      const result = await handlers['auth:login'](payload);
      expect(result.ok === false && result.error.code).toBe('VALIDATION');
    }
  });
});

describe('análise do computador', () => {
  it('com sessão, inicia a análise para o usuário logado e devolve o resultado', async () => {
    const reg = await signUp();
    const result = await handlers['scan:start'](undefined);
    expect(result).toMatchObject({ ok: true, data: { id: 'scan-fake' } });
    expect(scan.start).toHaveBeenCalledWith(reg.ok ? reg.data.user.id : '');
  });

  it('consulta a última análise do próprio usuário', async () => {
    const reg = await signUp();
    scan.latest.mockReturnValueOnce({ id: 'ultima' } as ScanResult);
    expect(await handlers['scan:latest'](undefined)).toMatchObject({ ok: true, data: { id: 'ultima' } });
    expect(scan.latest).toHaveBeenCalledWith(reg.ok ? reg.data.user.id : '');
  });

  it('cancelar informa se havia algo em andamento', async () => {
    await signUp();
    scan.cancel.mockReturnValueOnce(false);
    expect(await handlers['scan:cancel'](undefined)).toEqual({ ok: true, data: { cancelled: false } });
  });

  it('sair da conta ou excluí-la cancela a análise em andamento', async () => {
    await signUp();
    await handlers['auth:logout'](undefined);
    expect(scan.cancel).toHaveBeenCalledTimes(1);
    await handlers['auth:login']({ email: 'ana@exemplo.com', password: PASSWORD });
    await handlers['privacy:delete-account']({ password: PASSWORD });
    expect(scan.cancel).toHaveBeenCalledTimes(2);
  });

  it('erro de dentro do serviço nunca vaza detalhes para a interface', async () => {
    await signUp();
    scan.start.mockRejectedValueOnce(new Error('C:\\Users\\segredo\\arquivo.txt'));
    const result = await handlers['scan:start'](undefined);
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain('segredo');
  });
});

const RUN_ID = '0b1f3a52-5d3e-4c8a-9a7b-1c2d3e4f5a6b';
const CHANGE_ID = '9f8e7d6c-5b4a-4321-8fed-cba987654321';

describe('tutoriais', () => {
  it('a lista e cada tutorial vêm do serviço, para o usuário logado', async () => {
    const reg = await signUp();
    const userId = reg.ok ? reg.data.user.id : '';
    expect(await handlers['tutorials:list'](undefined)).toMatchObject({ ok: true, data: { hasScan: false } });
    expect(tutorials.list).toHaveBeenCalledWith(userId);
    expect(await handlers['tutorials:get']({ id: 'bios.memory-profile' })).toMatchObject({ ok: true });
    expect(tutorials.get).toHaveBeenCalledWith(userId, 'bios.memory-profile');
  });

  it('recusa identificador malformado sem chegar ao serviço (nada de caminho, URL ou comando)', async () => {
    await signUp();
    for (const payload of [undefined, null, {}, { id: '' }, { id: '../x' }, { id: 'a b' }, { id: 'a;b' }, { id: 'A.B' }, { id: 'x'.repeat(61) }, { id: 42 }, { id: 'windows.uac.' }, { id: '.windows' }]) {
      const result = await handlers['tutorials:get'](payload);
      expect(result.ok === false && result.error.code, JSON.stringify(payload)).toBe('VALIDATION');
    }
    expect(tutorials.get).not.toHaveBeenCalled();
  });

  it('tutorial desconhecido devolve NOT_FOUND e erro do serviço não vaza detalhes', async () => {
    await signUp();
    tutorials.get.mockReturnValueOnce({ ok: false, error: { code: 'NOT_FOUND', message: 'Tutorial não encontrado.' } });
    expect(await handlers['tutorials:get']({ id: 'nao.existe' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    tutorials.list.mockImplementationOnce(() => {
      throw new Error('C:\\Users\\segredo\\x');
    });
    const failed = await handlers['tutorials:list'](undefined);
    expect(failed).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(failed)).not.toContain('segredo');
  });
});

describe('execução das otimizações', () => {
  const valid = { items: [{ recommendationId: 'storage.trim-off', confirmIrreversible: false, confirmCaution: false }], restorePoint: true, dryRun: false };

  it('com sessão, repassa ao serviço SOMENTE o pedido validado, junto do usuário logado', async () => {
    const reg = await signUp();
    const result = await handlers['exec:start'](valid);
    expect(result).toMatchObject({ ok: true, data: { id: 'run-fake' } });
    expect(exec.start).toHaveBeenCalledExactlyOnceWith(reg.ok ? reg.data.user.id : '', valid);
  });

  it('"confirmCaution" é opcional (padrão false) e, quando enviado, precisa ser booleano', async () => {
    await signUp();
    exec.start.mockClear();
    const withoutField = await handlers['exec:start']({ items: [{ recommendationId: 'storage.trim-off', confirmIrreversible: false }], restorePoint: true, dryRun: false });
    expect(withoutField.ok).toBe(true);
    expect(exec.start.mock.calls[0]?.[1].items[0]).toEqual({ recommendationId: 'storage.trim-off', confirmIrreversible: false, confirmCaution: false });
    const bad = await handlers['exec:start']({ items: [{ recommendationId: 'storage.trim-off', confirmIrreversible: false, confirmCaution: 'sim' }], restorePoint: true, dryRun: false });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    expect(exec.start).toHaveBeenCalledOnce();
  });

  it('recusa pedidos malformados sem chegar ao serviço (a interface não consegue enviar nada fora do formato)', async () => {
    await signUp();
    const bad: unknown[] = [
      undefined,
      null,
      'texto',
      {},
      { ...valid, items: [] },
      { ...valid, items: Array.from({ length: 21 }, (_, i) => ({ recommendationId: 'r' + i, confirmIrreversible: false })) },
      { ...valid, items: [{ recommendationId: '', confirmIrreversible: false }] },
      { ...valid, items: [{ recommendationId: 'x; calc.exe', confirmIrreversible: false }] },
      { ...valid, items: [{ recommendationId: 'a b', confirmIrreversible: false }] },
      { ...valid, items: [{ recommendationId: 'storage.trim-off' }] },
      { ...valid, items: [{ recommendationId: 'storage.trim-off', confirmIrreversible: 'sim' }] },
      { ...valid, restorePoint: 'yes' },
      { items: valid.items, restorePoint: true }
    ];
    for (const payload of bad) {
      const result = await handlers['exec:start'](payload);
      expect(result.ok === false && result.error.code, JSON.stringify(payload)).toBe('VALIDATION');
    }
    expect(exec.start).not.toHaveBeenCalled();

    // campos desconhecidos (por exemplo, um script ou argumentos) são descartados antes de chegar ao serviço
    await handlers['exec:start']({ ...valid, script: 'C:\\evil.ps1', args: ['-Mode', 'apply'] });
    expect(exec.start).toHaveBeenCalledOnce();
    expect(exec.start.mock.calls[0]?.[1]).toEqual(valid);
  });

  it('histórico e desfazer só aceitam identificadores no formato de UUID', async () => {
    await signUp();
    for (const payload of [undefined, {}, { runId: '1' }, { runId: '../../x' }, { runId: RUN_ID + 'x' }, { runId: 42 }]) {
      expect((await handlers['history:get'](payload)).ok, JSON.stringify(payload)).toBe(false);
      expect((await handlers['history:delete'](payload)).ok, JSON.stringify(payload)).toBe(false);
    }
    for (const payload of [{ runId: RUN_ID }, { changeId: CHANGE_ID }, { runId: RUN_ID, changeId: 'x' }, { runId: 'x', changeId: CHANGE_ID }]) {
      expect((await handlers['history:revert'](payload)).ok, JSON.stringify(payload)).toBe(false);
    }
    expect(exec.get).not.toHaveBeenCalled();
    expect(exec.revert).not.toHaveBeenCalled();
    expect(exec.delete).not.toHaveBeenCalled();

    expect((await handlers['history:revert']({ runId: RUN_ID, changeId: CHANGE_ID })).ok).toBe(true);
    expect(exec.revert).toHaveBeenCalledWith(expect.any(String), RUN_ID, CHANGE_ID);
  });

  it('o conteúdo do script só é pedido por ID de ação conhecido', async () => {
    await signUp();
    for (const payload of [{ actionId: '../collect-hardware.ps1' }, { actionId: 'qualquer.coisa' }, {}, null]) {
      expect((await handlers['exec:script'](payload)).ok, JSON.stringify(payload)).toBe(false);
    }
    expect(exec.scriptSource).not.toHaveBeenCalled();
    expect((await handlers['exec:script']({ actionId: 'storage.enable-trim' })).ok).toBe(true);
  });

  it('histórico inexistente devolve NOT_FOUND', async () => {
    await signUp();
    const result = await handlers['history:get']({ runId: RUN_ID });
    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('análise e execução não rodam ao mesmo tempo, e a conta não é excluída no meio de uma execução', async () => {
    await signUp();
    exec.isBusy.mockReturnValue(true);
    expect(await handlers['scan:start'](undefined)).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(scan.start).not.toHaveBeenCalled();
    const deletion = await handlers['privacy:delete-account']({ password: PASSWORD });
    expect(deletion).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(session.userId).not.toBeNull();
    exec.isBusy.mockReturnValue(false);
    expect((await handlers['scan:start'](undefined)).ok).toBe(true);
  });

  it('sair da conta pede para a execução parar antes da próxima alteração', async () => {
    await signUp();
    await handlers['auth:logout'](undefined);
    expect(exec.cancel).toHaveBeenCalledOnce();
  });

  it('erro de dentro do serviço nunca vaza detalhes para a interface', async () => {
    await signUp();
    exec.start.mockRejectedValueOnce(new Error('C:\\Users\\segredo\\x.ps1'));
    const result = await handlers['exec:start'](valid);
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain('segredo');
  });
});

describe('objetivo, nível e recomendações', () => {
  it('devolve as preferências do usuário logado e salva novas, validando os valores', async () => {
    const reg = await signUp();
    const userId = reg.ok ? reg.data.user.id : '';
    expect(await handlers['prefs:get'](undefined)).toEqual({ ok: true, data: { goal: 'general', level: 'basic', game: null } });
    expect(engine.getPreferences).toHaveBeenCalledWith(userId);

    const saved = await handlers['prefs:set']({ goal: 'gaming-fps', level: 'advanced', game: 'valorant' });
    expect(saved).toEqual({ ok: true, data: { goal: 'gaming-fps', level: 'advanced', game: 'valorant' } });
    expect(engine.setPreferences).toHaveBeenCalledWith(userId, { goal: 'gaming-fps', level: 'advanced', game: 'valorant' });
    // Trabalho e "nenhum jogo" também são perfis válidos
    expect(await handlers['prefs:set']({ goal: 'work', level: 'basic', game: null })).toEqual({ ok: true, data: { goal: 'work', level: 'basic', game: null } });
  });

  it('recusa perfil, nível ou jogo inventados e não grava nada', async () => {
    await signUp();
    const bad = [
      { goal: 'hackear', level: 'basic', game: null },
      { goal: 'general', level: 'root', game: null },
      { goal: 'general', level: 'basic' }, // sem o campo do jogo
      { goal: 'productivity', level: 'basic', game: null }, // objetivo de versões antigas: só é migrado ao ler do banco
      { goal: 'gaming-fps', level: 'basic', game: 'minecraft' },
      { goal: 'gaming-fps', level: 'basic', game: '../../x' },
      { goal: 'gaming-fps', level: 'basic', game: 'valorant; calc' },
      { goal: 'general' },
      null,
      'texto'
    ];
    for (const payload of bad) {
      const result = await handlers['prefs:set'](payload);
      expect(result.ok === false && result.error.code).toBe('VALIDATION');
    }
    expect(engine.setPreferences).not.toHaveBeenCalled();
  });

  it('o plano vem do serviço, para o usuário logado; os erros dele chegam sem vazar detalhes', async () => {
    await signUp();
    expect(await handlers['engine:plan'](undefined)).toMatchObject({ ok: true, data: { scanId: 'x' } });
    engine.plan.mockReturnValueOnce({ ok: false, error: { code: 'NO_SCAN', message: 'Ainda não há uma análise.' } });
    expect(await handlers['engine:plan'](undefined)).toMatchObject({ ok: false, error: { code: 'NO_SCAN' } });
    engine.plan.mockImplementationOnce(() => {
      throw new Error('C:\\Users\\segredo\\x');
    });
    const failed = await handlers['engine:plan'](undefined);
    expect(failed).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(failed)).not.toContain('segredo');
  });

  it('o guia de overclock vem do serviço, para o usuário logado; o nível e os erros chegam sem vazar detalhes', async () => {
    const reg = await signUp();
    expect(await handlers['oc:guide'](undefined)).toMatchObject({ ok: true });
    expect(engine.overclockGuide).toHaveBeenCalledWith(reg.ok ? reg.data.user.id : '');
    engine.overclockGuide.mockReturnValueOnce({ ok: false, error: { code: 'LEVEL_REQUIRED', message: 'Só no nível Avançado.' } });
    expect(await handlers['oc:guide'](undefined)).toMatchObject({ ok: false, error: { code: 'LEVEL_REQUIRED' } });
    engine.overclockGuide.mockImplementationOnce(() => {
      throw new Error('C:\\Users\\segredo\\x');
    });
    const failed = await handlers['oc:guide'](undefined);
    expect(failed).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(failed)).not.toContain('segredo');
  });

  it('abre SOMENTE as fontes do catálogo oficial', async () => {
    await signUp();
    const allowed = SOURCES.nvidiaRebar.url;
    expect(await handlers['app:open-external']({ url: allowed })).toEqual({ ok: true, data: null });
    expect(openExternal).toHaveBeenCalledExactlyOnceWith(allowed);
  });

  it('recusa qualquer outro endereço: de outro site, com protocolo perigoso, com parâmetro extra ou malformado', async () => {
    await signUp();
    const evil = [
      'https://evil.example/',
      'http://www.nvidia.com/en-us/drivers/',
      SOURCES.nvidiaDrivers.url + '?redirect=https://evil.example',
      SOURCES.nvidiaDrivers.url + '/',
      'file:///C:/Windows/System32/cmd.exe',
      'javascript:alert(1)',
      'ms-settings:privacy',
      'C:\\Windows\\System32\\calc.exe',
      '',
      'não é url'
    ];
    for (const url of evil) {
      const result = await handlers['app:open-external']({ url });
      expect(result.ok, url).toBe(false);
    }
    for (const payload of [undefined, null, 42, {}, { url: 7 }]) {
      expect((await handlers['app:open-external'](payload)).ok).toBe(false);
    }
    expect(openExternal).not.toHaveBeenCalled();
  });
});

describe('abrir uma página das Configurações do Windows (▶ "Abrir no Windows")', () => {
  it('exige sessão e só abre os endereços da lista fixa do Mago, pelo id', async () => {
    expect((await handlers['app:open-settings']({ page: 'game-mode' })).ok).toBe(false);
    expect(openExternal).not.toHaveBeenCalled();
    await signUp();
    for (const [page, page2] of Object.entries(SETTINGS_PAGES)) {
      openExternal.mockClear();
      expect(await handlers['app:open-settings']({ page })).toEqual({ ok: true, data: null });
      expect(openExternal, page).toHaveBeenCalledExactlyOnceWith(page2.uri);
    }
  });

  it('recusa endereço no lugar do id, id desconhecido, tipo errado e campo extra sem abrir nada', async () => {
    await signUp();
    for (const payload of [undefined, null, {}, { page: 'ms-settings:gaming-gamemode' }, { page: 'privacy' }, { page: '../x' }, { page: 5 }, { page: ['game-mode'] }, { url: 'ms-settings:windowsupdate' }, 'game-mode']) {
      const r = await handlers['app:open-settings'](payload);
      expect(r.ok, JSON.stringify(payload)).toBe(false);
    }
    expect(openExternal).not.toHaveBeenCalled();
    // campo extra: o zod descarta e só o id vale
    openExternal.mockClear();
    expect((await handlers['app:open-settings']({ page: 'startup-apps', uri: 'https://evil.example' })).ok).toBe(true);
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('ms-settings:startupapps');
  });
});

describe('privacidade', () => {
  it('resumo lista o inventário e informa que não há telemetria nem rede', async () => {
    await signUp();
    const summary = await handlers['privacy:summary'](undefined);
    expect(summary.ok).toBe(true);
    if (!summary.ok) return;
    expect(summary.data.telemetry).toBe('none');
    expect(summary.data.networkRequests).toBe('off'); // sem a chave ligada, o Mago não faz nenhuma conexão
    expect(summary.data.auditEventCount).toBeGreaterThanOrEqual(1);
    expect(summary.data.inventory.some((i) => i.id === 'account.passwordHash')).toBe(true);
  });

  it('exportação não inclui hashes nem código de recuperação', async () => {
    const reg = await signUp();
    await handlers['privacy:export'](undefined);
    expect(saveExport).toHaveBeenCalledOnce();
    const json = saveExport.mock.calls[0]?.[0] as string;
    expect(json).toContain('ana@exemplo.com');
    expect(json).not.toMatch(/scrypt\$/);
    if (reg.ok) expect(json).not.toContain(reg.data.recoveryCode.replaceAll('-', ''));
  });

  it('excluir a conta exige a senha e encerra a sessão', async () => {
    await signUp();
    const wrong = await handlers['privacy:delete-account']({ password: 'senha errada aqui' });
    expect(wrong.ok).toBe(false);
    expect(session.userId).not.toBeNull();
    const done = await handlers['privacy:delete-account']({ password: PASSWORD });
    expect(done.ok).toBe(true);
    expect(session.userId).toBeNull();
    const login = await handlers['auth:login']({ email: 'ana@exemplo.com', password: PASSWORD });
    expect(login.ok).toBe(false);
  });

  it('trocar a senha com a atual errada devolve o erro no campo currentPassword', async () => {
    await signUp();
    const result = await handlers['auth:change-password']({
      currentPassword: 'não é essa senha',
      newPassword: 'another long passphrase'
    });
    expect(result.ok === false && result.error.fields?.['currentPassword']).toBeTruthy();
  });
});

describe('monitoramento e medições', () => {
  const ID_A = '11111111-1111-4111-8111-111111111111';
  const ID_B = '22222222-2222-4222-8222-222222222222';

  it('com sessão, start e stop vão ao serviço; durante uma análise o monitoramento não começa', async () => {
    await signUp();
    const started = await handlers['monitor:start'](undefined);
    expect(started.ok).toBe(true);
    expect(monitor.start).toHaveBeenCalledTimes(1);
    expect(await handlers['monitor:stop'](undefined)).toEqual({ ok: true, data: null });
    expect(monitor.stop).toHaveBeenCalledTimes(1);

    scan.isRunning.mockReturnValue(true);
    monitor.start.mockClear();
    const busy = await handlers['monitor:start'](undefined);
    expect(!busy.ok && busy.error.code).toBe('BUSY');
    expect(monitor.start).not.toHaveBeenCalled();
  });

  it('iniciar uma análise para o monitoramento ANTES (a análise mede o computador como ele está)', async () => {
    await signUp();
    await handlers['scan:start'](undefined);
    expect(monitor.stop).toHaveBeenCalledTimes(1);
    expect(monitor.stop.mock.invocationCallOrder[0]!).toBeLessThan(scan.start.mock.invocationCallOrder[0]!);
  });

  it('sair da conta e excluir a conta também param o monitoramento', async () => {
    await signUp();
    await handlers['auth:logout'](undefined);
    expect(monitor.stop).toHaveBeenCalledTimes(1);
    await handlers['auth:login']({ email: 'ana@exemplo.com', password: PASSWORD });
    monitor.stop.mockClear();
    await handlers['privacy:delete-account']({ password: PASSWORD });
    expect(monitor.stop).toHaveBeenCalledTimes(1);
  });

  it('medir: o nome é opcional e limitado; o serviço recebe só o pedido validado e o usuário logado', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect((await handlers['monitor:measure'](undefined)).ok).toBe(true);
    expect(monitor.measure).toHaveBeenLastCalledWith(userId, undefined);
    await handlers['monitor:measure']({ label: '  antes do TRIM  ' });
    expect(monitor.measure).toHaveBeenLastCalledWith(userId, 'antes do TRIM');
    monitor.measure.mockClear();
    const tooLong = await handlers['monitor:measure']({ label: 'x'.repeat(61) });
    expect(!tooLong.ok && tooLong.error.code).toBe('VALIDATION');
    const wrongType = await handlers['monitor:measure']({ label: 42 });
    expect(!wrongType.ok && wrongType.error.code).toBe('VALIDATION');
    expect(monitor.measure).not.toHaveBeenCalled();
  });

  it('não mede durante uma análise nem durante uma otimização', async () => {
    await signUp();
    scan.isRunning.mockReturnValue(true);
    const duringScan = await handlers['monitor:measure']({});
    expect(!duringScan.ok && duringScan.error.code).toBe('BUSY');
    scan.isRunning.mockReturnValue(false);
    exec.isBusy.mockReturnValue(true);
    const duringExec = await handlers['monitor:measure']({});
    expect(!duringExec.ok && duringExec.error.code).toBe('BUSY');
    expect(monitor.measure).not.toHaveBeenCalled();
  });

  it('comparar e apagar só aceitam identificadores no formato de UUID (nada de caminho ou comando)', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect((await handlers['measurements:compare']({ beforeId: ID_A, afterId: ID_B })).ok).toBe(true);
    expect(monitor.compare).toHaveBeenCalledWith(userId, ID_A, ID_B);
    expect((await handlers['measurements:delete']({ id: ID_A })).ok).toBe(true);
    expect(monitor.delete).toHaveBeenCalledWith(userId, ID_A);
    monitor.compare.mockClear();
    monitor.delete.mockClear();
    for (const bad of [{ beforeId: '..\\..\\x', afterId: ID_B }, { beforeId: ID_A }, { beforeId: ID_A, afterId: "x'; DROP TABLE users;--" }, null, 'texto']) {
      const r = await handlers['measurements:compare'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    for (const bad of [{ id: 'abc' }, {}, { id: 42 }]) {
      const r = await handlers['measurements:delete'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    expect(monitor.compare).not.toHaveBeenCalled();
    expect(monitor.delete).not.toHaveBeenCalled();
  });

  it('listar devolve as medições do usuário logado; um erro interno nunca vaza detalhes', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    await handlers['measurements:list'](undefined);
    expect(monitor.list).toHaveBeenCalledWith(userId);
    monitor.list.mockImplementation(() => {
      throw new Error('C:\\segredo\\mago.db travou');
    });
    const failed = await handlers['measurements:list'](undefined);
    expect(!failed.ok && failed.error.code).toBe('INTERNAL');
    expect(JSON.stringify(failed)).not.toMatch(/segredo|mago\.db/);
  });
});

describe('consulta à internet e notas dos jogos', () => {
  it('a permissão: ler, ligar e desligar passam só um booleano validado, para o usuário logado', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect((await handlers['network:get'](undefined)).ok).toBe(true);
    expect(network.state).toHaveBeenCalledWith(userId);
    const on = await handlers['network:set']({ enabled: true });
    expect(on.ok && on.data.enabled).toBe(true);
    expect(network.set).toHaveBeenLastCalledWith(userId, { enabled: true });
    await handlers['network:set']({ enabled: false });
    expect(network.set).toHaveBeenLastCalledWith(userId, { enabled: false });
    network.set.mockClear();
    for (const bad of [{}, { enabled: 'sim' }, { enabled: 1 }, null, 'ligar', { enabled: true, extra: 1 }]) {
      const r = await handlers['network:set'](bad);
      // objetos com campo extra são aceitos (o campo é ignorado); o resto precisa ser recusado
      if (bad && typeof bad === 'object' && 'enabled' in bad && typeof (bad as { enabled: unknown }).enabled === 'boolean') continue;
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    expect(network.set).toHaveBeenCalledTimes(1); // só o caso com campo extra chegou ao serviço
  });

  it('o registro de consultas e o catálogo vêm do serviço; o catálogo não pede nada à rede', async () => {
    await signUp();
    await handlers['network:log'](undefined);
    await handlers['patchnotes:catalog'](undefined);
    expect(network.log).toHaveBeenCalledTimes(1);
    expect(patchNotes.catalog).toHaveBeenCalledTimes(1);
    expect(patchNotes.get).not.toHaveBeenCalled();
  });

  it('as notas: só jogo conhecido e "atualizar" booleano; o serviço recebe o usuário logado', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect((await handlers['patchnotes:get']({ gameId: 'cs2' })).ok).toBe(true);
    expect(patchNotes.get).toHaveBeenLastCalledWith(userId, 'cs2', false);
    await handlers['patchnotes:get']({ gameId: 'valorant', refresh: true });
    expect(patchNotes.get).toHaveBeenLastCalledWith(userId, 'valorant', true);
    patchNotes.get.mockClear();
    for (const bad of [{}, { gameId: 'minecraft' }, { gameId: 'cs2', refresh: 'sim' }, { gameId: 'https://evil.example' }, null]) {
      const r = await handlers['patchnotes:get'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    expect(patchNotes.get).not.toHaveBeenCalled();
  });

  it('abrir uma publicação: só identificadores (nunca endereço), no formato certo', async () => {
    await signUp();
    expect((await handlers['patchnotes:open']({ gameId: 'cs2', sourceId: 'steam-cs2', entryId: '1846018067931597' })).ok).toBe(true);
    expect(patchNotes.open).toHaveBeenCalledTimes(1);
    patchNotes.open.mockClear();
    for (const bad of [
      { gameId: 'cs2', sourceId: 'steam-cs2', entryId: 'https://evil.example' },
      { gameId: 'cs2', sourceId: 'https://evil.example', entryId: '1' },
      { gameId: 'cs2', sourceId: 'steam-cs2', entryId: '1/../../x' },
      { gameId: 'cs2', sourceId: 'STEAM CS2', entryId: '1' },
      { gameId: 'cs2', sourceId: 'steam-cs2' },
      { gameId: 'x', sourceId: 'steam-cs2', entryId: '1' }
    ]) {
      const r = await handlers['patchnotes:open'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    expect(patchNotes.open).not.toHaveBeenCalled();
  });

  it('apagar as notas guardadas vai ao serviço com o usuário logado; um erro interno não vaza detalhes', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect(await handlers['patchnotes:clear'](undefined)).toEqual({ ok: true, data: null });
    expect(patchNotes.clear).toHaveBeenCalledWith(userId);
    patchNotes.get.mockRejectedValueOnce(new Error('C:\\segredo\\mago.db travou'));
    const failed = await handlers['patchnotes:get']({ gameId: 'cs2' });
    expect(!failed.ok && failed.error.code).toBe('INTERNAL');
    expect(JSON.stringify(failed)).not.toMatch(/segredo|mago\.db/);
  });
});

describe('atualizações e permissão das ferramentas da Microsoft', () => {
  it('a permissão das ferramentas é separada: liga e desliga só o que foi pedido, validando os tipos', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    const on = await handlers['network:set']({ tools: true });
    expect(on.ok && on.data.tools.enabled).toBe(true);
    expect(network.set).toHaveBeenLastCalledWith(userId, { tools: true });
    network.set.mockClear();
    for (const bad of [{ tools: 'sim' }, { tools: 1 }, {}, { enabled: 'x', tools: true }]) {
      const r = await handlers['network:set'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    expect(network.set).not.toHaveBeenCalled();
  });

  it('desligar a permissão das ferramentas interrompe uma verificação em andamento; ligar não', async () => {
    await signUp();
    await handlers['network:set']({ tools: true });
    expect(updates.cancel).not.toHaveBeenCalled();
    await handlers['network:set']({ enabled: false });
    expect(updates.cancel).not.toHaveBeenCalled();
    await handlers['network:set']({ tools: false });
    expect(updates.cancel).toHaveBeenCalledTimes(1);
  });

  it('a visão geral e o "abrir o Windows Update" vão ao serviço; este último não aceita argumento nenhum', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect((await handlers['updates:overview'](undefined)).ok).toBe(true);
    expect(updates.overview).toHaveBeenCalledWith(userId);
    expect((await handlers['updates:open-windows-update']({ url: 'https://evil.example' })).ok).toBe(true);
    expect(updates.openWindowsUpdate).toHaveBeenCalledWith(); // o endereço é do Mago, nunca da interface
  });

  it('verificar: só "windows-update" ou "winget"; recusa qualquer outra coisa e não verifica durante uma análise', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect((await handlers['updates:check']({ id: 'winget' })).ok).toBe(true);
    expect(updates.check).toHaveBeenLastCalledWith(userId, 'winget');
    await handlers['updates:check']({ id: 'windows-update' });
    expect(updates.check).toHaveBeenLastCalledWith(userId, 'windows-update');
    updates.check.mockClear();
    for (const bad of [{}, { id: 'install' }, { id: 'winget upgrade --all' }, { id: '../x' }, { id: 5 }, null]) {
      const r = await handlers['updates:check'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    scan.isRunning.mockReturnValue(true);
    const busy = await handlers['updates:check']({ id: 'winget' });
    expect(!busy.ok && busy.error.code).toBe('BUSY');
    expect(updates.check).not.toHaveBeenCalled();
  });

  it('cancelar vai ao serviço; sair da conta e excluir a conta esquecem os resultados', async () => {
    await signUp();
    await handlers['updates:cancel'](undefined);
    expect(updates.cancel).toHaveBeenCalledTimes(1);
    await handlers['auth:logout'](undefined);
    expect(updates.clear).toHaveBeenCalledTimes(1);
    await handlers['auth:login']({ email: 'ana@exemplo.com', password: PASSWORD });
    updates.clear.mockClear();
    await handlers['privacy:delete-account']({ password: PASSWORD });
    expect(updates.clear).toHaveBeenCalledTimes(1);
  });

  it('um erro interno do serviço nunca vaza detalhes', async () => {
    await signUp();
    updates.overview.mockRejectedValueOnce(new Error('C:\\segredo\\mago.db travou'));
    const failed = await handlers['updates:overview'](undefined);
    expect(!failed.ok && failed.error.code).toBe('INTERNAL');
    expect(JSON.stringify(failed)).not.toMatch(/segredo|mago\.db/);
  });
});

describe('"Atualizar tudo" (winget upgrade --all)', () => {
  it('exige sessão nos três canais', async () => {
    for (const [channel, payload] of [
      ['updates:upgrade-preview', undefined],
      ['updates:upgrade-start', { previewId: PREVIEW_ID, acceptPackageAgreements: false }],
      ['updates:upgrade-status', undefined]
    ] as const) {
      const r = await handlers[channel](payload as never);
      expect(!r.ok && r.error.code, channel).toBe('AUTH_REQUIRED');
    }
    expect(updates.upgradePreview).not.toHaveBeenCalled();
    expect(updates.upgradeStart).not.toHaveBeenCalled();
  });

  it('a pré-visualização e o andamento vão ao serviço da conta; o início só aceita o id da lista confirmada e a escolha dos contratos', async () => {
    const registered = await signUp();
    const userId = registered.ok ? registered.data.user.id : '';
    expect((await handlers['updates:upgrade-preview'](undefined)).ok).toBe(true);
    expect(updates.upgradePreview).toHaveBeenCalledWith(userId, undefined);
    expect((await handlers['updates:upgrade-status'](undefined)).ok).toBe(true);
    expect(updates.upgradeStatus).toHaveBeenCalledWith(userId);

    const started = await handlers['updates:upgrade-start']({ previewId: PREVIEW_ID, acceptPackageAgreements: true });
    expect(started.ok).toBe(true);
    expect(updates.upgradeStart).toHaveBeenCalledWith(userId, { previewId: PREVIEW_ID, acceptPackageAgreements: true });

    updates.upgradeStart.mockClear();
    const extra = await handlers['updates:upgrade-start']({ previewId: PREVIEW_ID, acceptPackageAgreements: false, args: ['--force', '--uninstall-previous'] });
    expect(extra.ok).toBe(true);
    // Campo extra nunca chega ao serviço: a interface não escolhe argumentos do winget.
    expect(updates.upgradeStart).toHaveBeenLastCalledWith(userId, { previewId: PREVIEW_ID, acceptPackageAgreements: false });
  });

  it('recusa pedido malformado sem chamar o serviço', async () => {
    await signUp();
    for (const bad of [undefined, null, {}, { previewId: 'x', acceptPackageAgreements: true }, { previewId: PREVIEW_ID }, { previewId: PREVIEW_ID, acceptPackageAgreements: 'sim' }, { previewId: 5, acceptPackageAgreements: false }]) {
      const r = await handlers['updates:upgrade-start'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    expect(updates.upgradeStart).not.toHaveBeenCalled();
  });

  it('não atualiza durante uma análise nem durante uma otimização', async () => {
    await signUp();
    scan.isRunning.mockReturnValue(true);
    for (const run of [() => handlers['updates:upgrade-preview'](undefined), () => handlers['updates:upgrade-start']({ previewId: PREVIEW_ID, acceptPackageAgreements: false })]) {
      const r = await run();
      expect(!r.ok && r.error.code).toBe('BUSY');
    }
    scan.isRunning.mockReturnValue(false);
    exec.isBusy.mockReturnValue(true);
    for (const run of [() => handlers['updates:upgrade-preview'](undefined), () => handlers['updates:upgrade-start']({ previewId: PREVIEW_ID, acceptPackageAgreements: false })]) {
      const r = await run();
      expect(!r.ok && r.error.code).toBe('BUSY');
    }
    expect(updates.upgradePreview).not.toHaveBeenCalled();
    expect(updates.upgradeStart).not.toHaveBeenCalled();
  });

  it('com a atualização em andamento: não verifica de novo, não sai da conta e não exclui a conta', async () => {
    await signUp();
    remembered.forget.mockClear();
    updates.clear.mockClear();
    updates.isUpgrading.mockReturnValue(true);
    const check = await handlers['updates:check']({ id: 'winget' });
    expect(!check.ok && check.error.code).toBe('BUSY');
    expect(updates.check).not.toHaveBeenCalled();

    const logout = await handlers['auth:logout'](undefined);
    expect(!logout.ok && logout.error.code).toBe('BUSY');
    expect(updates.clear).not.toHaveBeenCalled();
    expect(remembered.forget).not.toHaveBeenCalled();
    const still = await handlers['updates:upgrade-status'](undefined); // continua autenticado
    expect(still.ok).toBe(true);

    const deletion = await handlers['privacy:delete-account']({ password: PASSWORD });
    expect(!deletion.ok && deletion.error.code).toBe('BUSY');

    // análise, otimização e desfazer também esperam: os instaladores usam a pasta temporária e mexem em programas
    const analysis = await handlers['scan:start'](undefined);
    expect(!analysis.ok && analysis.error.code).toBe('BUSY');
    expect(scan.start).not.toHaveBeenCalled();
    const execution = await handlers['exec:start']({ items: [{ recommendationId: 'x', confirmIrreversible: false }], restorePoint: false, dryRun: true });
    expect(!execution.ok && execution.error.code).toBe('BUSY');
    expect(exec.start).not.toHaveBeenCalled();
    const undo = await handlers['history:revert']({ runId: RUN_ID, changeId: CHANGE_ID });
    expect(!undo.ok && undo.error.code).toBe('BUSY');
    expect(exec.revert).not.toHaveBeenCalled();

    updates.isUpgrading.mockReturnValue(false);
    expect((await handlers['auth:logout'](undefined)).ok).toBe(true);
  });

  it('"updates:upgrade-preview": sem corpo lista tudo; com { packageId } passa só o id ao serviço; qualquer outra coisa é recusada antes de chegar lá', async () => {
    expect((await handlers['updates:upgrade-preview'](undefined)).ok).toBe(false); // sem sessão
    await signUp();
    updates.upgradePreview.mockClear();
    expect((await handlers['updates:upgrade-preview'](undefined)).ok).toBe(true);
    expect(updates.upgradePreview).toHaveBeenLastCalledWith(expect.any(String), undefined);
    expect((await handlers['updates:upgrade-preview']({ packageId: 'Microsoft.DotNet.Runtime.8' })).ok).toBe(true);
    expect(updates.upgradePreview).toHaveBeenLastCalledWith(expect.any(String), 'Microsoft.DotNet.Runtime.8');
    expect(updates.upgradePreview).toHaveBeenCalledTimes(2);
    for (const bad of [{ packageId: '--all' }, { packageId: '-e' }, { packageId: 'a b' }, { packageId: 'a;calc' }, { packageId: '' }, { packageId: 5 }, { packageId: 'a.b', args: ['--force'] }, { id: 'a.b' }, {}, null, 'Git.Git', ['Git.Git']]) {
      const r = await handlers['updates:upgrade-preview'](bad);
      expect(!r.ok && r.error.code, JSON.stringify(bad)).toBe('VALIDATION');
    }
    expect(updates.upgradePreview).toHaveBeenCalledTimes(2);
  });

  it('"updates:upgrade-preview" também espera uma análise ou otimização terminar', async () => {
    await signUp();
    scan.isRunning.mockReturnValueOnce(true);
    const r = await handlers['updates:upgrade-preview']({ packageId: 'Git.Git' });
    expect(!r.ok && r.error.code).toBe('BUSY');
    scan.isRunning.mockReturnValue(false);
  });

  it('o serviço pode recusar com a causa (lista expirada, permissão desligada) e a causa chega à interface', async () => {
    await signUp();
    updates.upgradeStart.mockReturnValueOnce({ ok: false, error: { code: 'NOT_FOUND', message: 'A lista expirou.' } });
    const r = await handlers['updates:upgrade-start']({ previewId: PREVIEW_ID, acceptPackageAgreements: false });
    expect(!r.ok && r.error).toMatchObject({ code: 'NOT_FOUND', message: 'A lista expirou.' });
  });
});

describe('manter-me conectado (sessão mantida)', () => {
  const credentials = { email: 'ana@exemplo.com', password: PASSWORD };

  it('"auth:remember-info" é pública e informa se o Windows oferece o cofre', async () => {
    expect(PUBLIC_CHANNELS.has('auth:remember-info')).toBe(true);
    const result = await handlers['auth:remember-info']({});
    expect(result).toEqual({ ok: true, data: { supported: true, active: false, since: null, expiresAt: null } });
  });

  it('entrar COM a opção guarda a sessão e diz que ela foi mantida', async () => {
    await signUp();
    await handlers['auth:logout']({});
    const result = await handlers['auth:login']({ ...credentials, rememberMe: true });
    expect(result.ok && result.data.remembered).toBe(true);
    expect(remembered.remember).toHaveBeenCalledTimes(1);
    expect(remembered.remember).toHaveBeenCalledWith(session.userId);
  });

  it('entrar SEM a opção não guarda nada e apaga qualquer sessão mantida antiga deste computador', async () => {
    await signUp();
    await handlers['auth:logout']({});
    remembered.forget.mockClear();
    const result = await handlers['auth:login'](credentials);
    expect(result.ok && result.data.remembered).toBe(false);
    expect(remembered.remember).not.toHaveBeenCalled();
    expect(remembered.forget).toHaveBeenCalledTimes(1);
  });

  it('se o Windows não consegue guardar a sessão, o login continua valendo e "remembered" é false', async () => {
    await signUp();
    await handlers['auth:logout']({});
    remembered.remember.mockReturnValue({ ok: false, reason: 'sem cofre' });
    const result = await handlers['auth:login']({ ...credentials, rememberMe: true });
    expect(result.ok && result.data.remembered).toBe(false);
    expect(session.userId).not.toBeNull();
  });

  it('um login com senha errada nunca guarda nem apaga a sessão mantida', async () => {
    await signUp();
    await handlers['auth:logout']({});
    remembered.forget.mockClear();
    const result = await handlers['auth:login']({ email: credentials.email, password: 'senha errada mesmo', rememberMe: true });
    expect(result.ok).toBe(false);
    expect(remembered.remember).not.toHaveBeenCalled();
    expect(remembered.forget).not.toHaveBeenCalled();
  });

  it('"rememberMe" que não é booleano é recusado', async () => {
    const result = await handlers['auth:login']({ ...credentials, rememberMe: 'sim' });
    expect(result.ok === false && result.error.code).toBe('VALIDATION');
  });

  it('sair da conta esquece a sessão mantida; cadastrar outra conta também', async () => {
    await signUp();
    remembered.forget.mockClear();
    await handlers['auth:logout']({});
    expect(remembered.forget).toHaveBeenCalledTimes(1);
    remembered.forget.mockClear();
    await handlers['auth:register']({ email: 'bia@exemplo.com', displayName: 'Bia', password: PASSWORD });
    expect(remembered.forget).toHaveBeenCalledTimes(1);
  });

  it('"auth:remember-revoke" exige sessão, esquece este computador e MANTÉM a sessão atual', async () => {
    expect((await handlers['auth:remember-revoke']({})).ok).toBe(false);
    await signUp();
    remembered.forget.mockClear();
    const result = await handlers['auth:remember-revoke']({});
    expect(result.ok).toBe(true);
    expect(remembered.forget).toHaveBeenCalledTimes(1);
    expect(session.userId).not.toBeNull();
  });

  it('trocar a senha esquece a sessão mantida (só quando a troca deu certo)', async () => {
    await signUp();
    remembered.forget.mockClear();
    const wrong = await handlers['auth:change-password']({ currentPassword: 'não é essa senha', newPassword: 'another long passphrase' });
    expect(wrong.ok).toBe(false);
    expect(remembered.forget).not.toHaveBeenCalled();
    const done = await handlers['auth:change-password']({ currentPassword: PASSWORD, newPassword: 'another long passphrase' });
    expect(done.ok).toBe(true);
    expect(remembered.forget).toHaveBeenCalledTimes(1);
  });

  it('excluir a conta esquece a sessão mantida', async () => {
    await signUp();
    remembered.forget.mockClear();
    const result = await handlers['privacy:delete-account']({ password: PASSWORD });
    expect(result.ok).toBe(true);
    expect(remembered.forget).toHaveBeenCalledTimes(1);
  });
});

describe('apresentação inicial e conteúdo de cuidados', () => {
  it('só quem está logado lê e conclui a apresentação, e o valor é validado', async () => {
    expect((await handlers['onboarding:get']({})).ok).toBe(false);
    expect((await handlers['onboarding:finish']({ skipped: false })).ok).toBe(false);
    await signUp();
    expect(await handlers['onboarding:get']({})).toEqual({ ok: true, data: { done: false, doneAt: null, skipped: false } });
    const bad = await handlers['onboarding:finish']({ skipped: 'talvez' });
    expect(bad.ok === false && bad.error.code).toBe('VALIDATION');
    const done = await handlers['onboarding:finish']({ skipped: true });
    expect(done).toMatchObject({ ok: true, data: { done: true, skipped: true } });
    expect(onboarding.finish).toHaveBeenCalledWith(session.userId, true);
  });

  it('"care:get" exige sessão e devolve as três categorias', async () => {
    expect((await handlers['care:get']({})).ok).toBe(false);
    await signUp();
    const result = await handlers['care:get']({});
    expect(result.ok && result.data.categories.map((c) => c.id)).toEqual(['practices', 'caution', 'low-impact']);
  });
});

describe('acesso de administrador e Modo Extremo', () => {
  it('admin:* exige sessão; o desbloqueio valida a entrada e só passa usuário e senha ao serviço', async () => {
    expect((await handlers['admin:status'](undefined)).ok).toBe(false);
    await signUp();
    const bad = await handlers['admin:unlock']({ user: 'dono' });
    expect(bad.ok === false && bad.error.code).toBe('VALIDATION');
    const done = await handlers['admin:unlock']({ user: ' Dono ', password: 'segredo-do-dono' });
    expect(done.ok).toBe(true);
    expect(admin.unlock).toHaveBeenCalledWith(session.userId, { user: 'dono', password: 'segredo-do-dono' });
    expect(await handlers['admin:lock'](undefined)).toMatchObject({ ok: true, data: { active: false } });
  });

  it('o Modo Extremo recebe quem é administrador conferido no processo principal (a interface não decide)', async () => {
    await signUp();
    adminActive = false;
    await handlers['extreme:apply-tweaks']({ tweakIds: ['mpo-off'], restorePoint: false, confirmPhrase: '', dryRun: true, admin: true });
    expect(extreme.applyTweaks).toHaveBeenLastCalledWith(expect.anything(), { admin: false });
    adminActive = true;
    await handlers['extreme:prepare-revios']({ confirmPhrase: 'x', mode: 'exact' });
    expect(extreme.prepareAmelioration).toHaveBeenLastCalledWith({ confirmPhrase: 'x', mode: 'exact', options: [] }, { admin: true });
    adminActive = false;
  });
});

describe('apps do Windows (Etapa 4)', () => {
  it('remover exige a confirmação; o que saiu fica guardado para reinstalar, e a tela nunca recebe a pasta do pacote', async () => {
    await signUp();
    expect((await handlers['apps:remove']({ ids: ['clipchamp'] })).ok).toBe(false);
    expect(apps.remove).not.toHaveBeenCalled();
    const r = await handlers['apps:remove']({ ids: ['clipchamp'], confirm: true });
    expect(r).toMatchObject({ ok: true, data: { removed: ['clipchamp'] } });
    const scan = await handlers['apps:scan'](undefined);
    expect(scan.ok && scan.data.removed.map((x) => x.id)).toEqual(['clipchamp']);
    expect(JSON.stringify(scan)).not.toContain('WindowsApps');
  });

  it('reinstalar só aceita um app que esta conta removeu; se o Windows apagou o pacote, abre a página na Microsoft Store', async () => {
    await signUp();
    expect((await handlers['apps:restore']({ fullName: 'Outro.App_1_x64__z' })).ok).toBe(false);
    await handlers['apps:remove']({ ids: ['clipchamp'], confirm: true });
    apps.restore.mockResolvedValueOnce({ ok: true, data: { restored: false, notStaged: true } });
    const r = await handlers['apps:restore']({ fullName: 'clipchamp_1.0_x64__abc' });
    expect(r).toEqual({ ok: true, data: { restored: false, storeOpened: true } });
    expect(openExternal).toHaveBeenLastCalledWith('ms-windows-store://pdp/?PFN=clipchamp_abc');
    const ok2 = await handlers['apps:restore']({ fullName: 'clipchamp_1.0_x64__abc' });
    expect(ok2).toEqual({ ok: true, data: { restored: true, storeOpened: false } });
  });
});

describe('placar de FPS', () => {
  it('medir exige sessão e valida o nome e os tempos (a tela não escolhe programa, pasta nem argumentos)', async () => {
    expect((await handlers['fps:measure']({ label: 'Antes' })).ok).toBe(false);
    await signUp();
    expect((await handlers['fps:measure']({ label: '   ' })).ok).toBe(false);
    expect((await handlers['fps:measure']({ label: 'Antes', seconds: 5000 })).ok).toBe(false);
    expect((await handlers['fps:measure']({ label: 'Antes', exe: 'C:\\x.exe' } as never)).ok).toBe(true);
    expect(fps.measure).toHaveBeenLastCalledWith(expect.any(String), { label: 'Antes', seconds: 60, delay: 10 });
  });

  it('salvar o placar vazio é recusado; abrir junta o arquivo; cancelar a escolha não muda nada', async () => {
    await signUp();
    expect((await handlers['fps:export'](undefined)).ok).toBe(false);
    expect(fpsFiles.save).not.toHaveBeenCalled();
    fps.exportFile.mockReturnValueOnce({ mago: 'placar-fps', v: 1, results: [{ id: 'aaaaaaaa-0000', label: 'Antes', at: 1, app: 'Game.exe', frames: 6000, seconds: 60, avgFps: 100, low1Fps: 70, low01Fps: 50, medianMs: 10, p99Ms: 14.3 }] });
    expect(await handlers['fps:export'](undefined)).toEqual({ ok: true, data: { saved: true, path: 'C:\\placar.json' } });
    expect(await handlers['fps:import'](undefined)).toMatchObject({ ok: true, data: { added: 2 } });
    expect(fps.importFile).toHaveBeenLastCalledWith(expect.any(String), { mago: 'placar-fps' });
    fpsFiles.open.mockResolvedValueOnce({ canceled: true });
    expect(await handlers['fps:import'](undefined)).toMatchObject({ ok: true, data: { added: 0 } });
    expect(fps.importFile).toHaveBeenCalledTimes(1);
  });

  it('apagar só aceita um id', async () => {
    await signUp();
    expect((await handlers['fps:delete']({ id: '../x' })).ok).toBe(false);
    expect((await handlers['fps:delete']({ id: 'aaaaaaaa-0000' })).ok).toBe(true);
  });
});
