import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ScanResult } from '../../src/shared/scan';
import { SOURCES } from '../../src/main/engine/sources';
import { NetLog } from '../../src/main/net/net-log';
import { ScriptError, type ScriptName, type ScriptRunOptions, type ScriptRunResult } from '../../src/main/scan/runner';
import { CHECK_COOLDOWN_MS, GPU_LATEST_UNAVAILABLE, UPDATE_SOURCE_NOTES, UpdatesService, WU_TIMEOUT_MS } from '../../src/main/updates/service';
import { WINGET_NO_PACKAGE_EXIT, parseWingetUpgrade, type WingetOutcome } from '../../src/main/updates/winget';
import type { UpgradeProcess, UpgradeProcessResult } from '../../src/main/updates/winget-upgrade';
import type { UpgradeRun } from '../../src/shared/updates';
import { runFixtureScan } from './helpers/scan-fixtures';

const fx = (name: string): string => readFileSync(path.resolve(import.meta.dirname, '..', 'fixtures', 'updates', name), 'utf8');
const jsonFx = (name: string): unknown => JSON.parse(fx(name));
const table = parseWingetUpgrade(fx('winget-upgrade.txt'));

type Runner = { run: Mock<(script: ScriptName, options?: ScriptRunOptions) => Promise<ScriptRunResult>> };

let scan: ScanResult;
let clock: number;
let tools: boolean;
let toolsFn: Mock<(userId: string) => boolean>;
let runner: Runner;
let wuaResponse: () => Promise<unknown>;
let winget: { present: boolean; available: () => boolean; upgrades: Mock<(signal?: AbortSignal) => Promise<WingetOutcome>> };
let log: NetLog;
let openSettings: Mock<() => Promise<void>>;
let service: UpdatesService;
let upgrader: { run: Mock<UpgradeProcess['run']> };
let emitted: UpgradeRun[];
let stored: Map<string, UpgradeRun>;
let saveRun: Mock<(userId: string, run: UpgradeRun) => void>;

/** O que o serviço precisa para a atualização em lote: um winget falso que não instala nada, e a gravação do último resultado. */
function upgradeDeps() {
  upgrader = { run: vi.fn<UpgradeProcess['run']>(async () => ({ exitCode: 0, timedOut: false, spawnError: null })) };
  emitted = [];
  stored = new Map();
  saveRun = vi.fn((userId: string, run: UpgradeRun) => void stored.set(userId, run));
  return {
    upgrader,
    runs: { save: saveRun, latest: (userId: string) => stored.get(userId) ?? null },
    emitUpgrade: (run: UpgradeRun) => void emitted.push(run)
  };
}

const run = (script: ScriptName): number => runner.run.mock.calls.filter((c) => c[0] === script).length;

beforeEach(async () => {
  ({ scan } = await runFixtureScan());
  clock = 1_791_900_000_000;
  tools = true;
  toolsFn = vi.fn(() => tools);
  wuaResponse = async () => jsonFx('wua-search.json');
  runner = {
    run: vi.fn(async (script: ScriptName) => {
      if (script === 'collect-updates.ps1') return { json: jsonFx('local-state.json'), durationMs: 1 };
      if (script === 'collect-windows-update.ps1') return { json: await wuaResponse(), durationMs: 1 };
      throw new Error(`script inesperado: ${script}`);
    })
  };
  winget = {
    present: true,
    available() {
      return this.present;
    },
    upgrades: vi.fn(async () => ({ kind: 'ok', table, exitCode: 0, bytes: 2000 }) as WingetOutcome)
  };
  log = new NetLog(() => clock);
  openSettings = vi.fn(async () => undefined);
  service = new UpdatesService({ runner, winget, toolsEnabled: toolsFn, latestScan: () => scan, log, openSettings, ...upgradeDeps(), now: () => clock });
});

describe('visão geral: só leitura local, sem rede e sem acionar ferramenta', () => {
  it('lê o estado local e NUNCA aciona a busca do Windows Update nem o winget', async () => {
    const o = await service.overview('u1');
    expect(run('collect-updates.ps1')).toBe(1);
    expect(run('collect-windows-update.ps1')).toBe(0);
    expect(winget.upgrades).not.toHaveBeenCalled();
    expect(o.local?.displayVersion).toBe('25H2');
    expect(o.local?.policies.excludeDrivers).toBe(1);
    expect(log.list()).toEqual([]); // nada foi consultado
  });

  it('com a permissão desligada, as duas verificações aparecem como "precisa de permissão"; ligada, como "ainda não verificada"', async () => {
    tools = false;
    let o = await service.overview('u1');
    expect(o.toolsEnabled).toBe(false);
    expect(o.checks['windows-update'].status).toBe('consent-required');
    expect(o.checks.winget.status).toBe('consent-required');
    tools = true;
    o = await service.overview('u1');
    expect(o.checks.winget.status).toBe('idle');
  });

  it('GPUs: versão e data do driver instalado da análise, a página oficial do fabricante e a razão de não haver "versão mais nova"', async () => {
    const o = await service.overview('u1');
    expect(o.scanAt).toBe(scan.finishedAt);
    expect(o.gpus.length).toBe(scan.gpus.length);
    for (const g of o.gpus) {
      expect(g.latestUnavailableReason).toBe(GPU_LATEST_UNAVAILABLE);
      expect(g.installedVersion).toBe(scan.gpus.find((x) => x.id === g.id)!.driverVersion.value ?? null);
      if (g.vendor === 'NVIDIA') expect(g.officialPage).toMatchObject({ id: 'nvidiaDrivers', url: SOURCES.nvidiaDrivers.url });
      if (g.vendor === 'AMD') expect(g.officialPage?.id).toBe('amdDrivers');
      if (g.vendor === 'Intel') expect(g.officialPage?.id).toBe('intelDrivers');
    }
    expect(GPU_LATEST_UNAVAILABLE).toMatch(/não consulta a versão mais nova do driver de vídeo/);
  });

  it('fabricante de GPU desconhecido: sem página inventada', async () => {
    const odd = { ...scan, gpus: scan.gpus.map((g) => ({ ...g, vendor: { ...g.vendor, value: 'Fabricante X' } })) };
    service = new UpdatesService({ runner, winget, toolsEnabled: toolsFn, latestScan: () => odd, log, openSettings, ...upgradeDeps(), now: () => clock });
    const o = await service.overview('u1');
    for (const g of o.gpus) expect(g.officialPage).toBeNull();
  });

  it('outros drivers: os 10 mais antigos que NÃO são os padrões da Microsoft, com data conhecida', async () => {
    const mk = (device: string, manufacturer: string, ageDays: number | null) => ({ device, category: 'Sistema', manufacturer, version: '1.0', dateISO: ageDays === null ? null : '2020-01-01', ageDays, inf: 'x.inf' });
    const drivers = [mk('Padrão', 'Microsoft', 7000), mk('Padrão 2', '(Standard system devices)', 6900), mk('Sem data', 'ACME', null), ...Array.from({ length: 14 }, (_, i) => mk(`Dispositivo ${i}`, 'ACME', 100 + i))];
    service = new UpdatesService({ runner, winget, toolsEnabled: toolsFn, latestScan: () => ({ ...scan, drivers }), log, openSettings, ...upgradeDeps(), now: () => clock });
    const o = await service.overview('u1');
    expect(o.driverCount).toBe(17);
    expect(o.oldestDrivers).toHaveLength(10);
    expect(o.oldestDrivers[0]!.device).toBe('Dispositivo 13');
    expect(o.oldestDrivers.map((d) => d.manufacturer)).not.toContain('Microsoft');
    expect(o.oldestDrivers.some((d) => d.device === 'Sem data')).toBe(false);
  });

  it('sem análise: GPUs e drivers vazios (nada de exemplo), e o estado local continua sendo lido', async () => {
    service = new UpdatesService({ runner, winget, toolsEnabled: toolsFn, latestScan: () => null, log, openSettings, ...upgradeDeps(), now: () => clock });
    const o = await service.overview('u1');
    expect(o).toMatchObject({ scanAt: null, gpus: [], driverCount: 0, oldestDrivers: [] });
    expect(o.local).not.toBeNull();
  });

  it('se a leitura local falha, a visão diz o motivo em vez de fingir que está tudo bem', async () => {
    runner.run.mockRejectedValueOnce(new ScriptError('integrity', 'O script collect-updates.ps1 foi alterado e não será executado.'));
    const o = await service.overview('u1');
    expect(o.local).toBeNull();
    expect(o.localError).toMatch(/foi alterado e não será executado/);
    runner.run.mockResolvedValueOnce({ json: { qualquer: 'coisa' }, durationMs: 1 });
    expect((await service.overview('u1')).localError).toMatch(/formato inesperado/);
  });

  it('inclui as fontes oficiais em que a tela se apoia, todas do catálogo', async () => {
    const o = await service.overview('u1');
    expect(o.sources).toHaveLength(UPDATE_SOURCE_NOTES.length);
    for (const n of o.sources) expect(Object.values(SOURCES)).toContain(n.source);
    expect(o.sources.map((n) => n.source.id).sort()).toEqual(['msLaunchSettings', 'msWin32QuickFix', 'msWindowsUpdateFaq', 'msWingetSource', 'msWingetUpgrade', 'msWuSettings', 'msWuaDriverUpdate', 'msWuaSearch']);
  });

  it('informa se o winget existe, sem executá-lo', async () => {
    winget.present = false;
    expect((await service.overview('u1')).wingetAvailable).toBe(false);
    expect(winget.upgrades).not.toHaveBeenCalled();
  });
});

describe('sem a permissão, nenhuma ferramenta é acionada', () => {
  beforeEach(() => {
    tools = false;
  });

  it.each(['windows-update', 'winget'] as const)('%s: devolve "precisa de permissão" sem rodar nada e sem registrar', async (id) => {
    const r = await service.check('u1', id);
    expect(r.status).toBe('consent-required');
    expect(winget.upgrades).not.toHaveBeenCalled();
    expect(run('collect-windows-update.ps1')).toBe(0);
    expect(log.list()).toEqual([]);
  });

  it('a permissão revogada ENTRE a conferência e a execução também impede o pedido', async () => {
    tools = true;
    toolsFn.mockReturnValueOnce(true).mockReturnValue(false); // 1ª chamada (check) liga, 2ª (antes de acionar) já desligou
    const r = await service.check('u1', 'winget');
    expect(r.status).toBe('consent-required');
    expect(winget.upgrades).not.toHaveBeenCalled();
    toolsFn.mockReset();
    toolsFn.mockReturnValueOnce(true).mockReturnValue(false);
    const w = await service.check('u1', 'windows-update');
    expect(w.status).toBe('consent-required');
    expect(run('collect-windows-update.ps1')).toBe(0);
  });
});

describe('programas (winget)', () => {
  it('lista os programas com versão instalada, disponível e o comando para a PESSOA rodar (o Mago nunca o executa)', async () => {
    const r = await service.check('u1', 'winget');
    expect(r.status).toBe('ok');
    expect(r.winget).toHaveLength(10);
    expect(r.winget[0]).toEqual({ name: '7-Zip 23.01 (x64)', id: '7zip.7zip', installed: '23.01', available: '26.04', command: 'winget upgrade --id 7zip.7zip --source winget' });
    for (const w of r.winget) expect(w.command).toBe(`winget upgrade --id ${w.id} --source winget`);
    expect(winget.upgrades).toHaveBeenCalledTimes(1);
    expect(r.notes.join(' ')).toMatch(/catálogo "winget"/);
    expect(r.notes.join(' ')).toMatch(/Microsoft Store/);
    expect(r.notes.join(' ')).toMatch(/só executa um comando do winget quando você clica em "Atualizar tudo" ou no ▶ de uma linha e confirma/);
  });

  it('registra a chamada (comando, resultado, tamanho) no registro de consultas', async () => {
    await service.check('u1', 'winget');
    expect(log.list()).toEqual([{ at: clock, kind: 'tool', url: 'winget upgrade --source winget --disable-interactivity', outcome: 'ok', status: 0, bytes: 2000, error: null }]);
  });

  it('"nenhum programa" vira "nenhum", com a nota de que a interpretação é do Mago', async () => {
    winget.upgrades.mockResolvedValueOnce({ kind: 'no-package', message: 'No installed package found matching input criteria.', exitCode: WINGET_NO_PACKAGE_EXIT, bytes: 53 });
    const r = await service.check('u1', 'winget');
    expect(r.status).toBe('none');
    expect(r.winget).toEqual([]);
    expect(r.notes[0]).toMatch(/interpretação é do Mago/);
    expect(r.notes[0]).toMatch(/0x8A150014/);
  });

  it.each([
    [{ kind: 'missing' } as WingetOutcome, /não foi encontrado neste computador/],
    [{ kind: 'timeout' } as WingetOutcome, /não respondeu em 2 minutos/],
    [{ kind: 'error', message: 'Falha na fonte.', exitCode: 2316632079, bytes: 10 } as WingetOutcome, /terminou com erro \(código 0x8A15000F\): Falha na fonte\./]
  ])('falha %#: "indisponível" com o motivo', async (outcome, message) => {
    winget.upgrades.mockResolvedValueOnce(outcome);
    const r = await service.check('u1', 'winget');
    expect(r.status).toBe('unavailable');
    expect(r.error).toMatch(message);
    expect(r.winget).toEqual([]);
  });

  it('erro do winget: diz que o Mago não aceita termos por você', async () => {
    winget.upgrades.mockResolvedValueOnce({ kind: 'error', message: 'x', exitCode: 1, bytes: 1 });
    expect((await service.check('u1', 'winget')).notes.join(' ')).toMatch(/o Mago não aceita termos por você/);
  });

  it('winget que falta não entra no registro de consultas (nada foi executado)', async () => {
    winget.upgrades.mockResolvedValueOnce({ kind: 'missing' });
    await service.check('u1', 'winget');
    expect(log.list()).toEqual([]);
  });

  it('o resultado fica guardado só na memória e aparece na visão geral; dentro de 1 minuto não roda de novo', async () => {
    const first = await service.check('u1', 'winget');
    clock += 10_000;
    const again = await service.check('u1', 'winget');
    expect(winget.upgrades).toHaveBeenCalledTimes(1);
    expect(again.winget).toEqual(first.winget);
    expect(again.refreshableAt).toBe(clock - 10_000 + CHECK_COOLDOWN_MS);
    const o = await service.overview('u1');
    expect(o.checks.winget.status).toBe('ok');
    expect(o.checks.winget.winget).toHaveLength(10);
    clock += CHECK_COOLDOWN_MS;
    await service.check('u1', 'winget');
    expect(winget.upgrades).toHaveBeenCalledTimes(2);
  });

  it('duas verificações ao mesmo tempo viram uma só', async () => {
    const [a, b] = await Promise.all([service.check('u1', 'winget'), service.check('u1', 'winget')]);
    expect(winget.upgrades).toHaveBeenCalledTimes(1);
    expect(a.winget).toEqual(b.winget);
  });

  it('o resultado é de cada conta (a lista de programas revela o que a pessoa usa)', async () => {
    await service.check('u1', 'winget');
    const other = await service.overview('u2');
    expect(other.checks.winget.status).toBe('idle');
    expect(other.checks.winget.winget).toEqual([]);
  });
});

describe('Windows Update (só a busca)', () => {
  it('lista drivers e atualizações pendentes, só metadados, e diz que o Mago não baixa nem instala nada', async () => {
    const r = await service.check('u1', 'windows-update');
    expect(r.status).toBe('ok');
    expect(r.windowsUpdate.map((u) => u.kind)).toEqual(['driver', 'driver', 'software']);
    expect(run('collect-windows-update.ps1')).toBe(1);
    expect(runner.run.mock.calls.find((c) => c[0] === 'collect-windows-update.ps1')![1]).toMatchObject({ timeoutMs: WU_TIMEOUT_MS });
    expect(r.notes.join(' ')).toMatch(/não baixa nem instala nada/);
    expect(log.list()[0]).toMatchObject({ kind: 'tool', outcome: 'ok', url: expect.stringContaining('IsInstalled=0 and IsHidden=0') });
  });

  it('com a política "não incluir drivers" ativada, a nota diz o que ela faz (sem afirmar que a busca não lista drivers)', async () => {
    const r = await service.check('u1', 'windows-update');
    const note = r.notes.find((n) => /Do not include drivers with Windows Updates/.test(n))!;
    expect(note).toMatch(/não inclui drivers junto das atualizações de qualidade/);
    expect(note).toMatch(/A busca ainda pode listar os drivers pendentes/);
    expect(note).not.toMatch(/não oferece drivers/i);
  });

  it('servidor da organização (WSUS) configurado: a nota avisa que a lista vem dele', async () => {
    const raw = jsonFx('local-state.json') as { policies: Record<string, unknown> };
    raw.policies['wsusConfigured'] = true;
    runner.run.mockImplementation(async (script: ScriptName) => ({ json: script === 'collect-updates.ps1' ? raw : await wuaResponse(), durationMs: 1 }));
    const r = await service.check('u1', 'windows-update');
    expect(r.notes[0]).toMatch(/servidor de atualizações da organização/);
  });

  it('nada pendente: "nenhuma", sem inventar item', async () => {
    wuaResponse = async () => ({ ok: true, error: null, hresult: null, resultCode: 2, updates: [] });
    const r = await service.check('u1', 'windows-update');
    expect(r.status).toBe('none');
    expect(r.windowsUpdate).toEqual([]);
  });

  it('o Windows recusa a busca (ex.: serviço desativado): "indisponível" com a mensagem e o código do Windows', async () => {
    wuaResponse = async () => ({ ok: false, error: 'O serviço não pode ser iniciado.', hresult: '0x80070422', resultCode: null, updates: [] });
    const r = await service.check('u1', 'windows-update');
    expect(r.status).toBe('unavailable');
    expect(r.error).toBe('O Windows não conseguiu procurar atualizações (0x80070422): O serviço não pode ser iniciado.');
    expect(log.list()[0]).toMatchObject({ outcome: 'error' });
  });

  it('a busca que passa do prazo é interrompida com mensagem clara; erro inesperado não vaza detalhes', async () => {
    wuaResponse = async () => {
      throw new ScriptError('timeout', 'O script collect-windows-update.ps1 excedeu o tempo limite.');
    };
    expect((await service.check('u1', 'windows-update')).error).toBe('A busca do Windows Update passou de 4 minutos e foi interrompida.');
    clock += CHECK_COOLDOWN_MS;
    wuaResponse = async () => {
      throw new Error('C:\\segredo\\mago.db travou');
    };
    const r = await service.check('u1', 'windows-update');
    expect(r.status).toBe('unavailable');
    expect(JSON.stringify(r.error)).not.toMatch(/segredo|mago\.db/);
  });

  it('script adulterado: a mensagem de integridade chega à tela e nada é executado', async () => {
    wuaResponse = async () => {
      throw new ScriptError('integrity', 'O script collect-windows-update.ps1 foi alterado e não será executado.');
    };
    expect((await service.check('u1', 'windows-update')).error).toMatch(/foi alterado e não será executado/);
  });

  it('cancelar interrompe a busca em andamento e não vira erro nem resultado guardado', async () => {
    let release!: () => void;
    runner.run.mockImplementation(async (script: ScriptName, options?: ScriptRunOptions) => {
      if (script === 'collect-updates.ps1') return { json: jsonFx('local-state.json'), durationMs: 1 };
      await new Promise<void>((resolve, reject) => {
        release = resolve;
        options?.signal?.addEventListener('abort', () => reject(new ScriptError('cancelled', 'Análise cancelada.')));
      });
      return { json: {}, durationMs: 1 };
    });
    const pending = service.check('u1', 'windows-update');
    await vi.waitFor(() => expect(run('collect-windows-update.ps1')).toBe(1));
    expect((await service.overview('u1')).checks['windows-update'].status).toBe('running');
    service.cancel();
    const r = await pending;
    expect(r.status).toBe('idle');
    expect(r.error).toBe('Verificação cancelada.');
    expect(log.list()).toEqual([]);
    expect((await service.overview('u1')).checks['windows-update'].status).toBe('idle');
    release?.();
  });
});

describe('guiar sem instalar', () => {
  it('abrir o Windows Update usa só o endereço fixo do Mago (pedido pela interface sem argumentos)', async () => {
    await service.openWindowsUpdate();
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(openSettings).toHaveBeenCalledWith();
  });

  it('sair da conta esquece os resultados e interrompe o que estava rodando', async () => {
    await service.check('u1', 'winget');
    service.clear();
    expect((await service.overview('u1')).checks.winget.status).toBe('idle');
  });

  it('sem a confirmação do "Atualizar tudo", o serviço não tem caminho que baixe ou instale: só chama os dois scripts de leitura e o winget de listagem', async () => {
    await service.check('u1', 'winget');
    await service.check('u1', 'windows-update');
    await service.overview('u1');
    const scripts = new Set(runner.run.mock.calls.map((c) => c[0]));
    expect([...scripts].sort()).toEqual(['collect-updates.ps1', 'collect-windows-update.ps1']);
    expect(Object.keys(winget).sort()).toEqual(['available', 'present', 'upgrades']);
    await service.upgradePreview('u1'); // ver a lista também não instala
    expect(upgrader.run).not.toHaveBeenCalled();
  });
});

/* ───────── "Atualizar tudo" (winget upgrade --all) ───────── */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PREVIEW_TTL_MS = 15 * 60_000;

/** A saída que o winget real escreve para cada programa (mensagens lidas dos recursos do winget 1.29; "Found" é o texto em inglês). */
function okBlock(index: number, total: number, name: string, id: string, version: string): string[] {
  return [
    `(${index}/${total}) Found ${name} [${id}] Version ${version}`,
    'This application is licensed to you by its owner.',
    'Microsoft is not responsible for, nor does it grant any licenses to, third-party packages.',
    'Downloading https://example.invalid/pacote.exe',
    '  ██████████████████████████████  2.00 MB / 2.00 MB',
    'Successfully verified installer hash',
    'Starting package install...',
    'Successfully installed'
  ];
}

const FAKE_ARGS_UNSAFE = ['--force', '--uninstall-previous', '--include-unknown', '--silent', '--accept-source-agreements', 'uninstall'];

describe('"Atualizar tudo": a lista e a confirmação', () => {
  it('sem a permissão das ferramentas, não lista, não roda e não registra nada', async () => {
    tools = false;
    const preview = await service.upgradePreview('u1');
    expect(preview.unavailableReason).toMatch(/permissão/);
    expect(preview.packages).toEqual([]);
    expect(winget.upgrades).not.toHaveBeenCalled();
    expect(upgrader.run).not.toHaveBeenCalled();
    expect(log.list()).toEqual([]);
  });

  it('winget ausente: explica como obter pela documentação oficial e não executa nada', async () => {
    winget.present = false;
    const preview = await service.upgradePreview('u1');
    expect(preview.unavailableReason).toMatch(/winget não foi encontrado/);
    expect(preview.notes.join(' ')).toContain(SOURCES.msWingetUpgrade.url);
    expect(preview.notes.join(' ')).toMatch(/Instalador de Aplicativo/);
    expect(winget.upgrades).not.toHaveBeenCalled();
    expect(upgrader.run).not.toHaveBeenCalled();
  });

  it('lista os programas com uma listagem NOVA (ignora o intervalo mínimo), sem instalar, e mostra o comando exato', async () => {
    await service.check('u1', 'winget');
    expect(winget.upgrades).toHaveBeenCalledTimes(1);
    clock += 1000; // dentro do intervalo mínimo de 1 minuto
    const preview = await service.upgradePreview('u1');
    expect(winget.upgrades).toHaveBeenCalledTimes(2);
    expect(preview.unavailableReason).toBeNull();
    expect(preview.previewId).toMatch(UUID_RE);
    expect(preview.packages).toHaveLength(10);
    expect(preview.packages[0]).toEqual({ id: '7zip.7zip', name: '7-Zip 23.01 (x64)', installed: '23.01', available: '26.04' });
    expect(preview.command).toBe('winget upgrade --all --source winget --disable-interactivity');
    expect(preview.command).not.toMatch(/accept/);
    expect(preview.notes.join(' ')).toMatch(/Microsoft Store/);
    expect(preview.notes.join(' ')).toMatch(/não desinstala/);
    expect(upgrader.run).not.toHaveBeenCalled();
  });

  it('nenhum programa com atualização: diz que não há o que atualizar e não oferece confirmação', async () => {
    winget.upgrades.mockResolvedValueOnce({ kind: 'no-package', message: 'No installed package found matching input criteria.', exitCode: WINGET_NO_PACKAGE_EXIT, bytes: 53 });
    const preview = await service.upgradePreview('u1');
    expect(preview.unavailableReason).toMatch(/Nenhum programa/);
    expect(preview.packages).toEqual([]);
    expect(service.upgradeStart('u1', { previewId: preview.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('o winget falhou ao listar: o motivo chega à tela e não há confirmação possível', async () => {
    winget.upgrades.mockResolvedValueOnce({ kind: 'error', message: 'Falha na fonte.', exitCode: 2316632079, bytes: 10 });
    const preview = await service.upgradePreview('u1');
    expect(preview.unavailableReason).toMatch(/0x8A15000F/);
    expect(preview.packages).toEqual([]);
  });

  it('a listagem desta chamada atualiza o que a verificação comum mostra na visão geral', async () => {
    await service.upgradePreview('u1');
    expect((await service.overview('u1')).checks.winget.winget).toHaveLength(10);
  });
});

describe('Atualizar UM programa (o ▶ da linha da tabela)', () => {
  const finishedOne = async (): Promise<UpgradeRun> => {
    await vi.waitFor(() => expect(service.isUpgrading()).toBe(false));
    return service.upgradeStatus('u1')!;
  };
  /** Depois da execução, a listagem de novo já não traz estes ids. */
  const queueWithout = (...gone: string[]) => {
    const rows = table.items.filter((i) => !gone.includes(i.id));
    winget.upgrades.mockResolvedValueOnce({ kind: 'ok', table: { headerFound: true, items: rows, skipped: 0 }, exitCode: 0, bytes: 100 });
  };
  const confirm = (previewId: string, accept = false) => service.upgradeStart('u1', { previewId, acceptPackageAgreements: accept });

  it('a lista traz só o programa pedido, com o comando "--id <id> --exact", e nada roda antes da confirmação', async () => {
    const preview = await service.upgradePreview('u1', 'Git.Git');
    expect(preview.unavailableReason).toBeNull();
    expect(preview.target).toBe('Git.Git');
    expect(preview.packages).toEqual([{ id: 'Git.Git', name: 'Git', installed: '2.55.0.2', available: '2.55.0.5' }]);
    expect(preview.command).toBe('winget upgrade --id Git.Git --exact --source winget --disable-interactivity');
    expect(preview.command).not.toMatch(/--all|accept/);
    expect(preview.notes.join(' ')).toMatch(/Só este programa/);
    expect(preview.notes.join(' ')).not.toMatch(/comando em lote/);
    expect(preview.notes.join(' ')).toMatch(/não desinstala/);
    expect(winget.upgrades).toHaveBeenCalledTimes(1); // uma listagem NOVA, só para confirmar que o programa ainda está lá
    expect(upgrader.run).not.toHaveBeenCalled();
    expect(log.list()).toHaveLength(1); // a própria listagem; nenhuma instalação
  });

  it('"Atualizar tudo" continua sem alvo: target null e o comando em lote', async () => {
    const preview = await service.upgradePreview('u1');
    expect(preview.target).toBeNull();
    expect(preview.command).toBe('winget upgrade --all --source winget --disable-interactivity');
    expect(preview.packages).toHaveLength(10);
  });

  it('um programa que não está (mais) na lista do winget é recusado, e o id é conferido com maiúsculas e minúsculas, como o --exact faz', async () => {
    for (const id of ['Nao.Existe', 'git.git']) {
      const preview = await service.upgradePreview('u1', id);
      expect(preview.unavailableReason, id).toMatch(/não aparece mais na lista/);
      expect(preview.packages).toEqual([]);
      expect(confirm(preview.previewId)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
    expect(upgrader.run).not.toHaveBeenCalled();
  });

  it('um identificador estranho (opção, espaço, ponto e vírgula) é recusado pelo serviço, sem listar nada nem montar comando', async () => {
    for (const id of ['--all', '-e', 'Git.Git ', 'a b', 'a;calc', '', 'x'.repeat(200)]) {
      const preview = await service.upgradePreview('u1', id);
      expect(preview.unavailableReason, JSON.stringify(id)).toBe('Identificador de programa inválido.');
      expect(preview.packages).toEqual([]);
      expect(preview.command).toBe('winget upgrade --all --source winget --disable-interactivity'); // o comando padrão, que nunca roda sem confirmação
    }
    expect(winget.upgrades).not.toHaveBeenCalled();
    expect(upgrader.run).not.toHaveBeenCalled();
  });

  it('sem a permissão, sem o winget ou com outra operação em andamento: nada é listado nem executado, com o programa pedido ou não', async () => {
    tools = false;
    expect((await service.upgradePreview('u1', 'Git.Git')).unavailableReason).toMatch(/permissão/);
    tools = true;
    winget.present = false;
    expect((await service.upgradePreview('u1', 'Git.Git')).unavailableReason).toMatch(/winget não foi encontrado/);
    expect(winget.upgrades).not.toHaveBeenCalled();
    expect(upgrader.run).not.toHaveBeenCalled();
  });

  it('só roda depois da confirmação, com "upgrade --id <id> --exact" (nunca --all) e nenhum argumento perigoso', async () => {
    const preview = await service.upgradePreview('u1', 'Git.Git');
    expect(upgrader.run).not.toHaveBeenCalled();
    queueWithout('Git.Git');
    upgrader.run.mockImplementation(async (_args, onLine) => {
      for (const l of ['Found Git [Git.Git] Version 2.55.0.5', 'Downloading https://x.example/git.exe', 'Starting package install...', 'Successfully installed']) onLine(l);
      return { exitCode: 0, timedOut: false, spawnError: null };
    });
    expect(confirm(preview.previewId).ok).toBe(true);
    const done = await finishedOne();
    expect(upgrader.run).toHaveBeenCalledTimes(1);
    const args = upgrader.run.mock.calls[0]![0];
    expect(args).toEqual(['upgrade', '--id', 'Git.Git', '--exact', '--source', 'winget', '--disable-interactivity']);
    expect(args).not.toContain('--all');
    for (const bad of FAKE_ARGS_UNSAFE) expect(args).not.toContain(bad);
    expect(done).toMatchObject({ status: 'finished', verified: true, target: 'Git.Git', command: 'winget upgrade --id Git.Git --exact --source winget --disable-interactivity', acceptedAgreements: false });
    expect(done.packages).toHaveLength(1);
    expect(done.packages[0]).toMatchObject({ id: 'Git.Git', status: 'updated' });
    expect(done.summary).toEqual({ updated: 1, failed: 0, skipped: 0 });
    expect(stored.get('u1')?.target).toBe('Git.Git');
    // o registro de consultas guarda só o comando (e a listagem da conferência), nada da saída
    expect(log.list().filter((e) => e.url.includes('--id'))).toEqual([
      { at: clock, kind: 'tool', url: 'winget upgrade --id Git.Git --exact --source winget --disable-interactivity', outcome: 'ok', status: 0, bytes: null, error: null }
    ]);
  });

  it('aceitar o contrato só acrescenta --accept-package-agreements, e o programa que continua na lista não é dado como atualizado', async () => {
    const preview = await service.upgradePreview('u1', 'Git.Git');
    upgrader.run.mockImplementation(async (_args, onLine) => {
      onLine('Found Git [Git.Git] Version 2.55.0.5');
      onLine('Installer failed with exit code: 1603');
      return { exitCode: 1, timedOut: false, spawnError: null };
    });
    expect(confirm(preview.previewId, true).ok).toBe(true); // a listagem de conferência é a padrão: o Git continua nela
    const done = await finishedOne();
    expect(upgrader.run.mock.calls[0]![0]).toEqual(['upgrade', '--id', 'Git.Git', '--exact', '--source', 'winget', '--disable-interactivity', '--accept-package-agreements']);
    expect(done.acceptedAgreements).toBe(true);
    expect(done.packages[0]).toMatchObject({ id: 'Git.Git', status: 'failed' });
    expect(done.packages[0]!.message).toMatch(/1603/);
    expect(done.summary).toEqual({ updated: 0, failed: 1, skipped: 0 });
  });

  it('o winget sem cabeçalho "(n/N)" (um programa só) também é acompanhado: o andamento mostra o programa certo', async () => {
    const preview = await service.upgradePreview('u1', 'Git.Git');
    const seen: string[] = [];
    upgrader.run.mockImplementation(async (_args, onLine) => {
      onLine('Downloading https://x.example/git.exe');
      seen.push(emitted.at(-1)?.currentId + '|' + emitted.at(-1)?.activity);
      return { exitCode: 0, timedOut: false, spawnError: null };
    });
    queueWithout('Git.Git');
    expect(confirm(preview.previewId).ok).toBe(true);
    await finishedOne();
    expect(emitted[0]).toMatchObject({ status: 'running', target: 'Git.Git', currentId: 'Git.Git' });
    expect(emitted[0]!.packages).toEqual([expect.objectContaining({ id: 'Git.Git', status: 'running' })]);
    expect(seen).toEqual(['Git.Git|Baixando o instalador: Git']);
  });

  it('a confirmação de um programa só vale uma vez e não serve para outra pessoa nem para depois de vencer', async () => {
    const preview = await service.upgradePreview('u1', 'Git.Git');
    expect(service.upgradeStart('u2', { previewId: preview.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    queueWithout('Git.Git');
    expect(confirm(preview.previewId).ok).toBe(true);
    await finishedOne();
    expect(confirm(preview.previewId)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const old = await service.upgradePreview('u1', 'Git.Git');
    clock += PREVIEW_TTL_MS + 1;
    expect(confirm(old.previewId)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(upgrader.run).toHaveBeenCalledTimes(1);
  });
});

describe('"Atualizar tudo": a execução', () => {
  let queuedAfter: string[] | null = null;
  /** O winget "instalou" estes pacotes: depois da execução, a listagem de novo já não os traz. */
  const queueAfter = (remaining: string[]) => {
    const rows = table.items.filter((i) => remaining.includes(i.id));
    winget.upgrades.mockResolvedValueOnce({ kind: 'ok', table: { headerFound: true, items: rows, skipped: 0 }, exitCode: 0, bytes: 100 });
  };
  /** Mesma coisa, mas só depois da listagem que o auxiliar "start" faz antes de confirmar (essa ainda traz a lista inteira). */
  const afterListing = (remaining: string[]) => {
    queuedAfter = remaining;
  };
  const start = async (accept = false) => {
    const preview = await service.upgradePreview('u1');
    if (queuedAfter) queueAfter(queuedAfter);
    queuedAfter = null;
    return service.upgradeStart('u1', { previewId: preview.previewId, acceptPackageAgreements: accept });
  };
  const finished = async (): Promise<UpgradeRun> => {
    await vi.waitFor(() => expect(service.isUpgrading()).toBe(false));
    return service.upgradeStatus('u1')!;
  };

  it('só roda depois da confirmação, com exatamente os argumentos de "upgrade --all" e nenhum perigoso', async () => {
    await service.upgradePreview('u1'); // só olhar a lista não roda nada
    expect(upgrader.run).not.toHaveBeenCalled();
    afterListing([]);
    const result = await start(false);
    expect(result.ok).toBe(true);
    await finished();
    expect(upgrader.run).toHaveBeenCalledTimes(1);
    const args = upgrader.run.mock.calls[0]![0];
    expect(args).toEqual(['upgrade', '--all', '--source', 'winget', '--disable-interactivity']);
    for (const bad of FAKE_ARGS_UNSAFE) expect(args).not.toContain(bad);
  });

  it('aceitar os contratos de licença só acrescenta --accept-package-agreements, e só quando a pessoa marcou', async () => {
    afterListing([]);
    await start(true);
    await finished();
    expect(upgrader.run.mock.calls[0]![0]).toEqual(['upgrade', '--all', '--source', 'winget', '--disable-interactivity', '--accept-package-agreements']);
    const run = service.upgradeStatus('u1')!;
    expect(run.acceptedAgreements).toBe(true);
    expect(run.command).toBe('winget upgrade --all --source winget --disable-interactivity --accept-package-agreements');
  });

  it('cada confirmação vale uma vez: reaproveitar o id, outro usuário ou lista vencida são recusados e nada roda', async () => {
    const preview = await service.upgradePreview('u1');
    queueAfter([]);
    expect(service.upgradeStart('u2', { previewId: preview.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(service.upgradeStart('u1', { previewId: '7c1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6', acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(upgrader.run).not.toHaveBeenCalled();
    expect(service.upgradeStart('u1', { previewId: preview.previewId, acceptPackageAgreements: false }).ok).toBe(true);
    await finished();
    expect(service.upgradeStart('u1', { previewId: preview.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(upgrader.run).toHaveBeenCalledTimes(1);

    const old = await service.upgradePreview('u1');
    clock += PREVIEW_TTL_MS + 1;
    const expired = service.upgradeStart('u1', { previewId: old.previewId, acceptPackageAgreements: false });
    expect(expired).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(!expired.ok && expired.error.message).toMatch(/expirou/);
    expect(upgrader.run).toHaveBeenCalledTimes(1);
  });

  it('a permissão revogada depois da lista impede a execução', async () => {
    const preview = await service.upgradePreview('u1');
    tools = false;
    expect(service.upgradeStart('u1', { previewId: preview.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'CONSENT_REQUIRED' } });
    expect(upgrader.run).not.toHaveBeenCalled();
  });

  it('acompanha cada programa pela saída do winget e decide o resultado pela nova listagem (atualizados, falhos e ignorados)', async () => {
    upgrader.run.mockImplementation(async (_args, onLine) => {
      for (const l of okBlock(1, 4, '7-Zip 23.01 (x64)', '7zip.7zip', '26.04')) onLine(l);
      // Git: o instalador falha
      for (const l of ['(2/4) Found Git [Git.Git] Version 2.55.0.5', 'Downloading https://example.invalid/git.exe', 'Starting package install...', 'Installer failed with exit code: 1603']) onLine(l);
      // GitHub CLI: o fabricante não permite atualizar pelo winget
      for (const l of ['(3/4) Found GitHub CLI [GitHub.cli] Version 2.102.0', 'This package cannot be upgraded using WinGet. Please use the method provided by the publisher for upgrading this package.']) onLine(l);
      for (const l of okBlock(4, 4, 'Python 3.14.5 (64-bit)', 'Python.Python.3.14', '3.14.7')) onLine(l);
      return { exitCode: 1, timedOut: false, spawnError: null };
    });
    // Depois: Git e GitHub CLI continuam na lista; o resto foi atualizado.
    afterListing(['Git.Git', 'GitHub.cli', 'Microsoft.AppInstaller', 'Microsoft.DotNet.Runtime.8', 'Microsoft.VisualStudioCode', 'Microsoft.DotNet.DesktopRuntime.8', 'Python.Launcher', 'Microsoft.WindowsTerminal']);
    await start(false);
    const run = await finished();

    const byId = Object.fromEntries(run.packages.map((p) => [p.id, p]));
    expect(byId['7zip.7zip']).toMatchObject({ status: 'updated', message: null });
    expect(byId['Python.Python.3.14']!.status).toBe('updated');
    expect(byId['Git.Git']).toMatchObject({ status: 'failed' });
    expect(byId['Git.Git']!.message).toMatch(/código 1603/);
    expect(byId['GitHub.cli']).toMatchObject({ status: 'skipped' });
    expect(byId['GitHub.cli']!.message).toMatch(/não permite atualizar este programa pelo winget/);
    // Os que o winget nem chegou a processar e continuam na lista não contam como atualizados.
    expect(byId['Microsoft.AppInstaller']!.status).toBe('skipped');
    expect(run.summary).toEqual({ updated: 2, failed: 1, skipped: 7 });
    expect(run).toMatchObject({ status: 'finished', verified: true, exitCode: 1, error: null, currentId: null, activity: null });
    expect(run.finishedAt).not.toBeNull();
    expect(run.log.some((l) => l.includes('Successfully installed'))).toBe(true);
    expect(run.log.some((l) => /[█▒░]/.test(l))).toBe(false); // barras de progresso não vão para o registro
  });

  it('um programa que o winget diz ter instalado mas continua na lista NÃO é contado como atualizado', async () => {
    upgrader.run.mockImplementation(async (_args, onLine) => {
      for (const l of okBlock(1, 1, '7-Zip 23.01 (x64)', '7zip.7zip', '26.04')) onLine(l);
      return { exitCode: 0, timedOut: false, spawnError: null };
    });
    afterListing(['7zip.7zip']); // continua com versão mais nova disponível
    await start();
    const run = await finished();
    expect(run.packages.find((p) => p.id === '7zip.7zip')!.status).not.toBe('updated');
    expect(run.packages.find((p) => p.id === '7zip.7zip')!.message).not.toBeNull();
    // quem saiu da lista sem aparecer na saída é dito como tal, em vez de "atualizado" sem explicação
    const unseen = run.packages.find((p) => p.id === 'Git.Git')!;
    expect(unseen.status).toBe('updated');
    expect(unseen.message).toMatch(/Não apareceu na saída do winget/);
  });

  it('publica o andamento: primeiro "em andamento" com a lista inteira, por último o resultado final', async () => {
    upgrader.run.mockImplementation(async (_args, onLine) => {
      expect(service.isUpgrading()).toBe(true);
      for (const l of okBlock(1, 1, '7-Zip 23.01 (x64)', '7zip.7zip', '26.04')) onLine(l);
      return { exitCode: 0, timedOut: false, spawnError: null };
    });
    afterListing(table.items.filter((i) => i.id !== '7zip.7zip').map((i) => i.id));
    const started = await start();
    expect(started.ok && started.data.status).toBe('running');
    expect(emitted[0]).toMatchObject({ status: 'running', summary: null, finishedAt: null });
    expect(emitted[0]!.packages).toHaveLength(10);
    expect(emitted[0]!.packages.every((p) => p.status === 'pending')).toBe(true);
    await finished();
    expect(emitted.at(-1)).toMatchObject({ status: 'finished', verified: true });
    expect(emitted.at(-1)!.summary).toMatchObject({ updated: 1 });
    expect(service.isUpgrading()).toBe(false);
  });

  it('uma operação por vez: segunda confirmação, nova listagem, verificação e "atualizar" ficam bloqueadas até terminar', async () => {
    let release!: () => void;
    upgrader.run.mockImplementation(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return { exitCode: 0, timedOut: false, spawnError: null };
    });
    const second = await service.upgradePreview('u1');
    const first = await service.upgradePreview('u1');
    expect(service.upgradeStart('u1', { previewId: first.previewId, acceptPackageAgreements: false }).ok).toBe(true);
    expect(service.isUpgrading()).toBe(true);

    expect(service.upgradeStart('u1', { previewId: second.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect((await service.upgradePreview('u1')).unavailableReason).toMatch(/atualização de programas em andamento/);
    const check = await service.check('u1', 'winget');
    expect(check.status).toBe('idle');
    expect(check.error).toMatch(/em andamento/);
    expect(upgrader.run).toHaveBeenCalledTimes(1);

    // enquanto roda, a tela vê o andamento
    expect(service.upgradeStatus('u1')).toMatchObject({ status: 'running' });
    queueAfter(table.items.map((i) => i.id));
    release();
    await finished();
    expect(service.isUpgrading()).toBe(false);
    // terminou: volta a poder usar
    expect(service.upgradeStart('u1', { previewId: second.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: true });
    release();
    await finished();
  });

  it('uma verificação em andamento também bloqueia o início (nada de duas operações do winget juntas)', async () => {
    const preview = await service.upgradePreview('u1');
    let release!: () => void;
    winget.upgrades.mockImplementationOnce(() => new Promise<WingetOutcome>((resolve) => (release = () => resolve({ kind: 'ok', table, exitCode: 0, bytes: 1 }))));
    clock += CHECK_COOLDOWN_MS;
    const pending = service.check('u1', 'winget');
    expect(service.upgradeStart('u1', { previewId: preview.previewId, acceptPackageAgreements: false })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    release();
    await pending;
  });

  it('registra o comando no registro de consultas (e nada da saída do winget nem dos programas)', async () => {
    afterListing([]);
    await start(true);
    await finished();
    const entries = log.list().filter((e) => e.url.includes('upgrade --all'));
    expect(entries).toEqual([
      { at: clock, kind: 'tool', url: 'winget upgrade --all --source winget --disable-interactivity --accept-package-agreements', outcome: 'ok', status: 0, bytes: null, error: null }
    ]);
  });

  it('guarda o resultado da conta e o devolve depois que o app reinicia; outra conta não o vê', async () => {
    afterListing([]);
    await start();
    const run = await finished();
    expect(saveRun).toHaveBeenCalledTimes(1);
    expect(saveRun).toHaveBeenCalledWith('u1', expect.objectContaining({ id: run.id, status: 'finished' }));
    const restarted = new UpdatesService({ runner, winget, toolsEnabled: toolsFn, latestScan: () => scan, log, openSettings, upgrader, runs: { save: saveRun, latest: (u) => stored.get(u) ?? null }, emitUpgrade: () => undefined, now: () => clock });
    expect(restarted.upgradeStatus('u1')).toMatchObject({ id: run.id, status: 'finished' });
    expect(restarted.upgradeStatus('u2')).toBeNull();
    expect(service.upgradeStatus('u2')).toBeNull();
  });

  it('depois da execução, o que a verificação mostra é a listagem NOVA (os atualizados saem dela)', async () => {
    afterListing(['Git.Git']);
    await start();
    await finished();
    const overview = await service.overview('u1');
    expect(overview.checks.winget.status).toBe('ok');
    expect(overview.checks.winget.winget.map((w) => w.id)).toEqual(['Git.Git']);
  });

  it('se a nova listagem falha, o resultado vale só pelo que a saída disse e a tela é avisada de que não foi conferido', async () => {
    upgrader.run.mockImplementation(async (_args, onLine) => {
      for (const l of okBlock(1, 2, '7-Zip 23.01 (x64)', '7zip.7zip', '26.04')) onLine(l);
      return { exitCode: 0, timedOut: false, spawnError: null };
    });
    // a listagem da pré-visualização funciona; a de depois da execução falha
    winget.upgrades.mockResolvedValueOnce({ kind: 'ok', table, exitCode: 0, bytes: 1 }).mockResolvedValueOnce({ kind: 'timeout' });
    await start();
    const run = await finished();
    expect(run.verified).toBe(false);
    expect(run.status).toBe('finished');
    expect(run.packages.find((p) => p.id === '7zip.7zip')!.status).toBe('updated');
    // o que o winget nem chegou a processar não é dado como atualizado
    expect(run.packages.find((p) => p.id === 'Git.Git')!.status).toBe('skipped');
    expect(run.packages.find((p) => p.id === 'Git.Git')!.message).toMatch(/não deu para conferir/);
  });

  it('winget que não inicia: erro claro, nenhum programa dado como atualizado, e o serviço volta a ficar livre', async () => {
    upgrader.run.mockResolvedValue({ exitCode: null, timedOut: false, spawnError: 'O winget não foi encontrado neste computador.' } satisfies UpgradeProcessResult);
    await start();
    const run = await finished();
    expect(run).toMatchObject({ status: 'error', verified: false, exitCode: null, error: 'O winget não foi encontrado neste computador.' });
    expect(run.summary!.updated).toBe(0);
    expect(winget.upgrades).toHaveBeenCalledTimes(1); // só a listagem de antes; não se confere o que nem começou
    expect(service.isUpgrading()).toBe(false);
  });

  it('passou de 90 minutos: avisa, e mesmo assim confere pela nova listagem', async () => {
    upgrader.run.mockResolvedValue({ exitCode: null, timedOut: true, spawnError: null });
    afterListing(table.items.map((i) => i.id));
    await start();
    const run = await finished();
    expect(run.error).toMatch(/90 minutos/);
    expect(run.verified).toBe(true);
    expect(winget.upgrades).toHaveBeenCalledTimes(2);
  });

  it('erro inesperado: mensagem genérica, sem vazar detalhes, e o serviço volta a ficar livre', async () => {
    upgrader.run.mockRejectedValue(new Error('C:\\segredo\\mago.db travou'));
    await start();
    const run = await finished();
    expect(run.status).toBe('error');
    expect(JSON.stringify(run)).not.toMatch(/segredo|mago\.db/);
    expect(run.summary!.updated).toBe(0);
    expect(service.isUpgrading()).toBe(false);
  });

  it('falha ao gravar o resultado não derruba a tela: o resultado continua disponível na memória', async () => {
    saveRun.mockImplementation(() => {
      throw new Error('disco cheio');
    });
    afterListing([]);
    await start();
    const run = await finished();
    expect(run.status).toBe('finished');
    expect(emitted.at(-1)!.status).toBe('finished');
  });

  it('sair da conta (clear) com a operação parada esquece o resultado em memória; o guardado na conta continua', async () => {
    afterListing([]);
    await start();
    const run = await finished();
    service.clear();
    expect(service.upgradeStatus('u1')).toMatchObject({ id: run.id }); // vem da conta, não da memória
    stored.clear();
    expect(service.upgradeStatus('u1')).toBeNull();
  });
});
