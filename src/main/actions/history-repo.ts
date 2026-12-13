import type { ChangeStatus, RunRecord, RunSummary } from '@shared/optimization';
import type { Db } from '../db/database';

/** Quantas execuções ficam guardadas por usuário. As mais antigas são removidas. */
const KEEP_RUNS = 100;

interface RunRow {
  id: string;
  started_at: number;
  finished_at: number | null;
  status: string;
  dry_run: number;
  payload: string;
}

/** Histórico de execuções. Todo acesso é filtrado pelo usuário da sessão. */
export class HistoryRepo {
  constructor(private readonly db: Db) {}

  save(userId: string, run: RunRecord): void {
    this.db
      .prepare(
        `INSERT INTO optimization_runs (id, user_id, started_at, finished_at, status, dry_run, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET finished_at = excluded.finished_at, status = excluded.status, payload = excluded.payload
         WHERE optimization_runs.user_id = excluded.user_id`
      )
      .run(run.id, userId, run.startedAt, run.finishedAt, run.status, run.dryRun ? 1 : 0, JSON.stringify(run));
  }

  get(userId: string, runId: string): RunRecord | null {
    const row = this.db
      .prepare('SELECT payload FROM optimization_runs WHERE id = ? AND user_id = ?')
      .get(runId, userId) as Pick<RunRow, 'payload'> | undefined;
    return row ? parseRun(row.payload) : null;
  }

  list(userId: string, limit = 50): RunSummary[] {
    const rows = this.db
      .prepare('SELECT payload FROM optimization_runs WHERE user_id = ? ORDER BY started_at DESC LIMIT ?')
      .all(userId, limit) as unknown as Array<Pick<RunRow, 'payload'>>;
    const summaries: RunSummary[] = [];
    for (const row of rows) {
      const run = parseRun(row.payload);
      if (run) summaries.push(summarize(run));
    }
    return summaries;
  }

  /** Execuções completas do usuário, para a exportação dos dados. */
  all(userId: string): RunRecord[] {
    const rows = this.db
      .prepare('SELECT payload FROM optimization_runs WHERE user_id = ? ORDER BY started_at DESC')
      .all(userId) as unknown as Array<Pick<RunRow, 'payload'>>;
    return rows.map((r) => parseRun(r.payload)).filter((r): r is RunRecord => r !== null);
  }

  delete(userId: string, runId: string): boolean {
    return this.db.prepare('DELETE FROM optimization_runs WHERE id = ? AND user_id = ?').run(runId, userId).changes > 0;
  }

  /** Mantém só as execuções mais recentes que já terminaram. */
  prune(userId: string): void {
    this.db
      .prepare(
        `DELETE FROM optimization_runs WHERE user_id = ? AND status <> 'running' AND id NOT IN (
           SELECT id FROM optimization_runs WHERE user_id = ? ORDER BY started_at DESC LIMIT ?
         )`
      )
      .run(userId, userId, KEEP_RUNS);
  }

  /**
   * Na abertura do app: uma execução ainda marcada como "em andamento" não terminou (o app foi fechado ou
   * travou). Ela passa a "interrompida" e a etapa que estava rodando fica como não verificada.
   */
  markInterrupted(now: number): number {
    const rows = this.db
      .prepare("SELECT user_id, payload FROM optimization_runs WHERE status = 'running'")
      .all() as unknown as Array<{ user_id: string; payload: string }>;
    let count = 0;
    for (const row of rows) {
      const run = parseRun(row.payload);
      if (!run) continue;
      for (const change of run.changes) {
        if (change.status === 'running') {
          change.status = 'failed';
          change.finishedAt = now;
          change.summary =
            'O aplicativo foi fechado durante esta etapa e o resultado não foi conferido. Rode uma nova análise para ver o estado atual do Windows.';
          change.log.push({ at: now, level: 'error', message: 'Execução interrompida: o aplicativo foi encerrado no meio desta etapa.' });
        } else if (change.status === 'pending') {
          change.status = 'cancelled';
          change.finishedAt = now;
          change.summary = 'Não chegou a começar: o aplicativo foi encerrado antes.';
        }
      }
      run.status = 'interrupted';
      run.finishedAt = now;
      this.save(row.user_id, run);
      count++;
    }
    return count;
  }
}

function parseRun(payload: string): RunRecord | null {
  try {
    return JSON.parse(payload) as RunRecord;
  } catch {
    return null;
  }
}

export function summarize(run: RunRecord): RunSummary {
  const counts: Partial<Record<ChangeStatus, number>> = {};
  for (const change of run.changes) counts[change.status] = (counts[change.status] ?? 0) + 1;
  return {
    id: run.id,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    status: run.status,
    dryRun: run.dryRun,
    titles: run.changes.map((c) => c.title),
    counts
  };
}
