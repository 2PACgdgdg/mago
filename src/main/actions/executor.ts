import type { ChangeRecord, ChangeStatus, LogLine, RestorePointOutcome, RunRecord, RunStatus } from '@shared/optimization';
import { log } from '../log';
import { ScriptError } from '../scan/runner';
import type { ActionSpec, Interpretation, Raw } from './catalog';
import type { HistoryRepo } from './history-repo';
import { failureText } from './script-result';
import type { StepRunner } from './step-runner';

const RESTORE_SCRIPT = 'action-restore-point.ps1' as const;
const DAY_MS = 86_400_000;

export interface PlannedItem {
  recommendationId: string;
  title: string;
  spec: ActionSpec;
}

export interface RunInput {
  items: PlannedItem[];
  restorePoint: boolean;
  dryRun: boolean;
  goal: string;
  level: string;
  scanId: string;
}

export interface ExecutorDeps {
  steps: StepRunner;
  repo: HistoryRepo;
  now: () => number;
  newId: () => string;
  /** Avisa a interface de que o registro da execução mudou. */
  emit: (run: RunRecord) => void;
}

interface StateRead {
  raw: Raw;
  interp: Interpretation;
  isElevated: boolean;
}

type ReadOutcome = { ok: true; value: StateRead } | { ok: false; message: string };

interface Ctx {
  userId: string;
  run: RunRecord;
  signal: AbortSignal;
}

const when = (ms: number): string => new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Orquestra cada alteração como: LER o estado real → (pular se não faz mais sentido) → APLICAR → CONFERIR
 * com uma nova leitura independente → DESFAZER sozinho se a conferência não bater.
 *
 * Garantias:
 *  - o que é aplicado vem do catálogo fixo, nunca da interface;
 *  - nunca se confia na resposta do script de aplicação: o resultado só vale depois da nova leitura;
 *  - uma etapa em andamento nunca é interrompida no meio (cancelar vale entre etapas), para não deixar
 *    o Windows com uma alteração sem conferência;
 *  - ações que podem ser desfeitas vêm antes das irreversíveis;
 *  - tudo é gravado no histórico a cada passo, então um travamento deixa rastro.
 */
export class Executor {
  constructor(private readonly deps: ExecutorDeps) {}

  /** Lê o estado real do Windows para uma ação. Nunca altera nada nem pede administrador. */
  async readState(spec: ActionSpec): Promise<ReadOutcome> {
    try {
      const result = await this.deps.steps.read(spec.script, ['-Mode', 'check', ...(spec.checkArgs ?? [])]);
      if (!result.ok || !result.state) return { ok: false, message: failureText(result) };
      return { ok: true, value: { raw: result.state, interp: spec.interpret(result.state), isElevated: result.isElevated === true } };
    } catch (error) {
      if (error instanceof ScriptError) return { ok: false, message: error.message };
      log.error('Falha ao ler o estado de uma ação', error);
      return { ok: false, message: 'Falha inesperada ao ler o estado do Windows.' };
    }
  }

  /* ───────── execução ───────── */

  async run(userId: string, input: RunInput, signal: AbortSignal): Promise<RunRecord> {
    const { now, newId } = this.deps;
    // Primeiro as que podem ser desfeitas; a que apaga arquivos depois; o papel de parede do Mago (runLast) fecha a otimização.
    const rank = (spec: { irreversible: boolean; runLast?: boolean }) => (spec.runLast ? 2 : spec.irreversible ? 1 : 0);
    const ordered = [...input.items].sort((a, b) => rank(a.spec) - rank(b.spec));
    const specs = new Map<string, ActionSpec>();

    const run: RunRecord = {
      id: newId(),
      startedAt: now(),
      finishedAt: null,
      status: 'running',
      dryRun: input.dryRun,
      goal: input.goal,
      level: input.level,
      scanId: input.scanId,
      restorePoint: { status: 'not-requested', message: 'Ainda não verificado.' },
      changes: ordered.map((item) => {
        const change: ChangeRecord = {
          id: newId(),
          actionId: item.spec.id,
          recommendationId: item.recommendationId,
          title: item.title,
          status: 'pending',
          startedAt: null,
          finishedAt: null,
          summary: 'Na fila.',
          before: null,
          after: null,
          canRevert: false,
          irreversible: item.spec.irreversible,
          requiresAdmin: item.spec.requiresAdmin,
          revertedAt: null,
          undo: null,
          log: []
        };
        specs.set(change.id, item.spec);
        return change;
      }),
      note: null
    };
    const ctx: Ctx = { userId, run, signal };
    this.persist(ctx);

    try {
      await this.execute(ctx, input, specs);
    } catch (error) {
      // Rede de segurança: qualquer erro inesperado encerra a execução de forma explícita, sem deixá-la "em andamento".
      log.error('Falha inesperada na execução', error);
      for (const change of run.changes) {
        if (change.status === 'running') this.finish(ctx, change, 'failed', 'Falha inesperada nesta etapa. Rode uma nova análise para ver o estado atual do Windows.');
        else if (change.status === 'pending') this.finish(ctx, change, 'cancelled', 'Não chegou a começar por causa de uma falha inesperada.');
      }
      run.note = 'A execução parou por uma falha inesperada.';
    }

    run.status = this.overallStatus(run, signal.aborted);
    run.finishedAt = now();
    this.persist(ctx);
    return run;
  }

  private async execute(ctx: Ctx, input: RunInput, specs: Map<string, ActionSpec>): Promise<void> {
    const { run } = ctx;
    const spec = (change: ChangeRecord): ActionSpec => {
      const found = specs.get(change.id);
      if (!found) throw new Error('Ação desconhecida.');
      return found;
    };

    /* 1. Conferir o estado real de cada alteração antes de qualquer coisa. */
    const reads = new Map<string, StateRead>();
    for (const change of run.changes) {
      if (ctx.signal.aborted) break;
      const s = spec(change);
      this.begin(ctx, change);
      this.addLog(ctx, change, 'info', 'Lendo o estado atual do Windows (somente leitura).');
      const read = await this.readState(s);
      if (!read.ok) {
        this.finish(ctx, change, 'failed', `Não foi possível ler o estado do Windows: ${read.message}`);
        continue;
      }
      change.before = read.value.interp.items;
      if (!read.value.interp.applicable) {
        this.finish(ctx, change, 'skipped', `${read.value.interp.reason} Nada foi alterado.`);
        continue;
      }
      reads.set(change.id, read.value);
      change.status = 'pending';
      change.summary = read.value.interp.reason;
      this.persist(ctx);
    }
    for (const change of run.changes) {
      if (change.status === 'pending' && ctx.signal.aborted) this.finish(ctx, change, 'cancelled', 'Cancelada antes de começar.');
    }

    const candidates = run.changes.filter((c) => c.status === 'pending' && reads.has(c.id));
    if (candidates.length === 0) {
      run.restorePoint = { status: 'not-needed', message: 'Nenhuma alteração precisou ser aplicada.' };
      if (!ctx.signal.aborted) run.note = 'Nada a aplicar: o estado atual do Windows já é o desejado em todas as alterações aprovadas.';
      return;
    }

    /* 2. Simulação: mostra o que seria feito, com os comandos reais dos scripts, sem alterar nada. */
    if (input.dryRun) {
      await this.simulate(ctx, input, candidates, reads, spec);
      return;
    }

    /* 3. Ponto de restauração (só quando alguma alteração é do tipo que ele ajuda a desfazer). */
    const needsRestorePoint = candidates.some((c) => !spec(c).irreversible);
    if (!input.restorePoint) {
      run.restorePoint = { status: 'not-requested', message: 'Você optou por não criar um ponto de restauração. O Mago guarda os valores anteriores e desfaz as alterações que não apagam arquivos.' };
    } else if (!needsRestorePoint) {
      run.restorePoint = {
        status: 'not-needed',
        message:
          'Só há limpeza de arquivos. A Restauração do Sistema desfaz alterações do sistema sem mexer nos arquivos pessoais, então não recuperaria o que for apagado; por isso nenhum ponto foi criado.'
      };
    } else {
      const outcome = await this.createRestorePoint(ctx);
      run.restorePoint = outcome.outcome;
      this.persist(ctx);
      if (!outcome.proceed) {
        run.note = `Nenhuma alteração foi feita: o ponto de restauração pedido não pôde ser criado. ${outcome.outcome.message} Para seguir sem ele, desmarque essa opção.`;
        for (const change of candidates) this.finish(ctx, change, 'cancelled', 'Não foi aplicada porque o ponto de restauração pedido não pôde ser criado.');
        return;
      }
    }

    /* 4. Aplicar, conferir e (se preciso) desfazer, uma alteração por vez. */
    for (const change of candidates) {
      if (ctx.signal.aborted) {
        this.finish(ctx, change, 'cancelled', 'Cancelada antes de começar.');
        continue;
      }
      await this.applyOne(ctx, change, spec(change));
    }
  }

  private async simulate(ctx: Ctx, input: RunInput, candidates: ChangeRecord[], reads: Map<string, StateRead>, spec: (c: ChangeRecord) => ActionSpec): Promise<void> {
    const { run } = ctx;
    if (input.restorePoint && candidates.some((c) => !spec(c).irreversible)) {
      run.restorePoint = await this.simulateRestorePoint();
    } else {
      run.restorePoint = { status: 'simulated', message: 'Simulação: nenhum ponto de restauração é criado.' };
    }
    for (const change of candidates) {
      const s = spec(change);
      const read = reads.get(change.id);
      if (!read) continue;
      this.begin(ctx, change);
      const args = s.applyArgs(read.raw);
      if (!args) {
        this.finish(ctx, change, 'failed', 'O estado lido não permite montar um pedido seguro; nada seria alterado.');
        continue;
      }
      try {
        const result = await this.deps.steps.read(s.script, [...args, '-DryRun']);
        if (!result.ok) {
          this.finish(ctx, change, 'failed', `Na simulação, o script recusou a operação: ${failureText(result)}`);
          continue;
        }
        for (const command of result.commands) this.addLog(ctx, change, 'info', `Executaria: ${command}`);
        this.addLog(ctx, change, 'info', 'Simulação: nada foi alterado no Windows.');
        this.finish(ctx, change, 'simulated', `Simulação: nada foi alterado. ${read.interp.preview.map((l) => (/[.!?]$/.test(l) ? l : `${l}.`)).join(' ')}`.trim());
      } catch (error) {
        this.finish(ctx, change, 'failed', error instanceof ScriptError ? error.message : 'Falha inesperada na simulação.');
      }
    }
  }

  private async applyOne(ctx: Ctx, change: ChangeRecord, spec: ActionSpec): Promise<void> {
    this.begin(ctx, change);
    const { steps } = this.deps;

    // Leitura imediatamente antes de aplicar: o Windows pode ter mudado desde a primeira conferência.
    const first = await this.readState(spec);
    if (!first.ok) return this.finish(ctx, change, 'failed', `Não foi possível ler o estado do Windows: ${first.message}`);
    change.before = first.value.interp.items;
    if (!first.value.interp.applicable) {
      return this.finish(ctx, change, 'skipped', `${first.value.interp.reason} Nada foi alterado.`);
    }
    const before = first.value.raw;
    const args = spec.applyArgs(before);
    if (!args) return this.finish(ctx, change, 'failed', 'O estado lido não permite montar um pedido seguro; nada foi alterado.');
    change.undo = spec.undoData(before);

    const elevate = spec.requiresAdmin && !first.value.isElevated;
    const hash = steps.hashOf(spec.script);
    this.addLog(ctx, change, 'info', `Script ${spec.script}${hash ? ` (SHA-256 ${hash.slice(0, 12)}…)` : ''}.`);
    this.addLog(ctx, change, 'info', elevate ? 'Pedindo permissão de administrador ao Windows (diálogo do UAC)…' : 'Aplicando.');

    const outcome = await steps.change(spec.script, args, { elevate });
    let applied: Raw | null = null;
    let scriptError: string | null = null;
    if (outcome.kind === 'declined') {
      this.addLog(ctx, change, 'warn', 'Você recusou o pedido de administrador do Windows.');
      return this.finish(ctx, change, 'declined', 'Você recusou a permissão de administrador. Nada foi alterado.');
    }
    if (outcome.kind === 'cancelled') return this.finish(ctx, change, 'cancelled', 'Cancelada antes de aplicar.');
    let refusedBeforeChange = false;
    if (outcome.kind === 'failed') scriptError = outcome.message;
    else if (!outcome.result.ok) {
      scriptError = failureText(outcome.result);
      refusedBeforeChange = outcome.result.commands.length === 0 && outcome.result.kind !== undefined && (spec.refusalKinds ?? []).includes(outcome.result.kind);
    }
    else {
      applied = outcome.result.state ?? null;
      for (const command of outcome.result.commands) this.addLog(ctx, change, 'info', `Executado: ${command}`);
    }
    if (scriptError) this.addLog(ctx, change, 'error', `O script relatou: ${scriptError}`);

    // Conferência independente: uma nova leitura, não a resposta do script.
    const afterRead = await this.readState(spec);
    if (!afterRead.ok) {
      change.canRevert = change.undo !== null;
      return this.finish(
        ctx,
        change,
        'failed',
        `Não foi possível conferir o resultado (${afterRead.message}). O Mago não afirma que a alteração funcionou; rode uma nova análise para ver o estado atual.`
      );
    }
    const verdict = spec.verifyApply(before, afterRead.value.raw);
    if (verdict.ok) {
      change.after = afterRead.value.interp.items;
      change.canRevert = change.undo !== null;
      this.addLog(ctx, change, 'info', verdict.message);
      if (scriptError) this.addLog(ctx, change, 'warn', 'O script relatou um erro, mas a conferência confirma o resultado desejado.');
      return this.finish(ctx, change, 'applied', spec.summarize(before, afterRead.value.raw, applied));
    }

    this.addLog(ctx, change, 'error', verdict.message);
    change.after = afterRead.value.interp.items;
    if (change.undo === null) {
      return this.finish(ctx, change, 'failed', `${scriptError ? `${scriptError} ` : ''}${verdict.message}`.trim());
    }
    if (refusedBeforeChange) {
      // O script recusou antes de tocar em qualquer coisa: não há o que desfazer, e restaurar o valor lido antes poderia
      // sobrescrever uma escolha que a pessoa fez nesse meio-tempo.
      this.addLog(ctx, change, 'info', 'O script recusou antes de alterar qualquer coisa; nada foi desfeito porque nada foi alterado.');
      change.canRevert = false;
      return this.finish(ctx, change, 'failed', `${scriptError} Nada foi alterado.`.trim());
    }
    // A conferência não bateu: devolve o valor anterior para não deixar o Windows num estado incerto.
    this.addLog(ctx, change, 'warn', 'Desfazendo a alteração porque a conferência não bateu.');
    const rollback = await this.performRevert(ctx, change, spec, true);
    if (rollback.status === 'reverted') {
      change.canRevert = false;
      return this.finish(ctx, change, 'failed', `${scriptError ? `${scriptError} ` : ''}${verdict.message} A alteração foi desfeita automaticamente (${rollback.message}).`);
    }
    change.canRevert = true;
    return this.finish(
      ctx,
      change,
      'revert-failed',
      `${scriptError ? `${scriptError} ` : ''}${verdict.message} Além disso, não foi possível desfazer automaticamente (${rollback.message}). Use "Desfazer" no histórico quando puder.`
    );
  }

  /* ───────── ponto de restauração ───────── */

  private async createRestorePoint(ctx: Ctx): Promise<{ proceed: boolean; outcome: RestorePointOutcome }> {
    const { steps, now } = this.deps;
    let elevate = true;
    let latestAt: number | null = null;
    try {
      const check = await steps.read(RESTORE_SCRIPT, ['-Mode', 'check']);
      elevate = check.isElevated !== true;
    } catch (error) {
      return { proceed: false, outcome: { status: 'failed', message: error instanceof ScriptError ? error.message : 'Falha ao verificar os pontos de restauração.' } };
    }

    const outcome = await steps.change(RESTORE_SCRIPT, ['-Mode', 'apply'], { elevate });
    if (outcome.kind === 'declined') return { proceed: false, outcome: { status: 'declined', message: 'Você recusou a permissão de administrador necessária para criar o ponto de restauração.' } };
    if (outcome.kind === 'cancelled') return { proceed: false, outcome: { status: 'failed', message: 'Cancelado.' } };
    if (outcome.kind === 'failed') return { proceed: false, outcome: { status: 'failed', message: outcome.message } };
    const result = outcome.result;
    if (!result.ok) return { proceed: false, outcome: { status: 'failed', message: failureText(result) } };
    if (result.created === true) {
      return { proceed: true, outcome: { status: 'created', message: 'Ponto de restauração criado: "Mago - antes de otimizar".' } };
    }

    const latest = result.state?.['latestPoint'];
    if (latest && typeof latest === 'object') {
      const created = (latest as Record<string, unknown>)['createdAt'];
      if (typeof created === 'string' && !Number.isNaN(Date.parse(created))) latestAt = Date.parse(created);
    }
    if (latestAt !== null && now() - latestAt < DAY_MS) {
      return {
        proceed: true,
        outcome: {
          status: 'recent-exists',
          message: `O Windows não criou um novo ponto: o Windows cria no máximo um por dia e já existe um de ${when(latestAt)}. O Mago seguiu em frente porque guarda os valores anteriores e consegue desfazer cada alteração.`
        }
      };
    }
    const detail = result.detail ? ` (o Windows informou: ${result.detail})` : '';
    return {
      proceed: false,
      outcome: {
        status: 'not-created',
        message: `O Windows não criou o ponto de restauração${detail}. Um motivo comum é a Proteção do Sistema estar desligada para a unidade do Windows.`
      }
    };
  }

  private async simulateRestorePoint(): Promise<RestorePointOutcome> {
    try {
      const result = await this.deps.steps.read(RESTORE_SCRIPT, ['-Mode', 'apply', '-DryRun']);
      if (!result.ok) return { status: 'simulated', message: `Simulação: ${failureText(result)}` };
      return { status: 'simulated', message: `Simulação: executaria ${result.commands.join('; ')}. Nenhum ponto foi criado.` };
    } catch (error) {
      return { status: 'simulated', message: error instanceof ScriptError ? error.message : 'Não foi possível simular o ponto de restauração.' };
    }
  }

  /* ───────── desfazer ───────── */

  /** Desfaz uma alteração já aplicada. `auto` = desfazer logo após uma conferência que falhou. */
  private async performRevert(
    ctx: Ctx,
    change: ChangeRecord,
    spec: ActionSpec,
    auto: boolean
  ): Promise<{ status: 'reverted' | 'declined' | 'failed'; message: string }> {
    const undo = change.undo;
    if (!undo) return { status: 'failed', message: 'não há valor anterior guardado' };
    const args = spec.revertArgs(undo);
    if (!args) return { status: 'failed', message: 'o valor anterior guardado não é válido' };

    const current = await this.readState(spec);
    if (!current.ok) return { status: 'failed', message: `não foi possível ler o estado atual: ${current.message}` };
    if (spec.verifyRevert(undo, current.value.raw).ok) return { status: 'reverted', message: 'já estava no valor anterior' };
    if (!auto && !spec.stillAsLeft(undo, current.value.raw)) {
      return {
        status: 'failed',
        message: 'o valor atual não é o que o Mago deixou; ele não sobrescreve uma escolha feita depois da otimização'
      };
    }

    const elevate = spec.requiresAdmin && !current.value.isElevated;
    this.addLog(ctx, change, 'info', elevate ? 'Desfazendo: pedindo permissão de administrador ao Windows…' : 'Desfazendo.');
    const outcome = await this.deps.steps.change(spec.script, args, { elevate });
    if (outcome.kind === 'declined') return { status: 'declined', message: 'você recusou a permissão de administrador' };
    if (outcome.kind === 'cancelled') return { status: 'failed', message: 'cancelado' };
    if (outcome.kind === 'failed') return { status: 'failed', message: outcome.message };
    if (!outcome.result.ok) return { status: 'failed', message: failureText(outcome.result) };
    for (const command of outcome.result.commands) this.addLog(ctx, change, 'info', `Executado: ${command}`);

    const after = await this.readState(spec);
    if (!after.ok) return { status: 'failed', message: `não foi possível conferir: ${after.message}` };
    const verdict = spec.verifyRevert(undo, after.value.raw);
    return verdict.ok ? { status: 'reverted', message: verdict.message } : { status: 'failed', message: verdict.message };
  }

  /** Desfazer pedido pela pessoa, a partir do histórico. */
  async revert(userId: string, run: RunRecord, changeId: string, spec: ActionSpec): Promise<ChangeRecord> {
    const change = run.changes.find((c) => c.id === changeId);
    if (!change) throw new Error('Alteração não encontrada.');
    const ctx: Ctx = { userId, run, signal: new AbortController().signal };

    if (!change.canRevert || change.undo === null || change.revertedAt !== null) {
      this.addLog(ctx, change, 'warn', 'Pedido para desfazer recusado: esta alteração não pode ser desfeita.');
      this.persist(ctx, false);
      return change;
    }
    this.addLog(ctx, change, 'info', 'Desfazer pedido pela pessoa.');
    const result = await this.performRevert(ctx, change, spec, false);
    const at = this.deps.now();
    if (result.status === 'reverted') {
      change.status = 'reverted';
      change.revertedAt = at;
      change.canRevert = false;
      change.finishedAt = at;
      change.summary = `Desfeita: ${result.message.charAt(0).toUpperCase()}${result.message.slice(1)}${/[.!?]$/.test(result.message) ? '' : '.'}`;
      this.addLog(ctx, change, 'info', change.summary);
    } else if (result.status === 'declined') {
      this.addLog(ctx, change, 'warn', `Não foi desfeita: ${result.message}.`);
    } else {
      change.status = change.status === 'applied' ? 'applied' : 'revert-failed';
      this.addLog(ctx, change, 'error', `Não foi possível desfazer: ${result.message}.`);
    }
    this.persist(ctx, false);
    return change;
  }

  /* ───────── registro ───────── */

  private begin(ctx: Ctx, change: ChangeRecord): void {
    change.status = 'running';
    change.startedAt ??= this.deps.now();
    this.persist(ctx);
  }

  private finish(ctx: Ctx, change: ChangeRecord, status: ChangeStatus, summary: string): void {
    change.status = status;
    change.finishedAt = this.deps.now();
    change.summary = summary;
    this.addLog(ctx, change, status === 'failed' || status === 'revert-failed' ? 'error' : status === 'declined' ? 'warn' : 'info', summary);
    this.persist(ctx);
  }

  private addLog(_ctx: Ctx, change: ChangeRecord, level: LogLine['level'], message: string): void {
    change.log.push({ at: this.deps.now(), level, message });
  }

  private persist(ctx: Ctx, emit = true): void {
    this.deps.repo.save(ctx.userId, ctx.run);
    if (emit) this.deps.emit(ctx.run);
  }

  private overallStatus(run: RunRecord, aborted: boolean): RunStatus {
    const statuses = run.changes.map((c) => c.status);
    const has = (s: ChangeStatus): boolean => statuses.includes(s);
    const applied = has('applied');
    const failed = has('failed') || has('revert-failed');
    const stopped = has('declined') || has('cancelled');
    if (aborted && !applied) return 'cancelled';
    if (!applied) {
      if (failed) return 'failed';
      if (stopped) return 'cancelled';
      return 'completed';
    }
    return failed || stopped ? 'partial' : 'completed';
  }
}
