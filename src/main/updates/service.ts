import { randomUUID } from 'node:crypto';
import { fail, ok, type Result } from '@shared/result';
import {
  CHECK_IDS,
  type CheckId,
  type CheckResult,
  type DriverRow,
  type GpuDriverGuide,
  type UpdatesOverview,
  type UpdatesSourceNote,
  type UpgradePreview,
  type UpgradeRun,
  type UpgradeStartRequest,
  type WindowsLocalState,
  WINGET_ID
} from '@shared/updates';
import type { ScanResult } from '@shared/scan';
import { SOURCES } from '../engine/sources';
import { log } from '../log';
import type { NetLog } from '../net/net-log';
import { ScriptError, type ScriptRunner } from '../scan/runner';
import { UpdatesFormatError, parseLocalState, parseWindowsUpdate } from './parse';
import type { UpgradeRunRepo } from './upgrade-repo';
import { WINGET_ARGS, type WingetOutcome, type WingetProbe } from './winget';
import { UpgradeTracker, upgradeArgs, upgradeCommand, type PlannedPackage, type UpgradeProcess } from './winget-upgrade';

export interface UpdatesApi {
  /** O que dá para saber só lendo o computador (sem rede e sem acionar ferramenta da Microsoft). */
  overview(userId: string): Promise<UpdatesOverview>;
  /** Aciona o winget ou a busca do Windows Update, só com a permissão da pessoa. `force` ignora o intervalo mínimo (só a pré-visualização do "Atualizar tudo" usa). */
  check(userId: string, id: CheckId, options?: { force?: boolean }): Promise<CheckResult>;
  /** Há uma atualização em lote de programas em andamento? (Impede sair da conta, fechar o app e outras verificações.) */
  isUpgrading(): boolean;
  /** "Atualizar tudo" (ou, com `packageId`, UM programa da lista), passo 1: lista o que o winget atualizaria. Não instala nada. */
  upgradePreview(userId: string, packageId?: string): Promise<UpgradePreview>;
  /** Passo 2: roda o winget (`upgrade --all` ou `upgrade --id`) depois da confirmação, em segundo plano; o andamento sai por `emitUpgrade`. */
  upgradeStart(userId: string, request: UpgradeStartRequest): Result<UpgradeRun>;
  /** A operação em andamento (ou que acabou de terminar) ou, se não há, o resultado da última, guardado na conta. */
  upgradeStatus(userId: string): UpgradeRun | null;
  /** Interrompe as verificações em andamento. */
  cancel(): void;
  /** Abre Configurações > Windows Update (endereço fixo do Mago). */
  openWindowsUpdate(): Promise<void>;
  /** Esquece os resultados (sair da conta, excluir a conta). */
  clear(): void;
}

export interface UpdatesServiceDeps {
  runner: Pick<ScriptRunner, 'run'>;
  winget: WingetProbe;
  /** A pessoa permitiu acionar o winget e o Windows Update? Conferido imediatamente antes de cada chamada. */
  toolsEnabled: (userId: string) => boolean;
  latestScan: (userId: string) => ScanResult | null;
  log: NetLog;
  openSettings: () => Promise<void>;
  /** O processo do winget para a atualização em lote. */
  upgrader: UpgradeProcess;
  /** Guarda o resultado da última atualização em lote de cada conta. */
  runs: Pick<UpgradeRunRepo, 'save' | 'latest'>;
  /** Manda o andamento à interface. */
  emitUpgrade: (run: UpgradeRun) => void;
  now?: () => number;
}

/** As páginas oficiais em que a tela se apoia, com o que cada uma sustenta. A interface mostra esta lista. */
export const UPDATE_SOURCE_NOTES: readonly UpdatesSourceNote[] = [
  { topic: 'Programas: "winget upgrade" lista os programas com versão mais nova', source: SOURCES.msWingetUpgrade },
  { topic: 'Catálogos do winget ("winget" e "msstore") e os termos de cada fonte', source: SOURCES.msWingetSource },
  { topic: 'Atualizações do Windows: a busca do Windows Update Agent, com o critério padrão da Microsoft', source: SOURCES.msWuaSearch },
  { topic: 'Drivers oferecidos pelo Windows Update (fabricante, classe e data)', source: SOURCES.msWuaDriverUpdate },
  { topic: 'Políticas que mudam o Windows Update, inclusive "não incluir drivers com as atualizações"', source: SOURCES.msWuSettings },
  { topic: 'Atualizações já instaladas, no histórico (QFE) que o Windows registra', source: SOURCES.msWin32QuickFix },
  { topic: 'Abrir Configurações > Windows Update (ms-settings:windowsupdate)', source: SOURCES.msLaunchSettings },
  { topic: 'Como procurar atualizações pelas Configurações do Windows', source: SOURCES.msWindowsUpdateFaq }
];

/** Intervalo mínimo entre duas verificações do mesmo tipo (a busca do Windows Update é pesada para o Windows). */
export const CHECK_COOLDOWN_MS = 60_000;
/** A primeira busca do Windows Update pode levar minutos. */
export const WU_TIMEOUT_MS = 240_000;

export const GPU_LATEST_UNAVAILABLE =
  'O Mago não consulta a versão mais nova do driver de vídeo: ele só usa endereços que o fabricante documenta para programas, e a página de downloads é feita para pessoas. Compare a versão e a data acima com as da página oficial.';

const WINGET_LOG_COMMAND = `winget ${WINGET_ARGS.join(' ')}`;
const WU_LOG_COMMAND = 'Windows Update Agent: busca de atualizações (IsInstalled=0 and IsHidden=0)';

const WU_NOTES = [
  'A busca só lista o que o Windows ainda não instalou. O Mago não baixa nem instala nada: para instalar, abra o Windows Update.',
  'O Windows Update respeita as políticas deste PC (veja o estado acima): uma política pode esconder atualizações ou drivers, então "nada na lista" não prova que tudo está em dia.'
];
const WINGET_NOTES = [
  'Lista só o catálogo "winget" da Microsoft. O catálogo da Microsoft Store é separado e exige aceitar termos, que o Mago não aceita por você: programas da loja atualizam pela própria loja.',
  'Programas que o winget não conhece não aparecem: ficar fora da lista não prova que o programa está em dia. Versões instaladas marcadas com "<" aparecem como o winget as informa.',
  'A versão "disponível" é a do catálogo; nem sempre é a que o fabricante recomenda para o seu uso (por exemplo, canais beta). O comando de cada linha é para VOCÊ rodar, se quiser. O Mago só executa um comando do winget quando você clica em "Atualizar tudo" ou no ▶ de uma linha e confirma.'
];

const strip = (text: string, max: number): string => {
  const flat = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

function emptyResult(id: CheckId, status: CheckResult['status'], extra: Partial<CheckResult> = {}): CheckResult {
  return { id, status, at: null, durationMs: null, error: null, notes: [], windowsUpdate: [], winget: [], skippedLines: 0, refreshableAt: null, ...extra };
}

export class UpdatesService implements UpdatesApi {
  private readonly results = new Map<string, CheckResult>();
  private readonly inflight = new Map<string, Promise<CheckResult>>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly lastAttempt = new Map<string, number>();
  /** Pré-visualizações do "Atualizar tudo" (só na memória, por conta, por 15 minutos). */
  private readonly previews = new Map<string, { userId: string; at: number; packages: PlannedPackage[]; target: string | null }>();
  /** A atualização em lote em andamento (uma por vez, em todo o app) ou a que acabou de terminar. */
  private upgrade: { userId: string; run: UpgradeRun } | null = null;
  private upgrading = false;

  constructor(private readonly deps: UpdatesServiceDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /* ───────── Visão geral (só leitura local) ───────── */

  private async readLocal(): Promise<{ state: WindowsLocalState | null; error: string | null }> {
    try {
      const { json } = await this.deps.runner.run('collect-updates.ps1', { timeoutMs: 30_000 });
      const { state, errors } = parseLocalState(json);
      return { state, error: errors.length > 0 ? errors.join('; ') : null };
    } catch (error) {
      const message = error instanceof ScriptError || error instanceof UpdatesFormatError ? error.message : 'Não foi possível ler o estado do Windows Update.';
      if (!(error instanceof ScriptError || error instanceof UpdatesFormatError)) log.error('Falha ao ler o estado local do Windows Update', error);
      return { state: null, error: message };
    }
  }

  async overview(userId: string): Promise<UpdatesOverview> {
    const [local, scan] = await Promise.all([this.readLocal(), Promise.resolve(this.deps.latestScan(userId))]);
    const toolsEnabled = this.deps.toolsEnabled(userId);
    const checks = {} as Record<CheckId, CheckResult>;
    for (const id of CHECK_IDS) {
      const key = `${userId}:${id}`;
      const stored = this.results.get(key);
      const cooldown = (this.lastAttempt.get(key) ?? 0) + CHECK_COOLDOWN_MS;
      checks[id] = this.inflight.has(key)
        ? emptyResult(id, 'running')
        : stored
          ? { ...stored, refreshableAt: this.now() < cooldown ? cooldown : null }
          : emptyResult(id, toolsEnabled ? 'idle' : 'consent-required');
      if (stored && !toolsEnabled && !this.inflight.has(key)) checks[id] = { ...checks[id], refreshableAt: null };
    }
    return {
      scanAt: scan?.finishedAt ?? null,
      local: local.state,
      localError: local.error,
      gpus: scan ? scan.gpus.map(gpuGuide) : [],
      driverCount: scan?.drivers.length ?? 0,
      oldestDrivers: scan ? oldestDrivers(scan) : [],
      wingetAvailable: this.deps.winget.available(),
      toolsEnabled,
      checks,
      sources: [...UPDATE_SOURCE_NOTES]
    };
  }

  /* ───────── Verificações que acionam ferramentas da Microsoft ───────── */

  async check(userId: string, id: CheckId, options: { force?: boolean } = {}): Promise<CheckResult> {
    const key = `${userId}:${id}`;
    // Sem permissão, nenhuma ferramenta é acionada.
    if (!this.deps.toolsEnabled(userId)) return emptyResult(id, 'consent-required');
    // Nada de verificar enquanto o winget está atualizando programas.
    if (this.upgrading) return emptyResult(id, 'idle', { error: 'Há uma atualização de programas em andamento. Espere terminar.' });
    const running = this.inflight.get(key);
    if (running) return running;

    const now = this.now();
    const cooldown = (this.lastAttempt.get(key) ?? 0) + CHECK_COOLDOWN_MS;
    const stored = this.results.get(key);
    if (stored && now < cooldown && options.force !== true) return { ...stored, refreshableAt: cooldown };

    this.lastAttempt.set(key, now);
    const controller = new AbortController();
    this.controllers.set(key, controller);
    const promise = (id === 'winget' ? this.runWinget(userId, controller.signal) : this.runWindowsUpdate(userId, controller.signal))
      .then((result) => {
        if (result.status !== 'idle' && result.status !== 'consent-required') this.results.set(key, result);
        return { ...result, refreshableAt: this.lastAttempt.get(key)! + CHECK_COOLDOWN_MS };
      })
      .finally(() => {
        this.inflight.delete(key);
        this.controllers.delete(key);
      });
    this.inflight.set(key, promise);
    return promise;
  }

  private async runWinget(userId: string, signal: AbortSignal): Promise<CheckResult> {
    const started = this.now();
    if (!this.deps.toolsEnabled(userId)) return emptyResult('winget', 'consent-required');
    const outcome = await this.deps.winget.upgrades(signal);
    this.logWinget(outcome);
    return this.wingetResult(outcome, this.now() - started);
  }

  private wingetResult(outcome: WingetOutcome, durationMs: number): CheckResult {
    const base = { at: this.now(), durationMs };
    switch (outcome.kind) {
      case 'ok': {
        const items = outcome.table.items.map((r) => ({ ...r, command: `winget upgrade --id ${r.id} --source winget` }));
        return emptyResult('winget', items.length > 0 ? 'ok' : 'none', {
          ...base,
          winget: items,
          skippedLines: outcome.table.skipped,
          notes: WINGET_NOTES
        });
      }
      case 'no-package':
        return emptyResult('winget', 'none', {
          ...base,
          notes: [
            `O winget respondeu "${strip(outcome.message, 120)}" (código 0x8A150014), e o Mago interpreta isso como "nenhum programa com atualização no catálogo winget". Essa interpretação é do Mago: a Microsoft não documenta esse código na página que ele conseguiu ler.`,
            ...WINGET_NOTES
          ]
        });
      case 'missing':
        return emptyResult('winget', 'unavailable', { ...base, error: 'O winget não foi encontrado neste computador.', notes: [] });
      case 'timeout':
        return emptyResult('winget', 'unavailable', { ...base, error: 'O winget não respondeu em 2 minutos e foi interrompido.' });
      case 'cancelled':
        return emptyResult('winget', 'idle', { ...base, error: 'Verificação cancelada.' });
      case 'error':
        return emptyResult('winget', 'unavailable', {
          ...base,
          error: `O winget terminou com erro${outcome.exitCode !== null ? ` (código 0x${(outcome.exitCode >>> 0).toString(16).toUpperCase()})` : ''}: ${outcome.message}`,
          notes: ['Se o winget pediu para aceitar termos de uma fonte, abra o winget em um terminal uma vez e aceite: o Mago não aceita termos por você.']
        });
    }
  }

  private logWinget(outcome: WingetOutcome): void {
    if (outcome.kind === 'missing' || outcome.kind === 'cancelled') return; // nada foi executado ou foi interrompido
    const ok = outcome.kind === 'ok' || outcome.kind === 'no-package';
    this.deps.log.record({
      kind: 'tool',
      url: WINGET_LOG_COMMAND,
      outcome: ok ? 'ok' : 'error',
      status: outcome.kind === 'ok' ? 0 : outcome.kind === 'no-package' || outcome.kind === 'error' ? outcome.exitCode : null,
      bytes: outcome.kind === 'timeout' ? null : outcome.bytes,
      error: ok ? null : outcome.kind === 'timeout' ? 'Tempo esgotado.' : outcome.kind === 'error' ? outcome.message : null
    });
  }

  private async runWindowsUpdate(userId: string, signal: AbortSignal): Promise<CheckResult> {
    const started = this.now();
    if (!this.deps.toolsEnabled(userId)) return emptyResult('windows-update', 'consent-required');
    let status: 'ok' | 'error' = 'ok';
    let errorText: string | null = null;
    try {
      const { json } = await this.deps.runner.run('collect-windows-update.ps1', { timeoutMs: WU_TIMEOUT_MS, signal });
      const parsed = parseWindowsUpdate(json);
      const durationMs = this.now() - started;
      if (!parsed.ok) {
        status = 'error';
        errorText = parsed.error ?? 'O Windows não conseguiu procurar atualizações.';
        return emptyResult('windows-update', 'unavailable', {
          at: this.now(),
          durationMs,
          error: `O Windows não conseguiu procurar atualizações${parsed.hresult ? ` (${parsed.hresult})` : ''}: ${parsed.error ?? 'sem detalhe'}`,
          notes: ['A busca é feita pelo próprio Windows. Se o serviço do Windows Update estiver desativado ou bloqueado por política neste PC, ele recusa a busca.']
        });
      }
      const notes = [...WU_NOTES];
      const local = (await this.readLocal()).state;
      if (local?.policies.excludeDrivers === 1) {
        notes.unshift('Este PC tem a política "Do not include drivers with Windows Updates" ativada: o Windows não inclui drivers junto das atualizações de qualidade, então eles não são instalados sozinhos por esse caminho. A busca ainda pode listar os drivers pendentes (veja abaixo, se houver).');
      }
      if (local?.policies.wsusConfigured) notes.unshift('Este PC está configurado para usar um servidor de atualizações da organização: a lista vem dele, não do serviço público da Microsoft.');
      if (parsed.resultCode === 3) notes.push('A busca terminou com avisos (o Windows indicou que parte dela teve erros).');
      return emptyResult('windows-update', parsed.items.length > 0 ? 'ok' : 'none', { at: this.now(), durationMs, windowsUpdate: parsed.items, notes });
    } catch (error) {
      status = 'error';
      const durationMs = this.now() - started;
      if (error instanceof ScriptError && error.kind === 'cancelled') {
        errorText = 'Verificação cancelada.';
        return emptyResult('windows-update', 'idle', { at: this.now(), durationMs, error: 'Verificação cancelada.' });
      }
      errorText =
        error instanceof ScriptError && error.kind === 'timeout'
          ? 'A busca do Windows Update passou de 4 minutos e foi interrompida.'
          : error instanceof ScriptError || error instanceof UpdatesFormatError
            ? error.message
            : 'Não foi possível procurar atualizações.';
      if (!(error instanceof ScriptError || error instanceof UpdatesFormatError)) log.error('Falha na busca do Windows Update', error);
      return emptyResult('windows-update', 'unavailable', { at: this.now(), durationMs, error: errorText });
    } finally {
      if (errorText !== 'Verificação cancelada.') {
        this.deps.log.record({ kind: 'tool', url: WU_LOG_COMMAND, outcome: status, status: null, bytes: null, error: status === 'error' ? errorText : null });
      }
    }
  }

  /* ───────── Atualizar tudo (winget upgrade --all) ───────── */

  isUpgrading(): boolean {
    return this.upgrading;
  }

  private busyReason(): string | null {
    if (this.upgrading) return 'Há uma atualização de programas em andamento. Espere terminar.';
    if (this.inflight.size > 0) return 'Há uma verificação de atualizações em andamento. Espere terminar.';
    return null;
  }

  async upgradePreview(userId: string, packageId?: string): Promise<UpgradePreview> {
    // A interface já valida o id; aqui ele é conferido de novo (o comando é montado com ele) e um id estranho nem chega ao winget.
    const target = packageId !== undefined && WINGET_ID.test(packageId) ? packageId : null;
    const base = { previewId: randomUUID(), at: this.now(), packages: [], command: upgradeCommand(false, target), target, skippedLines: 0, notes: [] as string[] };
    const unavailable = (reason: string, notes: string[] = []): UpgradePreview => ({ ...base, unavailableReason: reason, notes });
    if (packageId !== undefined && target === null) return unavailable('Identificador de programa inválido.');
    if (!this.deps.toolsEnabled(userId)) return unavailable('A permissão para acionar o winget e o Windows Update está desligada. Ligue-a acima para atualizar.');
    if (!this.deps.winget.available()) {
      return unavailable('O winget não foi encontrado neste computador.', [
        'O winget faz parte do "Instalador de Aplicativo" (App Installer) da Microsoft. Veja a documentação oficial do winget para instalar ou reparar: ' + SOURCES.msWingetUpgrade.url,
        'Enquanto isso, atualize os programas pelo atualizador do próprio programa ou pela página do fabricante.'
      ]);
    }
    const busy = this.busyReason();
    if (busy) return unavailable(busy);

    // Uma listagem nova, só agora: a lista que a pessoa confirma é a de agora, e não a de minutos atrás.
    const result = await this.check(userId, 'winget', { force: true });
    if (result.status === 'consent-required') return unavailable('A permissão para acionar o winget e o Windows Update está desligada.');
    if (result.status === 'unavailable' || result.status === 'idle') return unavailable(result.error ?? 'Não foi possível listar os programas com atualização.', result.notes);
    if (result.winget.length === 0) return unavailable('Nenhum programa do catálogo winget tem versão mais nova. Não há o que atualizar.', result.notes);

    const listed = result.winget.map((w) => ({ id: w.id, name: w.name, installed: w.installed, available: w.available }));
    // Um programa só: ele precisa constar na listagem de AGORA (o id vem da linha clicada, mas só vale se o winget também o lista).
    const packages = target === null ? listed : listed.filter((p) => p.id === target);
    if (target !== null && packages.length === 0) {
      return unavailable('Este programa não aparece mais na lista de atualizações do winget. Ele já pode ter sido atualizado: verifique os programas de novo.', result.notes);
    }
    this.pruneOldPreviews();
    this.previews.set(base.previewId, { userId, at: base.at, packages, target });
    // A janela de confirmação já avisa (fixo) que leva minutos, que é preciso fechar o programa, não fechar o Mago e que o Windows pode pedir administrador.
    const common = [
      'Só o catálogo "winget" entra. Programas da Microsoft Store atualizam pela própria loja, e o winget não atualiza programas que ele não reconhece ou que o fabricante não deixa atualizar por ele.',
      'O Mago não desinstala programas.'
    ];
    return {
      ...base,
      packages,
      unavailableReason: null,
      skippedLines: result.skippedLines,
      notes:
        target === null
          ? ['O winget roda um único comando em lote e pode incluir programas que passaram a ter atualização depois desta lista. Eles aparecem no resultado.', ...common]
          : ['Só este programa é atualizado (o comando leva o identificador dele); os outros da lista ficam como estão.', ...common]
    };
  }

  private pruneOldPreviews(): void {
    const limit = this.now() - 15 * 60_000;
    for (const [id, p] of this.previews) if (p.at < limit) this.previews.delete(id);
    while (this.previews.size > 5) {
      const oldest = this.previews.keys().next().value;
      if (oldest === undefined) break;
      this.previews.delete(oldest);
    }
  }

  upgradeStart(userId: string, request: UpgradeStartRequest): Result<UpgradeRun> {
    if (!this.deps.toolsEnabled(userId)) return fail('CONSENT_REQUIRED', 'A permissão para acionar o winget e o Windows Update está desligada.');
    const busy = this.busyReason();
    if (busy) return fail('BUSY', busy);
    const preview = this.previews.get(request.previewId);
    if (!preview || preview.userId !== userId || this.now() - preview.at > 15 * 60_000) {
      return fail('NOT_FOUND', 'A lista expirou ou não existe. Clique em ▶ de novo para ver e confirmar a lista.');
    }
    this.previews.delete(request.previewId); // cada confirmação vale para UMA operação

    const accepted = request.acceptPackageAgreements;
    const tracker = new UpgradeTracker(preview.packages, { single: preview.target !== null });
    const run: UpgradeRun = {
      id: randomUUID(),
      status: 'running',
      startedAt: this.now(),
      finishedAt: null,
      acceptedAgreements: accepted,
      command: upgradeCommand(accepted, preview.target),
      target: preview.target,
      packages: tracker.packages,
      currentId: null,
      activity: 'Iniciando o winget',
      exitCode: null,
      error: null,
      verified: false,
      log: tracker.log,
      summary: null
    };
    this.upgrading = true;
    this.upgrade = { userId, run };
    this.deps.emitUpgrade(this.snapshot(run, tracker));
    void this.executeUpgrade(userId, run, tracker, upgradeArgs(accepted, preview.target));
    return ok(this.snapshot(run, tracker));
  }

  /** Uma cópia do estado para a interface (a lista e o registro continuam sendo atualizados pelo acompanhamento). */
  private snapshot(run: UpgradeRun, tracker: UpgradeTracker): UpgradeRun {
    return { ...run, packages: tracker.packages.map((p) => ({ ...p })), currentId: tracker.current, activity: tracker.activity ?? run.activity, log: [...tracker.log] };
  }

  private async executeUpgrade(userId: string, run: UpgradeRun, tracker: UpgradeTracker, args: readonly string[]): Promise<void> {
    let lastEmit = 0;
    const emit = (force: boolean): void => {
      const t = this.now();
      if (!force && t - lastEmit < 250) return;
      lastEmit = t;
      this.deps.emitUpgrade(this.snapshot(run, tracker));
    };
    try {
      const outcome = await this.deps.upgrader.run(args, (line) => {
        if (tracker.feed(line)) emit(false);
      });
      tracker.end();
      run.exitCode = outcome.exitCode;
      if (outcome.spawnError) run.error = outcome.spawnError;
      else if (outcome.timedOut) run.error = 'O winget passou de 90 minutos e foi interrompido. O resultado abaixo foi conferido por uma nova listagem.';
      this.deps.log.record({
        kind: 'tool',
        url: `winget ${args.join(' ')}`,
        outcome: outcome.spawnError || outcome.timedOut || (outcome.exitCode !== null && outcome.exitCode !== 0) ? 'error' : 'ok',
        status: outcome.exitCode,
        bytes: null,
        error: run.error
      });

      // A conferência que vale: uma nova listagem do winget. O programa que saiu dela foi atualizado; o que continua nela, não.
      let listed: Set<string> | null = null;
      if (!outcome.spawnError) {
        const after = await this.deps.winget.upgrades();
        this.logWinget(after);
        if (after.kind === 'ok') listed = new Set(after.table.items.map((i) => i.id));
        else if (after.kind === 'no-package') listed = new Set();
        if (after.kind === 'ok' || after.kind === 'no-package') this.results.set(`${userId}:winget`, this.wingetResult(after, 0));
      }
      tracker.finalize(listed);
      run.verified = listed !== null;
      run.summary = tracker.summary();
      run.status = run.error && !run.verified ? 'error' : 'finished';
      run.finishedAt = this.now();
      run.currentId = null;
      run.activity = null;
      const final = this.snapshot(run, tracker);
      this.upgrade = { userId, run: final };
      try {
        this.deps.runs.save(userId, final);
      } catch (error) {
        log.error('Falha ao guardar o resultado da atualização em lote', error);
      }
      this.deps.emitUpgrade(final);
    } catch (error) {
      log.error('Falha na atualização em lote', error);
      tracker.end();
      tracker.finalize(null);
      run.error = 'Ocorreu um erro inesperado durante a atualização. Confira a lista de programas e tente de novo.';
      run.status = 'error';
      run.verified = false;
      run.summary = tracker.summary();
      run.finishedAt = this.now();
      run.currentId = null;
      run.activity = null;
      const final = this.snapshot(run, tracker);
      this.upgrade = { userId, run: final };
      this.deps.emitUpgrade(final);
    } finally {
      this.upgrading = false;
    }
  }

  upgradeStatus(userId: string): UpgradeRun | null {
    if (this.upgrade && this.upgrade.userId === userId) return this.upgrade.run;
    return this.deps.runs.latest(userId);
  }

  cancel(): void {
    for (const controller of this.controllers.values()) controller.abort();
  }

  async openWindowsUpdate(): Promise<void> {
    await this.deps.openSettings();
  }

  clear(): void {
    this.cancel();
    this.results.clear();
    this.lastAttempt.clear();
    this.previews.clear();
    // O que está em andamento não é interrompido (o handler recusa sair da conta enquanto isso); o que já terminou sai da memória.
    if (!this.upgrading) this.upgrade = null;
  }
}

function gpuGuide(g: ScanResult['gpus'][number]): GpuDriverGuide {
  const vendor = g.vendor.value ?? '';
  const page = vendor === 'NVIDIA' ? SOURCES.nvidiaDrivers : vendor === 'AMD' ? SOURCES.amdDrivers : vendor === 'Intel' ? SOURCES.intelDrivers : null;
  const date = g.driverDate.value;
  const ageDays = date ? Math.floor((Date.now() - Date.parse(date)) / 86_400_000) : null;
  return {
    id: g.id,
    name: g.name.value ?? 'Placa de vídeo',
    vendor: vendor || 'desconhecido',
    installedVersion: g.driverVersion.value ?? null,
    driverDate: date ?? null,
    ageDays: ageDays !== null && Number.isFinite(ageDays) ? ageDays : null,
    latestUnavailableReason: GPU_LATEST_UNAVAILABLE,
    officialPage: page ? { id: page.id, title: page.title, url: page.url, publisher: page.publisher } : null
  };
}

/** Os 10 drivers mais antigos que não são os padrões do Windows (esses costumam ter data de 2006 e não dizem nada). */
export function oldestDrivers(scan: ScanResult): DriverRow[] {
  return scan.drivers
    .filter((d) => d.ageDays !== null && !/^microsoft|\(standard/i.test(d.manufacturer.trim()))
    .sort((a, b) => (b.ageDays ?? 0) - (a.ageDays ?? 0))
    .slice(0, 10)
    .map((d) => ({ device: strip(d.device, 100), category: strip(d.category, 40), manufacturer: strip(d.manufacturer, 60), version: strip(d.version, 40), dateISO: d.dateISO, ageDays: d.ageDays }));
}
