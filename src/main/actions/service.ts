import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  ActionInfo,
  ChangeRecord,
  ExecutionItem,
  ExecutionPreview,
  RunRecord,
  RunSummary,
  ScriptSource,
  StartExecutionInput
} from '@shared/optimization';
import type { Recommendation, RecommendationPlan } from '@shared/recommendations';
import { fail, ok, type Result } from '@shared/result';
import { log } from '../log';
import { getAction, type ActionSpec } from './catalog';
import { Executor, type PlannedItem } from './executor';
import type { HistoryRepo } from './history-repo';
import type { StepRunner } from './step-runner';

/** Interface usada pelos handlers de IPC (os testes injetam um falso). */
export interface ExecApi {
  preview(userId: string): Promise<Result<ExecutionPreview>>;
  scriptSource(actionId: string): Promise<Result<ScriptSource>>;
  start(userId: string, input: StartExecutionInput): Promise<Result<RunRecord>>;
  /** Pede para parar antes da próxima alteração. A etapa em andamento termina e é conferida. */
  cancel(): boolean;
  status(userId: string): RunRecord | null;
  /** Há uma execução (ou um "desfazer") em andamento. */
  isBusy(): boolean;
  list(userId: string): RunSummary[];
  get(userId: string, runId: string): RunRecord | null;
  revert(userId: string, runId: string, changeId: string): Promise<Result<ChangeRecord>>;
  delete(userId: string, runId: string): Result<null>;
}

export interface ExecServiceDeps {
  steps: StepRunner;
  repo: HistoryRepo;
  /** Plano de recomendações do usuário (motor da Fase 2). */
  plan: (userId: string) => Result<RecommendationPlan>;
  scriptsDir: string;
  /** Uma análise está em andamento? As duas operações não rodam ao mesmo tempo. */
  isScanBusy: () => boolean;
  emit: (run: RunRecord) => void;
  now?: () => number;
  newId?: () => string;
}

/** Recomendação automática cuja ação existe no catálogo fixo. */
function executable(rec: Recommendation): ActionSpec | null {
  return rec.category === 'automatic' && rec.action ? getAction(rec.action.id) : null;
}

export class ExecutionService implements ExecApi {
  private active: { userId: string; controller: AbortController; run: RunRecord | null } | null = null;
  private reverting = false;
  private readonly executor: Executor;

  constructor(private readonly deps: ExecServiceDeps) {
    this.executor = new Executor({
      steps: deps.steps,
      repo: deps.repo,
      now: deps.now ?? Date.now,
      newId: deps.newId ?? randomUUID,
      emit: (run) => {
        if (this.active) this.active.run = run;
        deps.emit(run);
      }
    });
  }

  isBusy(): boolean {
    return this.active !== null || this.reverting;
  }

  private info(spec: ActionSpec): ActionInfo {
    return {
      id: spec.id,
      title: spec.title,
      requiresAdmin: spec.requiresAdmin,
      irreversible: spec.irreversible,
      restorePointRequired: spec.restorePointRequired ?? false,
      caution: spec.caution ?? null,
      script: { file: spec.script, sha256: this.deps.steps.hashOf(spec.script) ?? '' },
      commands: spec.commands,
      measured: spec.measured,
      notMeasured: spec.notMeasured
    };
  }

  async preview(userId: string): Promise<Result<ExecutionPreview>> {
    const plan = this.deps.plan(userId);
    if (!plan.ok) return plan;

    const candidates = plan.data.recommendations.flatMap((recommendation) => {
      const spec = executable(recommendation);
      return spec ? [{ recommendation, spec }] : [];
    });
    // Leituras somente leitura, em paralelo.
    const reads = await Promise.all(candidates.map((c) => this.executor.readState(c.spec)));

    let isElevated: boolean | null = null;
    const items: ExecutionItem[] = candidates.map((c, i) => {
      const read = reads[i];
      if (read?.ok) {
        isElevated ??= read.value.isElevated;
        return {
          recommendation: c.recommendation,
          action: this.info(c.spec),
          check: {
            applicable: read.value.interp.applicable,
            reason: read.value.interp.reason,
            isElevated: read.value.isElevated,
            state: read.value.interp.items,
            preview: read.value.interp.preview
          },
          checkError: null
        };
      }
      return { recommendation: c.recommendation, action: this.info(c.spec), check: null, checkError: read?.message ?? 'Falha ao ler o estado do Windows.' };
    });

    return ok({ generatedAt: (this.deps.now ?? Date.now)(), scanId: plan.data.scanId, items, isElevated, busy: this.isBusy() || this.deps.isScanBusy() });
  }

  async scriptSource(actionId: string): Promise<Result<ScriptSource>> {
    const spec = getAction(actionId);
    if (!spec) return fail('NOT_FOUND', 'Ação desconhecida.');
    const expected = this.deps.steps.hashOf(spec.script);
    try {
      const source = await readFile(path.join(this.deps.scriptsDir, spec.script), 'utf8');
      const actual = createHash('sha256').update(Buffer.from(source, 'utf8')).digest('hex');
      if (!expected || actual !== expected) return fail('INTERNAL', 'O arquivo do script não confere com o registrado na instalação.');
      return ok({ file: spec.script, sha256: actual, source });
    } catch (error) {
      log.error('Falha ao ler o script de uma ação', error);
      return fail('INTERNAL', 'Não foi possível ler o script.');
    }
  }

  async start(userId: string, input: StartExecutionInput): Promise<Result<RunRecord>> {
    if (this.isBusy()) return fail('BUSY', 'Já existe uma execução em andamento.');
    if (this.deps.isScanBusy()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar.');

    const plan = this.deps.plan(userId);
    if (!plan.ok) return plan;

    const planned: PlannedItem[] = [];
    const seen = new Set<string>();
    for (const requested of input.items) {
      if (seen.has(requested.recommendationId)) return fail('VALIDATION', 'A mesma alteração foi enviada mais de uma vez.');
      seen.add(requested.recommendationId);
      const recommendation = plan.data.recommendations.find((r) => r.id === requested.recommendationId);
      const spec = recommendation ? executable(recommendation) : null;
      if (!recommendation || !spec) {
        return fail('VALIDATION', 'Uma das alterações não faz mais parte do plano atual. Atualize a página e aprove de novo.');
      }
      // Uma simulação não apaga nada, então não exige a confirmação que só a execução real precisa.
      if (spec.irreversible && !requested.confirmIrreversible && !input.dryRun) {
        return fail('VALIDATION', `"${spec.title}" não pode ser desfeita e exige a sua confirmação específica.`);
      }
      if (spec.caution && !requested.confirmCaution && !input.dryRun) {
        return fail('VALIDATION', `"${spec.title}" exige que você marque a confirmação: ${spec.caution}`);
      }
      planned.push({ recommendationId: recommendation.id, title: recommendation.title, spec });
    }

    // O ponto de restauração é obrigatório para estas ações: a interface o bloqueia marcado, e o processo principal não confia nisso.
    if (!input.restorePoint && !input.dryRun && planned.some((p) => p.spec.restorePointRequired)) {
      const names = planned.filter((p) => p.spec.restorePointRequired).map((p) => `"${p.spec.title}"`).join(', ');
      return fail('VALIDATION', `${names} exige que o ponto de restauração do Windows seja criado antes. Marque essa opção e tente de novo.`);
    }

    const controller = new AbortController();
    this.active = { userId, controller, run: null };
    try {
      const run = await this.executor.run(
        userId,
        { items: planned, restorePoint: input.restorePoint, dryRun: input.dryRun, goal: plan.data.goal, level: plan.data.level, scanId: plan.data.scanId },
        controller.signal
      );
      this.deps.repo.prune(userId);
      return ok(run);
    } catch (error) {
      log.error('A execução falhou', error);
      return fail('INTERNAL', 'A execução falhou de forma inesperada. Veja o histórico para o que chegou a ser feito.');
    } finally {
      this.active = null;
    }
  }

  cancel(): boolean {
    if (!this.active) return false;
    this.active.controller.abort();
    return true;
  }

  status(userId: string): RunRecord | null {
    return this.active && this.active.userId === userId ? this.active.run : null;
  }

  list(userId: string): RunSummary[] {
    return this.deps.repo.list(userId);
  }

  get(userId: string, runId: string): RunRecord | null {
    return this.deps.repo.get(userId, runId);
  }

  async revert(userId: string, runId: string, changeId: string): Promise<Result<ChangeRecord>> {
    if (this.isBusy()) return fail('BUSY', 'Já existe uma execução em andamento.');
    if (this.deps.isScanBusy()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar.');
    const run = this.deps.repo.get(userId, runId);
    const change = run?.changes.find((c) => c.id === changeId);
    if (!run || !change) return fail('NOT_FOUND', 'Alteração não encontrada.');
    const spec = getAction(change.actionId);
    if (!spec) return fail('NOT_FOUND', 'Ação desconhecida.');
    if (!change.canRevert) return fail('VALIDATION', 'Esta alteração não pode ser desfeita.');

    this.reverting = true;
    try {
      return ok(await this.executor.revert(userId, run, changeId, spec));
    } catch (error) {
      log.error('Falha ao desfazer', error);
      return fail('INTERNAL', 'Não foi possível desfazer por um erro inesperado.');
    } finally {
      this.reverting = false;
    }
  }

  delete(userId: string, runId: string): Result<null> {
    if (this.active?.run?.id === runId) return fail('BUSY', 'Esta execução ainda está em andamento.');
    return this.deps.repo.delete(userId, runId) ? ok(null) : fail('NOT_FOUND', 'Execução não encontrada.');
  }
}
