import { z } from 'zod';
import type { UpgradeRun } from '@shared/updates';
import type { Db } from '../db/database';

const packageSchema = z.object({
  id: z.string().max(130),
  name: z.string().max(130),
  from: z.string().max(60),
  to: z.string().max(60),
  status: z.enum(['pending', 'running', 'updated', 'failed', 'skipped']),
  message: z.string().max(600).nullable(),
  needsRestart: z.boolean()
});

const runSchema = z.object({
  id: z.string().max(64),
  status: z.enum(['running', 'finished', 'error']),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
  acceptedAgreements: z.boolean(),
  command: z.string().max(300),
  target: z.string().max(130).nullable().default(null),
  packages: z.array(packageSchema).max(500),
  currentId: z.string().nullable(),
  activity: z.string().max(300).nullable(),
  exitCode: z.number().nullable(),
  error: z.string().max(400).nullable(),
  verified: z.boolean(),
  log: z.array(z.string().max(220)).max(400),
  summary: z.object({ updated: z.number(), failed: z.number(), skipped: z.number() }).nullable()
});

/**
 * O resultado da ÚLTIMA atualização em lote de cada conta: nomes, versões e o resultado de cada programa, mais as linhas da saída
 * do winget. Fica no banco local para a pessoa poder consultá-lo depois (inclusive depois de fechar o app), entra na exportação e
 * some com a conta. Um registro adulterado ou ilegível é ignorado.
 */
export class UpgradeRunRepo {
  constructor(private readonly db: Db) {}

  save(userId: string, run: UpgradeRun): void {
    this.db
      .prepare(
        'INSERT INTO winget_upgrade_runs (user_id, finished_at, payload) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET finished_at = excluded.finished_at, payload = excluded.payload'
      )
      .run(userId, run.finishedAt ?? run.startedAt, JSON.stringify(run));
  }

  latest(userId: string): UpgradeRun | null {
    const row = this.db.prepare('SELECT payload FROM winget_upgrade_runs WHERE user_id = ?').get(userId) as { payload: string } | undefined;
    if (!row) return null;
    try {
      const parsed = runSchema.safeParse(JSON.parse(row.payload));
      // O que está no banco só pode ser uma operação que terminou: "running" ali é sinal de registro de outra origem.
      return parsed.success && parsed.data.status !== 'running' ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /** Para a exportação dos dados da conta. */
  all(userId: string): UpgradeRun[] {
    const run = this.latest(userId);
    return run ? [run] : [];
  }
}
